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
import { createSqliteStore, defaultMemoryPolicy, type MemorySpace, openMemory, type Revision } from "@rien7/agent/memory";
import type { LineMeta } from "@rien7/agent/memory/core";
import { type MemorySummary, type ProjectView, STATUS_NOTE } from "../../protocol/src/index.ts";
import { memorySummary } from "./memory.ts";
import { Refused } from "./refused.ts";
import { cleanName } from "./templates.ts";

/** The id of the project about the owner, and of an agent's own. */
export const OWNER = "owner";
export const homeOf = (agent: string) => `home:${agent}`;
/** The agent whose own project it is; null: it is another kind. */
export const agentOfHome = (project: string): string | null => (project.startsWith("home:") ? project.slice(5) : null);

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
  archivedAt?: number;
}

/** Why it was closed for an agent that had it open. */
export type Shut = "archived" | "left";

export interface ProjectStore {
  /** By name. */
  all(): ProjectRow[];
  /** Null: the name is taken. */
  add(p: ProjectRow): boolean;
  set(id: string, name: string, agents: string[]): boolean;
  archive(id: string, at: number | null): void;
  /** What an agent has open, the one opened first first. `seen`: the version of its status the agent knows. */
  opened(agent: string): { project: string; seen: number }[];
  open(agent: string, project: string, seen: number, at: number): void;
  close(agent: string, project: string): boolean;
  closeAll(agent: string): boolean;
  /** Closes it by the owner's doing, for these agents that have it open or for all; they are to be told. */
  shut(project: string, why: Shut, at: number, agents?: string[]): void;
  /** What was closed so and the agent was not told of. */
  untold(agent: string): { project: string; why: Shut; at: number }[];
  /** `project` absent: whatever there is to tell. */
  told(agent: string, project: string, at: number): void;
  /** Nothing is left to tell of it: it is back. */
  back(project: string): void;
  forget(agent: string): void;
  /**
   * Its notes. One object for each, which all agents and the app share: who
   * watches a space hears only what is written through the same one.
   */
  space(id: string): Promise<MemorySpace>;
}

