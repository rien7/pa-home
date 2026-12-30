// Which plugins hang on which projects (`host.db`): a mount is a plugin and a
// project. What is written down is where it is otherwise than by default, so
// nothing has to be entered for a new project or agent, and taken off, a
// plugin keeps what it had there.
//
// There are pa-home's own, now only the todos, which give each project data of
// its own and are there for every agent. And those the owner gave an agent, its
// MCP servers and installed plugins: each is that agent's alone, and hangs on
// its own project by default. The kit has the agent's projects as its mount
// points and goes by this for what is at each (`agent.ts`). It is one server
// for all of them: a mount has no values of its own yet, and would keep them
// here.
//
// A project's notes are no plugin: a project is its notes, with what hangs on it.
//
// Each mount, and a project's notes, may be private. An agent that had others'
// words in its turn asks before it writes there (`outside.ts`), and what the
// owner always allows of a server there is for there alone (`private-calls.ts`).
// What is about the owner is private unless they say otherwise.

import type { Database } from "bun:sqlite";
import type { GivenPlugin, Mountable, OnProject, OwnPlugin } from "../../protocol/src/index.ts";
import { homeOf, OWNER } from "./project-ids.ts";

export const OWN_PLUGINS = ["todo"] as const satisfies readonly OwnPlugin[];
const isOwnPlugin = (x: unknown): x is OwnPlugin => (OWN_PLUGINS as readonly unknown[]).includes(x);
export const isGiven = (m: OnProject): m is GivenPlugin => m.plugin === "server" || m.plugin === "package";

/** What a command or an archive names, and no more of it; null: nothing that can hang on a project. */
export function mountable(x: unknown): Mountable | null {
  const { plugin, agent, name } = (x ?? {}) as Partial<Record<"plugin" | "agent" | "name", unknown>>;
  if (isOwnPlugin(plugin)) return { plugin };
  return (plugin === "server" || plugin === "package") && typeof agent === "string" && agent && typeof name === "string" && name ? { plugin, agent, name } : null;
}
/** The same of all that a project may have, its notes too. */
export const onProject = (x: unknown): OnProject | null => ((x as { plugin?: unknown } | null)?.plugin === "memory" ? { plugin: "memory" } : mountable(x));
/** What an agent calls one: no two that it has are called the same. */
export const nameOfPlugin = (m: OnProject): string => (isGiven(m) ? m.name : m.plugin);
/** The one of them that a tool names. */
export const pluginNamed = (name: string, given: readonly GivenPlugin[]): Mountable | undefined => [...OWN_PLUGINS.map((plugin) => ({ plugin })), ...given].find((m) => nameOfPlugin(m) === name.trim());

/** There are todos about the owner; what an agent was given is for how it works. */
const byDefault = (project: string, m: OnProject): boolean => m.plugin === "memory" || project === (isGiven(m) ? homeOf(m.agent) : OWNER);
/** What is about the owner is theirs, whatever holds it. */
const privateByDefault = (project: string): boolean => project === OWNER;

/** As it goes into an archive: what is otherwise than by default. An entry says one of the two, or both. */
export type KeptMounts = (OnProject & { on?: boolean; private?: boolean })[];

export interface MountStore {
  has(project: string, m: Mountable): boolean;
  set(project: string, m: Mountable, on: boolean): void;
  /** Whether it is private there. Taken off, it is as private once it is back. */
  isPrivate(project: string, m: OnProject): boolean;
  setPrivate(project: string, m: OnProject, on: boolean): void;
  kept(project: string): KeptMounts;
  /** All of a project's, in place of what there is. */
  replace(project: string, mounts: KeptMounts): void;
  /** One an agent has no more, or has newly: it hangs where it does by default, and is as private. */
  drop(m: GivenPlugin): void;
  /** All that one agent was given. */
  dropOf(agent: string): void;
}

type Raw = { plugin: string; agent: string; name: string; yes: number };
/** As the rows have it: what is nobody's own is named by `plugin` alone. */
const keyOf = (m: OnProject): [plugin: string, agent: string, name: string] => (isGiven(m) ? [m.plugin, m.agent, m.name] : [m.plugin, "", ""]);
const WHICH = "plugin = ? and agent = ? and name = ?";

/** One thing to say of each mount, yes or no: what is written down is where it is otherwise than by default. */
const said = (db: Database, table: string, column: string, byDefault: (project: string, m: OnProject) => boolean) => ({
  is(project: string, m: OnProject): boolean {
    const r = db.query(`select ${column} as yes from ${table} where project = ? and ${WHICH}`).get(project, ...keyOf(m)) as Pick<Raw, "yes"> | null;
    return r ? r.yes === 1 : byDefault(project, m);
  },
  set(project: string, m: OnProject, yes: boolean): void {
    if (yes === byDefault(project, m)) db.query(`delete from ${table} where project = ? and ${WHICH}`).run(project, ...keyOf(m));
    else db.query(`insert into ${table} (project, plugin, agent, name, ${column}) values (?, ?, ?, ?, ?) on conflict (project, plugin, agent, name) do update set ${column} = excluded.${column}`).run(project, ...keyOf(m), yes ? 1 : 0);
  },
  all: (project: string) =>
    (db.query(`select plugin, agent, name, ${column} as yes from ${table} where project = ? order by plugin, agent, name`).all(project) as Raw[]).flatMap((r) => {
      const m = onProject(r);
      return m ? [{ m, yes: r.yes === 1 }] : [];
    }),
  clear: (project: string) => void db.query(`delete from ${table} where project = ?`).run(project),
  drop: (m: GivenPlugin) => void db.query(`delete from ${table} where ${WHICH}`).run(...keyOf(m)),
  dropOf: (agent: string) => void db.query(`delete from ${table} where agent = ?`).run(agent),
});

export function mountStore(db: Database): MountStore {
  const mounted = said(db, "project_mounts", "mounted", byDefault);
  const hidden = said(db, "private_mounts", "private", privateByDefault);
  const both = [mounted, hidden];
  return {
    has: mounted.is,
    set: mounted.set,
    isPrivate: hidden.is,
    setPrivate: hidden.set,
    kept(project) {
      const all = new Map<string, KeptMounts[number]>();
      const add = (m: OnProject, more: { on: boolean } | { private: boolean }) => void all.set(keyOf(m).join("\0"), { ...m, ...all.get(keyOf(m).join("\0")), ...more });
      for (const { m, yes } of mounted.all(project)) add(m, { on: yes });
      for (const { m, yes } of hidden.all(project)) add(m, { private: yes });
      return [...all.values()];
    },
    replace(project, mounts) {
      for (const x of both) x.clear(project);
      for (const { on, private: hide, ...m } of mounts) {
        if (on !== undefined && m.plugin !== "memory") mounted.set(project, m, on);
        if (hide !== undefined) hidden.set(project, m, hide);
      }
    },
    drop: (m) => both.forEach((x) => x.drop(m)),
    dropOf: (agent) => both.forEach((x) => x.dropOf(agent)),
  };
}
