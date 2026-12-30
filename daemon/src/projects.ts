// Projects: what there are notes about besides each agent itself. One is about
// the owner, every agent has one of its own (its notes, in its own `agent.db`),
// and the others are the owner's to make, with the agents that take part.
//
// Rows and which agent has what open are in `host.db`, and so are the notes of
// all but the agents' own: the kit's memory, one space per project. Opening
// one is the agent's (`project-plugin.ts`); making, naming and putting away is
// the owner's.

import type { Database } from "bun:sqlite";
import { sqlQueue } from "@rien7/agent/index";
import { kitDefaults } from "@rien7/agent/kit";
import { createSqliteStore, type MemorySpace, type NamedSpace, narrowSpace, openMemory, type Revision } from "@rien7/agent/memory";
import { defaultGuardPolicy, defaultHealthPolicy, type LineMeta } from "@rien7/agent/memory/core";
import { type MemorySummary, type MemoryView, type GivenPlugin, type Mountable, type MountView, type ProjectView, STATUS_NOTE, type HungOn, type OnProject } from "../../protocol/src/index.ts";
import { memoryView, notesBrief, type NotesBrief } from "./memory.ts";
import { isGiven, type KeptMounts, type MountStore, mountStore, nameOfPlugin } from "./mounts.ts";
import { agentOfHome, calledBy, HOME, homeOf, OWNER } from "./project-ids.ts";
import { Refused } from "./refused.ts";
import { seal, unseal } from "./seal.ts";
import { notDir } from "./spec.ts";
import { cleanName } from "./templates.ts";
import { isOwners, type Todo, todoMount, type Todos, todosIn, type TodoStore, todoStore } from "./todos.ts";

/** Whether it is an id `save` gives. One from an archive becomes a file's name, and says whose notes it is: no other is taken from there. */
export const madeId = (id: unknown): id is string => typeof id === "string" && /^p-[a-z0-9]{1,40}$/.test(id);

/** Most projects an agent has open at once: only against one that never closes any. */
export const MOST_OPEN = 10;
/**
 * Of the first line of where a project stands, in the list every session starts
 * from. A line that changed since counts there and back against what a session
 * may drift before it is replaced (768 tokens at a window of 128k): in Chinese
 * this is some 50 tokens a line, so with nothing else changed seven to nine
 * projects may have moved. Another change of the same line adds nothing.
 */
const LINE_CHARS = 40;
/** The same line in the app, which cuts it to its own width. */
const SHOWN_CHARS = 120;

/** One of the owner's making. */
export interface ProjectRow {
  id: string;
  name: string;
  /** Removed agents too: they may be taken back. */
  agents: string[];
  at: number;
  /** The directory that workers sent for it work in, as the owner wrote it. */
  cwd?: string;
  archivedAt?: number;
  /** When the owner last said that it still stands as it is written. */
  confirmedAt?: number;
}

/** Why it was closed for an agent that had it open. */
export type Shut = "archived" | "left" | "replaced";

export interface ProjectStore {
  /** Which plugins hang on which, and what there is to do in each. */
  mounts: MountStore;
  todos: TodoStore;
  /** By name. */
  all(): ProjectRow[];
  /** Null: the name is taken. */
  add(p: ProjectRow): boolean;
  set(id: string, name: string, agents: string[], cwd?: string): boolean;
  archive(id: string, at: number | null): void;
  confirm(id: string, at: number | null): void;
  /** What an agent has open, the one opened first first. `seen`: the version of its status the agent knows. */
  opened(agent: string): { project: string; seen: number }[];
  /** `context`: the one it is given in (`project-plugin.ts`). */
  open(agent: string, project: string, seen: number, at: number, context: string | null): void;
  saw(agent: string, project: string, seen: number): void;
  close(agent: string, project: string): boolean;
  /** All it opened in another context than this one; null: all. What was opened while the context was not known is taken to be in this one. */
  closeAll(agent: string, context: string | null): boolean;
  /** Closes it by the owner's doing, for these agents that have it open or for all; they are to be told. */
  shut(project: string, why: Shut, at: number, agents?: string[]): void;
  /** What was closed so and the agent was not told of. */
  untold(agent: string): { project: string; why: Shut; at: number }[];
  /** `project` absent: whatever there is to tell. */
  told(agent: string, project: string, at: number): void;
  /** Nothing is left to tell of it: it is back. */
  back(project: string): void;
  forget(agent: string): void;
  /** An agent's call is held, for this project (`held-calls.ts`). `was`: where that stands now, when the call writes it. */
  hold(agent: string, call: string, project: string, was: string | undefined, at: number): void;
  held(agent: string, call: string): { project: string; was?: string } | undefined;
  /** It stands otherwise now, by one of those calls: `now` in place of `was` for its others. */
  stands(agent: string, project: string, was: string, now: string): void;
  /** Whose turn wrote to its notes: a turn's id does not say. */
  wrote(project: string, turn: string, agent: string): void;
  /** That, by turn. */
  writers(project: string): Record<string, string>;
  /**
   * Its notes. One object for each, which all agents and the app share: who
   * watches a space hears only what is written through the same one.
   */
  space(id: string): Promise<MemorySpace>;
  /** The same, when it was opened before; undefined: it was not. */
  opening(id: string): MemorySpace | undefined;
  /** That one to read only. */
  reading(id: string): MemorySpace | undefined;
  /** While `f` runs its notes stay as they are: what is being written is finished before, and what comes meanwhile waits. */
  still<T>(id: string, f: () => Promise<T>): Promise<T>;
  /** For one that is here, in `still`. Other notes in place of those it has: `fill` writes them into a new space, and `then` is done together with the change. When either fails it stays as it was. What is not used any more is erased. */
  replace(id: string, fill: (space: MemorySpace) => Promise<void>, then: () => void): Promise<void>;
}

