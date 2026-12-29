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

import type { Database } from "bun:sqlite";
import type { GivenPlugin, Mountable, OwnPlugin } from "../../protocol/src/index.ts";
import { homeOf, OWNER } from "./project-ids.ts";

export const OWN_PLUGINS = ["todo"] as const satisfies readonly OwnPlugin[];
const isOwnPlugin = (x: unknown): x is OwnPlugin => (OWN_PLUGINS as readonly unknown[]).includes(x);
export const isGiven = (m: Mountable): m is GivenPlugin => m.plugin === "server" || m.plugin === "package";

/** What a command or an archive names, and no more of it; null: nothing that can hang on a project. */
export function mountable(x: unknown): Mountable | null {
  const { plugin, agent, name } = (x ?? {}) as Partial<Record<"plugin" | "agent" | "name", unknown>>;
  if (isOwnPlugin(plugin)) return { plugin };
  return (plugin === "server" || plugin === "package") && typeof agent === "string" && agent && typeof name === "string" && name ? { plugin, agent, name } : null;
}
/** What an agent calls one: no two that it has are called the same. */
export const nameOfPlugin = (m: Mountable): string => (isGiven(m) ? m.name : m.plugin);
/** The one of them that a tool names. */
export const pluginNamed = (name: string, given: readonly GivenPlugin[]): Mountable | undefined => [...OWN_PLUGINS.map((plugin) => ({ plugin })), ...given].find((m) => nameOfPlugin(m) === name.trim());

/** There are todos about the owner; what an agent was given is for how it works. */
const byDefault = (project: string, m: Mountable): boolean => project === (isGiven(m) ? homeOf(m.agent) : OWNER);

/** As it goes into an archive: what is otherwise than by default. */
export type KeptMounts = (Mountable & { on: boolean })[];

export interface MountStore {
  has(project: string, m: Mountable): boolean;
  set(project: string, m: Mountable, on: boolean): void;
  kept(project: string): KeptMounts;
  /** All of a project's, in place of what there is. */
  replace(project: string, mounts: KeptMounts): void;
  /** One an agent has no more, or has newly: it hangs where it does by default. */
  drop(m: GivenPlugin): void;
  /** All that one agent was given. */
  dropOf(agent: string): void;
}

export function mountStore(db: Database): MountStore {
  /** As the rows have it: pa-home's own are nobody's, and named by `plugin` alone. */
  const key = (m: Mountable): [plugin: string, agent: string, name: string] => (isGiven(m) ? [m.plugin, m.agent, m.name] : [m.plugin, "", ""]);
  const WHICH = "plugin = ? and agent = ? and name = ?";
  const set = (project: string, m: Mountable, on: boolean) => {
    if (on === byDefault(project, m)) db.query(`delete from project_mounts where project = ? and ${WHICH}`).run(project, ...key(m));
    else db.query("insert into project_mounts (project, plugin, agent, name, mounted) values (?, ?, ?, ?, ?) on conflict (project, plugin, agent, name) do update set mounted = excluded.mounted").run(project, ...key(m), on ? 1 : 0);
  };
  return {
    has(project, m) {
      const r = db.query(`select mounted from project_mounts where project = ? and ${WHICH}`).get(project, ...key(m)) as { mounted: number } | null;
      return r ? r.mounted === 1 : byDefault(project, m);
    },
    set,
    kept: (project) =>
      (db.query("select plugin, agent, name, mounted from project_mounts where project = ? order by plugin, agent, name").all(project) as { plugin: string; agent: string; name: string; mounted: number }[]).flatMap((r) => {
        const m = mountable(r);
        return m ? [{ ...m, on: r.mounted === 1 }] : [];
      }),
    replace(project, mounts) {
      db.query("delete from project_mounts where project = ?").run(project);
      for (const { on, ...m } of mounts) set(project, m, on);
    },
    drop: (m) => void db.query(`delete from project_mounts where ${WHICH}`).run(...key(m)),
    dropOf: (agent) => void db.query("delete from project_mounts where agent = ?").run(agent),
  };
}