export function projectStore(db: Database): ProjectStore {
  type Raw = { id: string; name: string; at: number; archived_at: number | null };
  const agentsOf = (id: string) => (db.query("select agent from project_agents where project = ? order by rowid").all(id) as { agent: string }[]).map((r) => r.agent);
  const named = (id: string, agents: string[]) => {
    db.query("delete from project_agents where project = ?").run(id);
    for (const a of new Set(agents)) db.query("insert into project_agents (project, agent) values (?, ?)").run(id, a);
  };
  const spaces = new Map<string, Promise<MemorySpace>>();
  return {
    all: () => (db.query("select * from projects order by name").all() as Raw[]).map((r) => ({ id: r.id, name: r.name, agents: agentsOf(r.id), at: r.at, ...(r.archived_at ? { archivedAt: r.archived_at } : {}) })),
    add: (p) =>
      db.transaction(() => {
        const { changes } = db.query("insert into projects (id, name, at, archived_at) values (?, ?, ?, ?) on conflict do nothing").run(p.id, p.name, p.at, p.archivedAt ?? null);
        if (changes) named(p.id, p.agents);
        return changes === 1;
      })(),
    set: (id, name, agents) =>
      db.transaction(() => {
        const { changes } = db.query("update or ignore projects set name = ? where id = ?").run(name, id);
        if (changes) named(id, agents);
        return changes === 1;
      })(),
    archive: (id, at) => void db.query("update projects set archived_at = ? where id = ?").run(at, id),
    opened: (agent) => db.query("select project, seen from project_open where agent = ? and shut is null order by at, rowid").all(agent) as { project: string; seen: number }[],
    open: (agent, project, seen, at) =>
      void db
        .query("insert into project_open (agent, project, at, seen) values (?, ?, ?, ?) on conflict (agent, project) do update set seen = excluded.seen, at = case when shut is null then at else excluded.at end, shut = null")
        .run(agent, project, at, seen),
    close: (agent, project) => db.query("delete from project_open where agent = ? and project = ? and shut is null").run(agent, project).changes > 0,
    closeAll: (agent) => db.query("delete from project_open where agent = ? and shut is null").run(agent).changes > 0,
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
    },
    space(id) {
      let s = spaces.get(id);
      if (!s) {
        // In its turn: a store is not made while another's write is under way on this connection.
        // Where a project stands is written as a whole, so how much of the notes one write may
        // remove is not limited here. Every version is kept. To be limited again, but for that
        // note, before agents write the others: the limit is the space's, not a write's.
        s = sqlQueue(db, () => openMemory({ store: createSqliteStore({ db, space: id }), policy: { guard: { ...defaultMemoryPolicy.guard, massDeleteRatio: 1 } } }));
        s.catch(() => spaces.delete(id));
        spaces.set(id, s);
      }
      return s;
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
}
/** `projects.json` in a backup of everything. */
export interface KeptProjects {
  owner: KeptNotes;
  projects: (ProjectRow & KeptNotes)[];
}

async function keep(space: MemorySpace): Promise<KeptNotes> {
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

export interface Projects {
  /** All but the agents' own, as the app shows them; `homes`: each agent's notes in brief. */
  views(homes: { id: string; name: string; notes?: MemorySummary }[], owner: string): Promise<ProjectView[]>;
  all(): ProjectRow[];
  /** What each agent has open, by id. */
  opened(agent: string): string[];
  /** `project` absent: a new one. Returns its id. */
  save(p: { project?: string; name: string; agents: string[] }): string;
  archive(id: string): void;
  restore(id: string): void;
  /** The notes of one that is no agent's own. */
  space(id: string): Promise<MemorySpace>;
  /** Changes them, one after another: the lines' origins are saved as a whole, so two writes at once would lose one's. */
  write<T>(id: string, f: (space: MemorySpace) => Promise<T>): Promise<T>;
  /** For an agent: those it takes part in, with the first line of where each stands. */
  list(agent: string): Promise<{ id: string; name: string; line: string }[]>;
  open(agent: string, id: string, seen: number): void;
  /** The version of its status the agent knows; null: it has it not open. */
  seen(agent: string, id: string): number | null;
  close(agent: string, id: string): boolean;
  /** Its context starts anew, or is another one: what it had open is not in there. */
  reset(agent: string): void;
  untold(agent: string): { project: string; name: string; why: Shut; at: number }[];
  told(agent: string, project: string, at: number): void;
  keep(): Promise<KeptProjects>;
  /** What is not here comes back; a project that is, and notes about the owner, stay as they are. */
  bring(kept: KeptProjects): Promise<void>;
}

export function createProjects(o: { store: ProjectStore; /** Those that are not removed. */ agents: () => string[]; now: () => number; changed: () => void }): Projects {
  const { store } = o;
  const get = (id: string) => store.all().find((p) => p.id === id);
  const need = (id: string): ProjectRow => {
    const p = get(id);
    if (!p) throw new Refused("not_found", `no project ${id}`);
    return p;
  };
  const known = (id: string) => (id === OWNER || need(id), store.space(id));
  const summaries = new Map<string, () => Promise<MemorySummary>>();
  const notesOf = async (id: string) => {
    const space = await store.space(id);
    let f = summaries.get(id);
    if (!f) summaries.set(id, (f = memorySummary(id, () => space, o.now)));
    const { agent: _, ...notes } = await f();
    const s = await statusOf(space);
    const text = firstLine(s.text, SHOWN_CHARS);
    return { mounts: [{ plugin: "memory" as const, ...notes }], ...(text ? { status: { text, at: s.at } } : {}) };
  };
  const queues = new Map<string, Promise<unknown>>();
  const write = async <T>(id: string, f: (space: MemorySpace) => Promise<T>): Promise<T> => {
    const space = await known(id);
    const mine = (queues.get(id) ?? Promise.resolve()).then(() => f(space));
    queues.set(id, mine.catch(() => undefined));
    const r = await mine;
    o.changed();
    return r;
  };
  const opened = (agent: string) => store.opened(agent).map((x) => x.project);
  return {
    async views(homes, owner) {
      const ids = homes.map((h) => h.id);
      const open = new Set(ids.flatMap(opened));
      const others = await Promise.all(
        store.all().map(
          async (p): Promise<ProjectView> => ({ id: p.id, kind: "project", name: p.name, agents: p.agents.filter((a) => ids.includes(a)), open: open.has(p.id), ...(p.archivedAt ? { archivedAt: p.archivedAt } : {}), ...(await notesOf(p.id)) }),
        ),
      );
      return [
        { id: OWNER, kind: "owner", name: owner, agents: ids, open: true, mounts: (await notesOf(OWNER)).mounts },
        ...homes.map(({ id, name, notes }): ProjectView => {
          const { agent: _, ...memory } = notes ?? { agent: id, notes: 0, lines: 0, updatedAt: null, findings: 0 };
          return { id: homeOf(id), kind: "home", name, agents: [id], open: true, mounts: [{ plugin: "memory", ...memory }] };
        }),
        ...others,
      ];
    },
    all: () => store.all(),
    opened,
    save({ project, name: given, agents }) {
      const name = cleanName(given);
      const here = o.agents();
      const wrong = !Array.isArray(agents) || agents.some((a) => !here.includes(a));
      if (wrong) throw new Refused("invalid", "agents: one of them is not here", "agents");
      const was = project === undefined ? null : need(project);
      // Those that were removed are not the owner's to see here, and still take part if they come back.
      const all = [...agents, ...(was?.agents.filter((a) => !here.includes(a)) ?? [])];
      const id = was?.id ?? `p-${Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => (n % 36).toString(36)).join("")}`;
      if (!(was ? store.set(id, name, all) : store.add({ id, name, agents: all, at: o.now() }))) throw new Refused("taken", `there is a project ${name}`, "name");
      const left = was?.agents.filter((a) => !all.includes(a)) ?? [];
      if (left.length) store.shut(id, "left", o.now(), left);
      o.changed();
      return id;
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
    space: async (id) => known(id),
    write,
    async list(agent) {
      const mine = store.all().filter((p) => !p.archivedAt && p.agents.includes(agent));
      return Promise.all(mine.map(async ({ id, name }) => ({ id, name, line: firstLine((await statusOf(await store.space(id))).text) })));
    },
    open(agent, id, seen) {
      store.open(agent, id, seen, o.now());
      o.changed();
    },
    seen: (agent, id) => store.opened(agent).find((x) => x.project === id)?.seen ?? null,
    close(agent, id) {
      const had = store.close(agent, id);
      if (had) o.changed();
      return had;
    },
    reset(agent) {
      if (store.closeAll(agent)) o.changed();
    },
    untold: (agent) => store.untold(agent).flatMap((x) => (get(x.project) ? [{ ...x, name: get(x.project)!.name }] : [])),
    told: store.told,
    async keep() {
      const projects = [];
      for (const p of store.all()) projects.push({ ...p, ...(await keep(await store.space(p.id))) });
      return { owner: await keep(await store.space(OWNER)), projects };
    },
    async bring(kept) {
      await write(OWNER, async (space) => {
        if (!(await space.store.list()).length) await bringBack(space, kept.owner);
      });
      for (const { revisions, lines, ...p } of kept.projects) {
        if (get(p.id)) continue;
        // Another one has its name: it is not left out for that.
        for (let n = 2, name = p.name; !store.add({ ...p, name }); n++) name = `${p.name} ${n}`;
        await write(p.id, (space) => bringBack(space, { revisions, lines }));
      }
    },
  };
}