/** Where a project stands is anyone's to write, as a whole. The other notes, and all about the owner, are kept as the kit keeps an agent's own. */
const guardOf = (id: string) => (id === OWNER ? defaultGuardPolicy : { ...defaultGuardPolicy, massDeleteExempt: [STATUS_NOTE], ownerLinesExempt: [STATUS_NOTE] });

/** Where a project stands is written anew as it goes on: two weeks without that, and it may be true no more. Other notes keep for as long as the kit has it. */
const STATUS_STALE_DAYS = 14;
const DAY = 86_400_000;
/** What is known of a held call is kept for longer than the kit runs one on its answer. */
const HELD_MS = 2 * kitDefaults.approvals.applyMs;
const healthOf = (id: string) => (id === OWNER ? defaultHealthPolicy : { ...defaultHealthPolicy, staleDaysOf: { [STATUS_NOTE]: STATUS_STALE_DAYS } });

/** Notes as they are handed out: agents' tools, their sessions and the app hold on to them, for as long as they like. */
interface Handed {
  space: MemorySpace;
  /** The same to read only: nothing can be written through it. */
  read: MemorySpace;
  /** Nothing is written from here until it is let go, by what this gives. */
  hold(): Promise<() => void>;
  /** Others are in their place: nothing is written to these any more. A write that waited, or comes later, is told as one on a note that changed, which it is. */
  over(): void;
}
function handOut(space: MemorySpace): Handed {
  let held: Promise<void> | null = null;
  let over = false;
  const writing = new Set<Promise<unknown>>();
  // Not put off when nothing holds it: the kit gives a write its place as it is called.
  const apply: MemorySpace["apply"] = async (changes, attribution, options) => {
    while (held) await held;
    if (over) return { ok: false, reason: "conflict", key: [...changes.keys()][0] ?? "", current: null };
    const r = space.apply(changes, attribution, options);
    writing.add(r);
    try {
      return await r;
    } finally {
      writing.delete(r);
    }
  };
  return {
    space: { ...space, apply, write: (key, content, attribution, options) => apply(new Map([[key, content]]), attribution, options) },
    read: narrowSpace(space, { read: () => true, write: () => false }),
    async hold() {
      let free = () => {};
      const mine = new Promise<void>((r) => (free = r));
      held = mine;
      await Promise.allSettled(writing);
      return () => {
        held = null;
        free();
      };
    },
    over: () => void (over = true),
  };
}

export function projectStore(db: Database): ProjectStore {
  type Raw = { id: string; name: string; at: number; archived_at: number | null; confirmed_at: number | null; cwd: string | null };
  const agentsOf = (id: string) => (db.query("select agent from project_agents where project = ? order by rowid").all(id) as { agent: string }[]).map((r) => r.agent);
  const named = (id: string, agents: string[]) => {
    db.query("delete from project_agents where project = ?").run(id);
    for (const a of new Set(agents)) db.query("insert into project_agents (project, agent) values (?, ?)").run(id, a);
  };
  const spaces = new Map<string, Promise<Handed>>();
  const there = new Map<string, Handed>();
  const spaceOf = (id: string) => (db.query("select space from project_spaces where project = ?").get(id) as { space: string } | null)?.space ?? id;
  // In its turn: a store is not made while another's write is under way on this connection.
  const opening = (id: string, space: string) => sqlQueue(db, () => openMemory({ store: createSqliteStore({ db, space }), policy: { guard: guardOf(id), health: healthOf(id) } }));
  const handed = (id: string) => {
    let s = spaces.get(id);
    if (!s) {
      s = opening(id, spaceOf(id)).then(handOut);
      s.then(
        (x) => there.set(id, x),
        () => spaces.delete(id),
      );
      spaces.set(id, s);
    }
    return s;
  };
  /** New ones being filled: nobody's until they are. */
  const filling = new Set<string>();
  /** Erases what is nobody's: by the kit, which knows what it keeps of a space. */
  const sweep = async () => {
    for (const { space } of db.query("select space from spaces_over").all() as { space: string }[]) {
      if (filling.has(space)) continue;
      const s = await sqlQueue(db, () => openMemory({ store: createSqliteStore({ db, space }) }));
      await s.clear!({ kind: "system", id: "replaced", author: "system", at: new Date().toISOString() });
      await sqlQueue(db, () => db.query("delete from spaces_over where space = ?").run(space));
    }
  };
  // What a daemon that was stopped in the middle left.
  void sweep().catch(() => undefined);
  const mounts = mountStore(db);
  const todos = todoStore(db);
  return {
    mounts,
    todos,
    all: () => (db.query("select * from projects order by name").all() as Raw[]).map((r) => ({ id: r.id, name: r.name, agents: agentsOf(r.id), at: r.at, ...(r.cwd ? { cwd: r.cwd } : {}), ...(r.archived_at ? { archivedAt: r.archived_at } : {}), ...(r.confirmed_at ? { confirmedAt: r.confirmed_at } : {}) })),
    add: (p) =>
      db.transaction(() => {
        const { changes } = db.query("insert into projects (id, name, at, archived_at, confirmed_at, cwd) values (?, ?, ?, ?, ?, ?) on conflict do nothing").run(p.id, p.name, p.at, p.archivedAt ?? null, p.confirmedAt ?? null, p.cwd ?? null);
        if (changes) named(p.id, p.agents);
        return changes === 1;
      })(),
    set: (id, name, agents, cwd) =>
      db.transaction(() => {
        const { changes } = db.query("update or ignore projects set name = ?, cwd = ? where id = ?").run(name, cwd ?? null, id);
        if (changes) named(id, agents);
        return changes === 1;
      })(),
    archive: (id, at) => void db.query("update projects set archived_at = ? where id = ?").run(at, id),
    confirm: (id, at) => void db.query("update projects set confirmed_at = ? where id = ?").run(at, id),
    opened: (agent) => db.query("select project, seen from project_open where agent = ? and shut is null order by at, rowid").all(agent) as { project: string; seen: number }[],
    open: (agent, project, seen, at, context) =>
      void db
        .query("insert into project_open (agent, project, at, seen, context) values (?, ?, ?, ?, ?) on conflict (agent, project) do update set seen = excluded.seen, context = excluded.context, at = case when shut is null then at else excluded.at end, shut = null")
        .run(agent, project, at, seen, context),
    saw: (agent, project, seen) => void db.query("update project_open set seen = ? where agent = ? and project = ? and shut is null").run(seen, agent, project),
    close: (agent, project) => db.query("delete from project_open where agent = ? and project = ? and shut is null").run(agent, project).changes > 0,
    closeAll(agent, context) {
      // The first that is read after it was opened: every turn reads it once more at its end.
      db.query("update project_open set context = ? where agent = ? and shut is null and context is null").run(context, agent);
      return db.query("delete from project_open where agent = ? and shut is null and (? is null or context is not ?)").run(agent, context, context).changes > 0;
    },
    shut(project, why, at, agents) {
      const q = db.query("update project_open set shut = ?, at = ? where project = ? and shut is null and (? is null or agent = ?)");
      for (const a of agents ?? [null]) q.run(why, at, project, a, a);
    },
    untold: (agent) => db.query("select project, shut as why, at from project_open where agent = ? and shut is not null order by at, rowid").all(agent) as { project: string; why: Shut; at: number }[],
    told: (agent, project, at) => void db.query("delete from project_open where agent = ? and project = ? and at = ? and shut is not null").run(agent, project, at),
    back: (project) => void db.query("delete from project_open where project = ? and shut is not null").run(project),
    forget(agent) {
      db.query("delete from project_open where agent = ?").run(agent);
      db.query("delete from project_agents where agent = ?").run(agent);
      db.query("delete from held_calls where agent = ?").run(agent);
      mounts.replace(homeOf(agent), []);
      mounts.dropOf(agent);
      todos.replace(homeOf(agent), []);
    },
    hold(agent, call, project, was, at) {
      // Those are over, whatever the owner said.
      db.query("delete from held_calls where at < ?").run(at - HELD_MS);
      db.query("insert into held_calls (agent, call, project, was, at) values (?, ?, ?, ?, ?) on conflict (agent, call) do update set project = excluded.project, was = coalesce(excluded.was, was), at = excluded.at").run(agent, call, project, was ?? null, at);
    },
    held(agent, call) {
      const r = db.query("select project, was from held_calls where agent = ? and call = ?").get(agent, call) as { project: string; was: string | null } | null;
      return r ? { project: r.project, ...(r.was === null ? {} : { was: r.was }) } : undefined;
    },
    stands: (agent, project, was, now) => void db.query("update held_calls set was = ? where agent = ? and project = ? and was = ?").run(now, agent, project, was),
    wrote: (project, turn, agent) => void db.query("insert into project_turns (project, turn, agent) values (?, ?, ?) on conflict do nothing").run(project, turn, agent),
    writers: (project) => Object.fromEntries((db.query("select turn, agent from project_turns where project = ?").all(project) as { turn: string; agent: string }[]).map((r) => [r.turn, r.agent])),
    space: async (id) => (await handed(id)).space,
    async still(id, f) {
      const free = await (await handed(id)).hold();
      try {
        return await f();
      } finally {
        free();
      }
    },
    opening: (id) => there.get(id)?.space,
    reading: (id) => there.get(id)?.read,
    async replace(id, fill, then) {
      // A new one each time, and the old one erased after: cut off in between, it has its notes, those or these.
      const name = `${id}@${crypto.randomUUID()}`;
      const over = "insert into spaces_over (space) values (?) on conflict do nothing";
      filling.add(name);
      try {
        await sqlQueue(db, () => db.query(over).run(name));
        const s = await opening(id, name);
        await fill(s);
        await sqlQueue(db, () =>
          db.transaction(() => {
            db.query(over).run(spaceOf(id));
            db.query("delete from spaces_over where space = ?").run(name);
            db.query("insert into project_spaces (project, space) values (?, ?) on conflict (project) do update set space = excluded.space").run(id, name);
            then();
          })(),
        );
        const was = spaces.get(id);
        const now = handOut(s);
        spaces.set(id, Promise.resolve(now));
        there.set(id, now);
        // Before they are erased: nobody writes there again.
        (await was?.catch(() => undefined))?.over();
      } finally {
        filling.delete(name);
        // What it did is done: what cannot be erased now is the next time.
        await sweep().catch(() => undefined);
      }
    },
  };
}

/** The first line that says something, without its marks. */
export function firstLine(text: string, max = LINE_CHARS): string {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|>\s*)+/, "").replace(/\s+/g, " ").trim();
    if (line) return [...line].length > max ? `${[...line].slice(0, max - 1).join("")}…` : line;
  }
  return "";
}

/** `version` 0: nobody wrote it yet. */
export async function noteOf(space: MemorySpace, key: string): Promise<{ text: string; at: number; version: number }> {
  const d = await space.store.read(key);
  return d ? { text: d.deleted ? "" : d.content, at: Date.parse(d.updatedAt), version: d.version } : { text: "", at: 0, version: 0 };
}
/** Where a project stands, as it is kept. */
const statusOf = (space: MemorySpace) => noteOf(space, STATUS_NOTE);

/** A space as it goes into a backup: every version of every note, and who wrote each line. */
export interface KeptNotes {
  revisions: Revision[];
  lines: LineMeta[];
  /** Whose turns wrote to them. */
  writers: Record<string, string>;
}
/** What else a project has: which plugins, and their data. An agent's own goes with the agent (`export.ts`). */
export interface KeptRest {
  mounts: KeptMounts;
  todos: Todo[];
}
/** One project, or what is about the owner (`OWNER`, without a name). */
export type KeptProject = ProjectRow & KeptNotes & KeptRest;
/** `projects.json` in a backup of everything. */
export interface KeptProjects {
  owner: KeptNotes & KeptRest;
  projects: KeptProject[];
}

async function keep(space: MemorySpace): Promise<Omit<KeptNotes, "writers">> {
  const { store } = space;
  const versions = async () => (await store.list()).map((d) => `${d.key}@${d.version}`).join("\n");
  for (;;) {
    const at = await versions();
    const revisions: Revision[] = [];
    for (const { key } of await store.list()) revisions.push(...((await store.history?.(key, { limit: Number.MAX_SAFE_INTEGER })) ?? []));
    const lines = (await store.meta?.load()) ?? [];
    // Written to meanwhile: the lines would not be those of the notes.
    if ((await versions()) === at) return { revisions, lines };
  }
}

async function bringBack(space: MemorySpace, kept: KeptNotes): Promise<void> {
  const versions = new Map<string, number>();
  for (const r of [...kept.revisions].sort((a, b) => a.at.localeCompare(b.at) || a.version - b.version)) {
    const base = versions.get(r.key) ?? 0;
    const w = await space.store.write({ key: r.key, content: r.content, base, attribution: r.attribution, at: r.at });
    if (!w.ok) throw new Error(`notes were not brought back: ${r.key}`);
    versions.set(r.key, w.doc.version);
  }
  await space.store.meta?.save(kept.lines);
}

/** What a project may have, by name. */
export const TODOS: Mountable = { plugin: "todo" };
export const NOTES: OnProject = { plugin: "memory" };

/** What is about the owner, as one of them. */
export const OWNERS: ProjectRow = { id: OWNER, name: "", agents: [], at: 0 };

/** Whether two say the same, whatever order they came in. Not when the owner last said that it still stands: that is put back without replacing anything. */
function alike(a: KeptProject, b: KeptProject): boolean {
  const of = (p: KeptProject) =>
    JSON.stringify([
      p.name,
      [...p.agents].sort(),
      p.cwd ?? null,
      p.archivedAt ?? null,
      p.revisions.map((r) => JSON.stringify([r.key, r.version, r.at, r.content])).sort(),
      p.lines.map((l) => JSON.stringify([l.lineId, l.origin, l.retiredAt ?? null])).sort(),
      p.mounts.map((m) => JSON.stringify([m.plugin, ...(isGiven(m) ? [m.agent, m.name] : []), m.on ?? null, m.private ?? null, m.own?.names ?? null, m.own?.sealed ?? null])).sort(),
      p.todos.map((t) => JSON.stringify([t.id, t.text, t.by, t.agent ?? null, t.at, t.from ?? null, t.doneAt ?? null])).sort(),
    ]);
  return of(a) === of(b);
}

/** What `bring` did with one: `was`: where what it replaced is. */
export interface Brought {
  id: string;
  name: string;
  was?: string;
  /** All that was another: when the owner last said that it still stands. Nothing was replaced. */
  confirmed?: ConfirmedBack;
}

/** When the owner had said that one still stands, before and after; null: never. */
export interface ConfirmedBack {
  was: number | null;
  now: number | null;
}

/** The values a plugin has of its own on a project; null: they do not open any more. */
export interface OwnAt {
  names: string[];
  values: Record<string, string> | null;
}

/** A project as an agent has it. */
export interface Reached {
  id: string;
  name: string;
  open: boolean;
}

export interface Projects {
  /** All but the agents' own, as the app shows them; `homes`: each agent's notes in brief. */
  views(homes: { id: string; name: string; notes?: MemorySummary }[], owner: string, /** What hangs on one of the agents' own plugins. */ plugins: (id: string) => MountView[]): Promise<ProjectView[]>;
  all(): ProjectRow[];
  /** What each agent has open, by id. */
  opened(agent: string): string[];
  /** `project` absent: a new one. Returns its id. */
  save(p: { project?: string; name: string; agents: string[]; cwd?: string }): string;
  /** One more agent takes part. */
  join(id: string, agent: string): void;
  archive(id: string): void;
  restore(id: string): void;
  /** The owner says that it still stands as it was written `at`; gives the first line of that. */
  confirm(id: string, at: number): Promise<string>;
  /** Puts back when the owner had said so, unless they said it again since. */
  confirmBack(id: string, back: ConfirmedBack): Promise<void>;
  /** The notes of one that is no agent's own. */
  space(id: string): Promise<MemorySpace>;
  /** Changes them, or reads what is acted on, one after another: what one decides by is still so when it writes, and is not replaced meanwhile. */
  inTurn<T>(id: string, f: (space: MemorySpace) => Promise<T>): Promise<T>;
  /** Whether a plugin hangs on it. */
  mounted(id: string, plugin: Mountable): boolean;
  /** Hangs one on it, or takes it off; false: so it was. `agent`: who does it, that may not take off what holds something of the owner's; absent: the owner. That an agent has what is hung as its own is for the caller to know. */
  mount(id: string, plugin: Mountable, on: boolean, agent?: string): Promise<boolean>;
  /** What `mount` would do: true, false as it does, or in words why it would refuse. */
  wouldMount(id: string, plugin: Mountable, on: boolean, agent?: string): boolean | string;
  /** It hangs there, and is private there. */
  isPrivate(id: string, what: OnProject): boolean;
  /** Makes what hangs there private, or not; false: so it was. For the owner alone. */
  setPrivate(id: string, what: OnProject, on: boolean): Promise<boolean>;
  /** The projects something an agent was given hangs on, of those it takes part in: put away too. */
  hangsOn(plugin: GivenPlugin): HungOn[];
  /** What it is given there and nowhere else; undefined: it is as everywhere. */
  own(id: string, plugin: GivenPlugin): OwnAt | undefined;
  /** Gives it that, in place of what it had: one without a value stays as kept, none at all is as everywhere. Returns their names; null: nothing changed. */
  setOwn(id: string, plugin: GivenPlugin, values: { name: string; value?: string }[]): Promise<string[] | null>;
  /** It is another server now: those it had, wherever, were not for that. */
  loseOwn(plugin: GivenPlugin): void;
  /** Another text when anything of an agent's that is given on a project changed. */
  ownOf(agent: string): string;
  /** A server of an agent's is private by default, or not. */
  declare(plugin: GivenPlugin, hidden: boolean): void;
  /** The agent has it no more, or has it newly: it hangs where it does by default. */
  unhang(plugin: GivenPlugin): void;
  /** Changes what there is to do in one, or reads it: refused (`not_found`) where `todo` does not hang on it. One after another, as with the notes. */
  todos<T>(id: string, f: (todos: Todos) => T): Promise<T>;
  /** The agents that take part in it: about the owner all. */
  agentsOf(id: string): Named[];
  /** What an agent is called, also one that was removed. */
  nameOf(agent: string): string | undefined;
  /** The same to read only, whether or not it hangs there. */
  todosOf(id: string): Todo[];
  /** What an agent's tools call every project, whether or not it takes part: something it began for one may be about one it cannot reach now. */
  called(id: string): string | undefined;
  /** What the tools of an agent take a project by: `owner`, `home`, and the name of each it takes part in. `open`: it can be worked in now. */
  reach(agent: string): Reached[];
  /** The one of them that a tool names. */
  named(agent: string, name: string): Reached | undefined;
  /** What an agent's own project has beside the notes, for its archive. */
  home(agent: string): KeptRest;
  /** Puts it back; `f` is done with it, while nothing else changes it. */
  bringHome<T>(agent: string, kept: KeptRest, f: () => Promise<T>): Promise<T>;
  /** The notes of one that is no agent's own, as they are shown. */
  view(id: string): Promise<MemoryView>;
  /** An agent's turn wrote to them. */
  wrote(id: string, turn: string, agent: string): void;
  /** The agent whose turn it was; undefined: not known. */
  writer(id: string): (turn: string) => string | undefined;
  /** Before an agent is set up: `spaces` has all it is to have only then. */
  ready(agent: string): Promise<void>;
  /** The notes an agent has beside its own, as they are now: those about the owner (`OWNER`), and of each project it has open. */
  spaces(agent: string): (NamedSpace & { id: string })[];
  /** What an agent has of them in a conversation with others than the owner (`sessions.ts`): whatever hangs there and is not private, whether or not it opened the project. */
  shown(agent: string, what: OnProject): Reached[];
  /** The notes of those, to read only, once `shownList` gave them. */
  shownSpaces(agent: string): NamedSpace[];
  /** Those whose notes are shown, but for the agent's own, with the first line of where each stands. */
  shownList(agent: string): Promise<{ id: string; name: string; line: string }[]>;
  /** For an agent: those it takes part in, with the first line of where each stands. */
  list(agent: string): Promise<{ id: string; name: string; line: string }[]>;
  /** `context`: the one of the agent's it is given in; null: not known now, and taken to be the next one `reset` names. */
  open(agent: string, id: string, seen: number, context: string | null): void;
  /** The version of its status the agent knows; null: it has it not open. */
  seen(agent: string, id: string): number | null;
  /** It read that version of its status, of one it has open. */
  read(agent: string, id: string, seen: number): void;
  close(agent: string, id: string): boolean;
  /** An agent's call is held, for this project; `was`: where that stands now, when the call writes it. */
  hold(agent: string, call: string, id: string, was?: string): void;
  /** A call the owner agreed to wrote where this stands: those that are held still, over the same words, are over what it wrote. */
  stands(agent: string, id: string, was: string, now: string): void;
  held(agent: string, call: string): { project: string; was?: string } | undefined;
  /** Closes what it opened in another context than this one, as that is not in there; without one, all. */
  reset(agent: string, context?: string): void;
  untold(agent: string): { project: string; name: string; why: Shut; at: number }[];
  told(agent: string, project: string, at: number): void;
  keep(): Promise<KeptProjects>;
  /**
   * Brings them back as they were kept. One that is here is replaced, after
   * `save` put it somewhere; those that have it open are told. `done` hears of
   * each that is not as it was.
   */
  bring(kept: KeptProject[], save: (p: KeptProject) => Promise<string>, done: (b: Brought) => void): Promise<void>;
}

/** An agent, as others know it. */
export interface Named {
  id: string;
  name: string;
}

export function createProjects(o: { store: ProjectStore; /** Those that are not removed. */ agents: () => Named[]; /** Also of one that was removed. */ nameOf: (agent: string) => string | undefined; now: () => number; changed: () => void; /** Seals what plugins are given on a project. Absent: one of this run's own. */ key?: Uint8Array }): Projects {
  const { store } = o;
  const key = o.key ?? crypto.getRandomValues(new Uint8Array(32));
  const get = (id: string) => store.all().find((p) => p.id === id);
  const need = (id: string): ProjectRow => {
    const p = get(id);
    if (!p) throw new Refused("not_found", `no project ${id}`);
    return p;
  };
  const known = (id: string) => (id === OWNER || need(id), store.space(id));
  const summaries = new Map<string, () => Promise<NotesBrief>>();
  const { mounts, todos } = store;
  /** What is there of pa-home's own, `notes` being its notes in brief. */
  const mountsOf = (id: string, notes: Omit<MemorySummary, "agent">): MountView[] => [{ plugin: "memory", private: mounts.isPrivate(id, NOTES), ...notes }, ...(mounts.has(id, TODOS) ? [{ ...todoMount(todos.all(id)), private: mounts.isPrivate(id, TODOS) }] : [])];
  /** When the owner said that what was written `at` still stands. Written anew since, it was said of what is not there any more. */
  const confirmedOf = (at: number, said: number | undefined) => (said !== undefined && said > at ? said : undefined);
  /** For how many days nobody wrote it anew (`old`) or said that it still stands, when that is long. */
  const staleOf = (at: number, old: number | undefined, said: number | undefined) => {
    const confirmed = confirmedOf(at, said);
    const days = old === undefined || confirmed === undefined ? old : Math.min(old, Math.floor((o.now() - confirmed) / DAY));
    return days !== undefined && days >= STATUS_STALE_DAYS ? days : undefined;
  };
  /** Where one stands, as it is shown; `old`: for how many days it was not written anew, when that is long. */
  const standing = (text: string, at: number, old: number | undefined, said: number | undefined): ProjectView["status"] => {
    const confirmed = confirmedOf(at, said);
    const stale = staleOf(at, old, said);
    return { text, at, ...(confirmed === undefined ? {} : { confirmed }), ...(stale === undefined ? {} : { stale }) };
  };
  const notesOf = async (id: string, confirmedAt?: number) => {
    const space = await store.space(id);
    let f = summaries.get(id);
    if (!f) summaries.set(id, (f = notesBrief(id, () => space, o.now)));
    const { summary, stale } = await f();
    const { agent: _, ...notes } = summary;
    const s = await statusOf(space);
    const text = firstLine(s.text, SHOWN_CHARS);
    const old = stale.get(STATUS_NOTE);
    // What the owner said still stands is nothing to look at.
    const settled = old !== undefined && staleOf(s.at, old, confirmedAt) === undefined;
    return { mounts: mountsOf(id, settled ? { ...notes, findings: notes.findings - 1 } : notes), ...(text ? { status: standing(text, s.at, old, confirmedAt) } : {}) };
  };
  const writer = (id: string) => {
    const by = store.writers(id);
    return (turn: string) => (Object.hasOwn(by, turn) ? by[turn] : undefined);
  };
  const queues = new Map<string, Promise<unknown>>();
  const after = async <T>(id: string, f: () => Promise<T>): Promise<T> => {
    const mine = (queues.get(id) ?? Promise.resolve()).then(f);
    queues.set(id, mine.catch(() => undefined));
    const r = await mine;
    o.changed();
    return r;
  };
  // The space as it is by then: one before may have put another in its place.
  const inTurn = <T>(id: string, f: (space: MemorySpace) => Promise<T>): Promise<T> => after(id, async () => f(await known(id)));
  /** It is one: also an agent's own, whose notes are not here. */
  const there = (id: string) => {
    const agent = agentOfHome(id);
    if (agent === null) return void (id === OWNER || need(id));
    if (!o.agents().some((a) => a.id === agent)) throw new Refused("not_found", `no agent ${agent}`);
  };
  const agentsOf = (id: string): Named[] => {
    const home = agentOfHome(id);
    return o.agents().filter((a) => (home === null ? id === OWNER || need(id).agents.includes(a.id) : a.id === home));
  };
  const sealedAs = (id: string, m: GivenPlugin) => JSON.stringify([id, m.plugin, m.agent, m.name]);
  const ownAt = (id: string, m: GivenPlugin): OwnAt | undefined => {
    const own = mounts.own(id, m);
    if (!own) return undefined;
    const text = unseal(key, sealedAs(id, m), own.sealed);
    return { names: own.names, values: text === null ? null : (JSON.parse(text) as Record<string, string>) };
  };
  const placesOf = (m: GivenPlugin) => [OWNER, homeOf(m.agent), ...store.all().flatMap((p) => (p.agents.includes(m.agent) ? [p.id] : []))].filter((id) => mounts.has(id, m));
  const restOf = (id: string): KeptRest => ({ mounts: mounts.kept(id), todos: todos.all(id) });
  const putRest = (id: string, r: KeptRest) => {
    mounts.replace(id, r.mounts);
    todos.replace(id, r.todos);
  };
  const hangs = (id: string, what: OnProject) => what.plugin === "memory" || mounts.has(id, what);
  /** Something is still to do there that the owner wrote, or that is theirs to do. */
  const holdsOwners = (id: string) => todos.all(id).some((t) => !t.doneAt && (isOwners(t) || t.by === "owner"));
  /** What a plugin on a project would become; a string: why an agent may not do it. */
  const wouldMount = (id: string, plugin: Mountable, on: boolean, agent?: string): boolean | string => {
    if (isGiven(plugin) && !agentsOf(id).some((a) => a.id === plugin.agent)) return "the agent it is of takes no part in that project";
    if (mounts.has(id, plugin) === on) return false;
    return !on && agent !== undefined && plugin.plugin === "todo" && holdsOwners(id) ? "there is something of the owner's in it, so it is theirs to take off" : true;
  };
  const opened = (agent: string) => store.opened(agent).map((x) => x.project);
  const kept = async (p: ProjectRow): Promise<KeptProject> => ({ ...p, ...(await keep(await store.space(p.id))), writers: store.writers(p.id), ...restOf(p.id) });
  const fill = (p: KeptProject) => (space: MemorySpace) => bringBack(space, p);
  /** What it has beside the notes, and whose turns wrote those. */
  const fillRest = (p: KeptProject) => {
    for (const [turn, agent] of Object.entries(p.writers)) store.wrote(p.id, turn, agent);
    putRest(p.id, p);
  };
  /** Another one may have its name: it is not left out for that. */
  const named = (name: string, take: (name: string) => boolean): string => {
    for (let n = 1; ; n++) {
      const x = n === 1 ? name : `${name} ${n}`;
      if (take(x)) return x;
    }
  };
  const reach = (agent: string): Reached[] => {
    const open = new Set(opened(agent));
    return [
      { id: OWNER, name: OWNER, open: true },
      { id: homeOf(agent), name: HOME, open: true },
      ...store.all().flatMap((p) => (!p.archivedAt && p.agents.includes(agent) ? [{ id: p.id, name: calledBy(p.name), open: open.has(p.id) }] : [])),
    ];
  };
  const shown = (agent: string, what: OnProject): Reached[] => reach(agent).flatMap((p) => (hangs(p.id, what) && !mounts.isPrivate(p.id, what) ? [{ ...p, open: true }] : []));
  /** The agent's own are told of apart: of those there is one note for each conversation. */
  const shownNotes = (agent: string) => shown(agent, NOTES).filter((p) => p.id !== homeOf(agent));
  return {
    async views(homes, owner, plugins) {
      const ids = homes.map((h) => h.id);
      const open = new Set(ids.flatMap(opened));
      const others = await Promise.all(
        store.all().map(
          async (p): Promise<ProjectView> => ({ id: p.id, kind: "project", name: p.name, agents: p.agents.filter((a) => ids.includes(a)), open: open.has(p.id), ...(p.cwd ? { cwd: p.cwd } : {}), ...(p.archivedAt ? { archivedAt: p.archivedAt } : {}), ...(await notesOf(p.id, p.confirmedAt)) }),
        ),
      );
      const all: ProjectView[] = [
        { id: OWNER, kind: "owner", name: owner, agents: ids, open: true, mounts: (await notesOf(OWNER)).mounts },
        ...homes.map(({ id, name, notes }): ProjectView => {
          const { agent: _, ...memory } = notes ?? { agent: id, notes: 0, lines: 0, updatedAt: null, findings: 0 };
          return { id: homeOf(id), kind: "home", name, agents: [id], open: true, mounts: mountsOf(homeOf(id), memory) };
        }),
        ...others,
      ];
      return all.map((p) => ({ ...p, mounts: [...p.mounts, ...plugins(p.id)] }));
    },
    all: () => store.all(),
    opened,
    save({ project, name: given, agents, cwd: at }) {
      const name = cleanName(given);
      const here = o.agents().map((a) => a.id);
      const wrong = !Array.isArray(agents) || agents.some((a) => !here.includes(a));
      if (wrong) throw new Refused("invalid", "agents: one of them is not here", "agents");
      const was = project === undefined ? null : need(project);
      const cwd = typeof at === "string" && at.trim() ? at.trim() : undefined;
      // One that was there and is not now does not keep the rest from being changed.
      const no = cwd && cwd !== was?.cwd ? notDir(cwd) : null;
      if (no) throw new Refused("invalid", `cwd: ${no}`, "cwd");
      // Those that were removed are not the owner's to see here, and still take part if they come back.
      const all = [...agents, ...(was?.agents.filter((a) => !here.includes(a)) ?? [])];
      const id = was?.id ?? `p-${Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => (n % 36).toString(36)).join("")}`;
      if (!(was ? store.set(id, name, all, cwd) : store.add({ id, name, agents: all, at: o.now(), ...(cwd ? { cwd } : {}) }))) throw new Refused("taken", `there is a project ${name}`, "name");
      const left = was?.agents.filter((a) => !all.includes(a)) ?? [];
      if (left.length) store.shut(id, "left", o.now(), left);
      o.changed();
      return id;
    },
    join(id, agent) {
      const p = need(id);
      if (p.agents.includes(agent)) return;
      store.set(id, p.name, [...p.agents, agent], p.cwd);
      o.changed();
    },
    archive(id) {
      if (need(id).archivedAt) return;
      store.archive(id, o.now());
      store.shut(id, "archived", o.now());
      o.changed();
    },
    restore(id) {
      need(id);
      store.archive(id, null);
      store.back(id);
      o.changed();
    },
    confirm: (id, at) =>
      inTurn(need(id).id, async (space) => {
        const s = await statusOf(space);
        const text = firstLine(s.text, SHOWN_CHARS);
        if (!text) throw new Refused("not_found", "nobody wrote where it stands");
        if (s.at !== at) throw new Refused("changed", `changed meanwhile: ${STATUS_NOTE}`);
        store.confirm(id, o.now());
        return text;
      }),
    confirmBack: (id, back) =>
      inTurn(need(id).id, async () => {
        if ((need(id).confirmedAt ?? null) !== back.now) throw new Refused("changed", `confirmed meanwhile: ${id}`);
        store.confirm(id, back.was);
        o.changed();
      }),
    space: async (id) => known(id),
    inTurn,
    mounted: mounts.has,
    wouldMount,
    mount: (id, plugin, on, agent) =>
      after(id, async () => {
        there(id);
        const would = wouldMount(id, plugin, on, agent);
        if (typeof would === "string") throw new Refused("invalid", would);
        if (would) mounts.set(id, plugin, on);
        return would;
      }),
    todos: (id, f) =>
      after(id, async () => {
        there(id);
        if (!mounts.has(id, TODOS)) throw new Refused("not_found", "todo does not hang on it");
        return f(todosIn(todos, id, o.now, agentsOf(id).map((a) => a.id)));
      }),
    isPrivate: (id, what) => hangs(id, what) && mounts.isPrivate(id, what),
    setPrivate: (id, what, on) =>
      after(id, async () => {
        there(id);
        if (!hangs(id, what)) throw new Refused("not_found", `${nameOfPlugin(what)} does not hang on it`);
        const would = mounts.isPrivate(id, what) !== on;
        if (would) mounts.setPrivate(id, what, on);
        return would;
      }),
    hangsOn: (plugin) =>
      placesOf(plugin).map((project) => {
        const own = ownAt(project, plugin);
        return { project, private: mounts.isPrivate(project, plugin), ...(own ? { own: { names: own.names, ...(own.values ? {} : { lost: true as const }) } } : {}) };
      }),
    own: ownAt,
    ownOf: mounts.ownOf,
    setOwn: (id, plugin, given) =>
      after(id, async () => {
        there(id);
        if (!hangs(id, plugin)) throw new Refused("not_found", `${plugin.name} does not hang on it`);
        const was = ownAt(id, plugin);
        const values: Record<string, string> = {};
        for (const v of given) {
          const n = String(v.name ?? "").trim();
          const value = v.value || was?.values?.[n];
          if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(n) || n in values || (value !== undefined && typeof value !== "string")) throw new Refused("invalid", "values: a name that cannot be one, or twice", "values");
          if (value !== undefined) values[n] = value;
        }
        const names = Object.keys(values);
        if (was ? was.values && Bun.deepEquals(was.values, values) : !names.length) return null;
        mounts.setOwn(id, plugin, names.length ? { names, sealed: seal(key, sealedAs(id, plugin), JSON.stringify(values)) } : undefined);
        return names;
      }),
    loseOwn(plugin) {
      mounts.loseOwn(plugin);
      o.changed();
    },
    declare(plugin, hidden) {
      mounts.declare(plugin, hidden);
      o.changed();
    },
    unhang(plugin) {
      mounts.drop(plugin);
      o.changed();
    },
    todosOf: todos.all,
    agentsOf,
    nameOf: o.nameOf,
    called(id) {
      const p = id === OWNER || agentOfHome(id) !== null ? undefined : get(id);
      return id === OWNER ? OWNER : agentOfHome(id) !== null ? HOME : p && calledBy(p.name);
    },
    reach,
    named(agent, name) {
      const said = name.replace(/\s+/g, " ").trim();
      const all = reach(agent);
      return all.find((p) => p.name === said) ?? all.find((p) => p.name.toLowerCase() === said.toLowerCase());
    },
    home: (agent) => restOf(homeOf(agent)),
    bringHome: (agent, kept, f) =>
      after(homeOf(agent), async () => {
        const r = await f();
        putRest(homeOf(agent), kept);
        return r;
      }),
    wrote(id, turn, agent) {
      store.wrote(id, turn, agent);
      o.changed();
    },
    writer,
    async view(id) {
      const v = await memoryView(id, await known(id), writer(id));
      const at = v.notes.find((n) => n.key === STATUS_NOTE)?.updatedAt ?? 0;
      const said = get(id)?.confirmedAt;
      const findings = v.findings.flatMap((f) => {
        if (f.kind !== "stale" || f.path !== STATUS_NOTE) return [f];
        const days = staleOf(at, f.days, said);
        return days === undefined ? [] : [{ ...f, days }];
      });
      return { ...v, findings };
    },
    async ready(agent) {
      await Promise.all([OWNER, ...opened(agent)].map((id) => store.space(id)));
    },
    spaces: (agent) =>
      [OWNER, ...opened(agent)].flatMap((id) => {
        const space = store.opening(id);
        const name = id === OWNER ? id : get(id)?.name;
        return space && name !== undefined ? [{ id, name: id === OWNER ? id : calledBy(name), space }] : [];
      }),
    shown,
    shownSpaces: (agent) =>
      shownNotes(agent).flatMap(({ id, name }) => {
        const space = store.reading(id);
        return space ? [{ name, space }] : [];
      }),
    shownList: (agent) => Promise.all(shownNotes(agent).map(async ({ id, name }) => ({ id, name, line: id === OWNER ? "" : firstLine((await statusOf(await store.space(id))).text) }))),
    async list(agent) {
      const mine = store.all().filter((p) => !p.archivedAt && p.agents.includes(agent));
      return Promise.all(mine.map(async ({ id, name }) => ({ id, name: calledBy(name), line: firstLine((await statusOf(await store.space(id))).text) })));
    },
    open(agent, id, seen, context) {
      store.open(agent, id, seen, o.now(), context);
      o.changed();
    },
    seen: (agent, id) => store.opened(agent).find((x) => x.project === id)?.seen ?? null,
    read: store.saw,
    hold: (agent, call, id, was) => store.hold(agent, call, id, was, o.now()),
    stands: store.stands,
    held: store.held,
    close(agent, id) {
      const had = store.close(agent, id);
      if (had) o.changed();
      return had;
    },
    reset(agent, context) {
      if (store.closeAll(agent, context ?? null)) o.changed();
    },
    untold: (agent) => store.untold(agent).flatMap((x) => (get(x.project) ? [{ ...x, name: get(x.project)!.name }] : [])),
    told: store.told,
    async keep() {
      const projects = [];
      for (const p of store.all()) projects.push(await kept(p));
      return { owner: await kept(OWNERS), projects };
    },
    async bring(all, save, done) {
      for (const { cwd, ...given } of all) {
        // Another machine's directory may not be here.
        const p: KeptProject = { ...given, ...(typeof cwd === "string" && !notDir(cwd) ? { cwd } : {}) };
        const { revisions: _, lines: __, writers: ___, mounts: ____, todos: _____, ...row } = p;
        if (p.id !== OWNER && !get(p.id)) {
          let name = "";
          // Its notes first: there is no project that lacks them.
          await store.replace(p.id, fill(p), () => {
            name = named(p.name, (name) => store.add({ ...row, name }));
            fillRest(p);
          });
          done({ id: p.id, name });
          continue;
        }
        // Not written to from here on: what is saved is all there was.
        const did = await inTurn(p.id, () => store.still(p.id, async (): Promise<Brought | null> => {
          const now = await kept(get(p.id) ?? OWNERS);
          if (alike(now, p)) {
            const confirmed: ConfirmedBack = { was: now.confirmedAt ?? null, now: p.confirmedAt ?? null };
            if (confirmed.was === confirmed.now) return null;
            store.confirm(p.id, confirmed.now);
            return { id: p.id, name: now.name, confirmed };
          }
          // Nothing was written about the owner yet: there is nothing to lose.
          const was = p.id === OWNER && !now.revisions.length && !now.todos.length && !now.mounts.length ? undefined : await save(now);
          let name = p.name;
          await store.replace(p.id, fill(p), () => {
            fillRest(p);
            if (p.id === OWNER) return;
            name = named(p.name, (name) => store.set(p.id, name, p.agents, p.cwd));
            store.archive(p.id, p.archivedAt ?? null);
            store.confirm(p.id, p.confirmedAt ?? null);
            if (!p.archivedAt) store.back(p.id);
            store.shut(p.id, "left", o.now(), now.agents.filter((a) => !p.agents.includes(a)));
            store.shut(p.id, p.archivedAt ? "archived" : "replaced", o.now());
          });
          summaries.delete(p.id);
          return { id: p.id, name, ...(was ? { was } : {}) };
        }));
        if (did) done(did);
      }
      o.changed();
    },
  };
}
