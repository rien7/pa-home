// What this daemon hosts, in `<home>/host.db`: who the owner is, the agents
// and their settings, what is removed but not deleted yet, what the owner did, and the
// projects with their notes. Each agent's own data (inbox, tasks, notes, journal) is in its directory, not here.

import { Database } from "bun:sqlite";
import type { AgentSpec, Look, Settings, Snapshot, Tone } from "../../protocol/src/index.ts";
import { type ActionLog, actionLog } from "./actions.ts";
import { type DeviceStore, deviceStore } from "./devices.ts";
import { type PushStore, pushStore } from "./push.ts";
import { type PackageStore, packageStore } from "./packages.ts";
import { type ProjectStore, projectStore } from "./projects.ts";
import { DEFAULTS } from "./settings.ts";
import { type TemplateStore, templateStore } from "./templates.ts";

/** When the owner's name and each of their own settings were last set, or a copy of them came. */
export type SetAt = NonNullable<Snapshot["setAt"]>;

export interface Owner {
  id: string;
  name?: string;
}

/** An agent as the store keeps it. */
export interface AgentRow extends AgentSpec {
  id: string;
  /** Where its data is. */
  dir: string;
  paused: boolean;
  /** Raised with every change of its settings: an edit names the one it was made on. */
  version: number;
  createdAt: number;
  /** Removed: when, when its data goes, and the export made before. */
  removed?: { at: number; purgeAt: number; export: string; /** Where it was moved. */ to?: string };
}

const MIGRATIONS = [
  `create table meta (key text primary key, value text not null);
   create table agents (
     id text primary key,
     name text not null,
     tone text not null,
     host text not null,
     runtime text not null,
     model text,
     cwd text,
     max_workers integer,
     dir text not null,
     paused integer not null default 0,
     version integer not null default 1,
     created_at integer not null,
     removed_at integer,
     purge_at integer,
     export text
   );`,
  "alter table agents add column approvals text;",
  `create table actions (
     id integer primary key autoincrement,
     at integer not null,
     agent text,
     name text,
     kind text not null,
     did text not null,
     topic text,
     undo text,
     undone_at integer,
     key text unique
   );
   create index actions_topic on actions (topic);`,
  `create table devices (
     id integer primary key autoincrement,
     name text not null,
     hash text not null unique,
     at integer not null,
     last_at integer
   );`,
  `create table templates (
     id integer primary key autoincrement,
     name text not null unique,
     at integer not null,
     body text not null
   );`,
  `create table packages (
     name text primary key,
     body text not null
   );
   create table trust (
     hash text primary key,
     by text not null,
     at integer not null
   );`,
  "alter table agents add column moved_to text;",
  `alter table devices add column key text;
   create unique index devices_key on devices (key);`,
  `create table projects (
     id text primary key,
     name text not null unique,
     at integer not null,
     archived_at integer
   );
   create table project_agents (
     project text not null,
     agent text not null,
     primary key (project, agent)
   );
   create table project_open (
     agent text not null,
     project text not null,
     at integer not null,
     seen integer not null,
     shut text,
     primary key (agent, project)
   );`,
  // Which context it was opened in; whose turn wrote to a project's notes; the notes' space, once it is not the first.
  `alter table project_open add column context text;
   create table project_turns (
     project text not null,
     turn text not null,
     agent text not null,
     primary key (project, turn)
   );
   create table project_spaces (
     project text primary key,
     space text not null
   );`,
  // Notes that are nobody's any more, until they are erased.
  `create table spaces_over (
     space text primary key
   );`,
  // Where a plugin hangs otherwise than by default; what there is to do.
  `create table project_mounts (
     project text not null,
     plugin text not null,
     mounted integer not null,
     primary key (project, plugin)
   );
   create table todos (
     project text not null,
     id text not null,
     text text not null,
     by text not null,
     agent text,
     author text,
     at integer not null,
     done_at integer,
     version integer not null,
     primary key (project, id)
   );`,
  // Also what an agent was given hangs on projects: whose it is (empty: pa-home's own) and which.
  `alter table project_mounts rename to mounts_before;
   create table project_mounts (
     project text not null,
     plugin text not null,
     agent text not null,
     name text not null,
     mounted integer not null,
     primary key (project, plugin, agent, name)
   );
   insert into project_mounts (project, plugin, agent, name, mounted) select project, plugin, '', '', mounted from mounts_before;
   drop table mounts_before;`,
  // When the owner last said that a project still stands as it is written.
  "alter table projects add column confirmed_at integer;",
  // What hangs on a project, or its notes, is private there, or not, otherwise than by default.
  `create table private_mounts (
     project text not null,
     plugin text not null,
     agent text not null,
     name text not null,
     private integer not null,
     primary key (project, plugin, agent, name)
   );`,
  // Which project a held call is for, and where that stood then, of a call that writes it.
  `create table held_calls (
     agent text not null,
     call text not null,
     project text not null,
     was text,
     at integer not null,
     primary key (agent, call)
   );`,
  // How hard an agent thinks, and the service tier it asks for.
  `alter table agents add column effort text;
   alter table agents add column service_tier text;`,
  // The directory that workers sent for a project work in.
  "alter table projects add column cwd text;",
  // What a plugin is given on one project alone: the names plain, the values sealed with the daemon's key.
  `create table mount_values (
     project text not null,
     plugin text not null,
     agent text not null,
     name text not null,
     names text not null,
     sealed text not null,
     primary key (project, plugin, agent, name)
   );`,
  // Where the owner is woken while no app is open.
  `create table push_targets (
     id integer primary key autoincrement,
     via text not null,
     address text not null unique,
     text text not null,
     device integer,
     at integer not null
   );`,
  // The parts of an agent's face besides its tone (`Look`), as JSON.
  "alter table agents add column look text;",
];

type Raw = {
  id: string;
  name: string;
  tone: Tone;
  look: string | null;
  /** No longer kept: where an agent runs is the computer its daemon is on, as the app names it. Written empty. */
  host: string;
  runtime: string;
  model: string | null;
  effort: string | null;
  service_tier: string | null;
  cwd: string | null;
  max_workers: number | null;
  approvals: AgentSpec["approvals"] | null;
  dir: string;
  paused: number;
  version: number;
  created_at: number;
  removed_at: number | null;
  moved_to: string | null;
  purge_at: number | null;
  export: string | null;
};

const rowOf = (r: Raw): AgentRow => ({
  id: r.id,
  name: r.name,
  tone: r.tone,
  ...(r.look ? { look: JSON.parse(r.look) as Look } : {}),
  runtime: r.runtime,
  ...(r.model ? { model: r.model } : {}),
  ...(r.effort ? { effort: r.effort } : {}),
  ...(r.service_tier ? { serviceTier: r.service_tier } : {}),
  ...(r.cwd ? { cwd: r.cwd } : {}),
  ...(r.max_workers ? { maxWorkers: r.max_workers } : {}),
  ...(r.approvals ? { approvals: r.approvals } : {}),
  dir: r.dir,
  paused: r.paused === 1,
  version: r.version,
  createdAt: r.created_at,
  ...(r.removed_at ? { removed: { at: r.removed_at, purgeAt: r.purge_at ?? 0, export: r.export ?? "", ...(r.moved_to ? { to: r.moved_to } : {}) } } : {}),
});

export interface Store {
  get(key: string): string | null;
  set(key: string, value: string): void;
  owner(): Owner;
  setOwner(o: Owner): void;
  settings(): Settings;
  setSettings(s: Settings): void;
  /** When the owner's name and each of their own settings were last set (`Snapshot.setAt`). */
  setAt(): SetAt;
  markSet(at: SetAt): void;
  /** Every agent, the removed ones too, oldest first. */
  agents(): AgentRow[];
  agent(id: string): AgentRow | null;
  add(a: Omit<AgentRow, "version" | "removed">): void;
  /** Writes new settings over `version`; false: the row is at another version. */
  update(id: string, version: number, spec: AgentSpec): boolean;
  setPaused(id: string, paused: boolean): void;
  setRemoved(id: string, removed: NonNullable<AgentRow["removed"]> | null): void;
  forget(id: string): void;
  /** What the owner did. */
  actions: ActionLog;
  /** The other devices let in. */
  devices: DeviceStore;
  /** Where the owner is woken. */
  push: PushStore;
  /** What new agents can start from. */
  templates: TemplateStore;
  /** The plugins installed here, and what the owner let them run. */
  packages: PackageStore;
  /** What there are notes about besides the agents, and what each has open. */
  projects: ProjectStore;
  /** All or nothing. */
  tx(f: () => void): void;
  close(): void;
}

export function openStore(path: string): Store {
  const db = new Database(path);
  db.run("pragma journal_mode = wal");
  db.run("pragma busy_timeout = 5000");
  // What is erased is not left in the file.
  db.run("pragma secure_delete = on");
  const { user_version: at } = db.query("pragma user_version").get() as { user_version: number };
  if (at > MIGRATIONS.length) throw new Error(`${path} was written by a newer daemon (schema ${at}, this one knows ${MIGRATIONS.length})`);
  for (let v = at; v < MIGRATIONS.length; v++)
    db.transaction(() => {
      db.run(MIGRATIONS[v]!);
      db.run(`pragma user_version = ${v + 1}`);
    })();

  const spec = (a: AgentSpec) => [a.name, a.tone, "", a.runtime, a.model ?? null, a.cwd ?? null, a.maxWorkers ?? null, a.approvals ?? null, a.effort ?? null, a.serviceTier ?? null, a.look ? JSON.stringify(a.look) : null];
  const get = (key: string) => (db.query("select value from meta where key = ?").get(key) as { value: string } | null)?.value ?? null;
  const set = (key: string, value: string) => void db.query("insert into meta (key, value) values (?, ?) on conflict (key) do update set value = excluded.value").run(key, value);
  const actions = actionLog(db);
  const projects = projectStore(db);
  return {
    get,
    set,
    owner: () => JSON.parse(get("owner") ?? '{"id":"owner"}') as Owner,
    setOwner: (o) => set("owner", JSON.stringify(o)),
    settings: () => ({ ...DEFAULTS, ...(JSON.parse(get("settings") ?? "{}") as Partial<Settings>) }),
    setSettings: (s) => set("settings", JSON.stringify(s)),
    setAt: () => JSON.parse(get("set_at") ?? "{}") as SetAt,
    markSet: (at) => set("set_at", JSON.stringify({ ...(JSON.parse(get("set_at") ?? "{}") as SetAt), ...at })),
    agents: () => (db.query("select * from agents order by created_at, rowid").all() as Raw[]).map(rowOf),
    agent: (id) => {
      const r = db.query("select * from agents where id = ?").get(id) as Raw | null;
      return r ? rowOf(r) : null;
    },
    add: (a) =>
      void db
        .query("insert into agents (id, name, tone, host, runtime, model, cwd, max_workers, approvals, effort, service_tier, look, dir, paused, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(a.id, ...spec(a), a.dir, a.paused ? 1 : 0, a.createdAt),
    update: (id, version, a) =>
      db
        .query("update agents set name = ?, tone = ?, host = ?, runtime = ?, model = ?, cwd = ?, max_workers = ?, approvals = ?, effort = ?, service_tier = ?, look = ?, version = version + 1 where id = ? and version = ? and removed_at is null")
        .run(...spec(a), id, version).changes === 1,
    setPaused: (id, paused) => void db.query("update agents set paused = ? where id = ?").run(paused ? 1 : 0, id),
    setRemoved: (id, r) => void db.query("update agents set removed_at = ?, purge_at = ?, export = ?, moved_to = ? where id = ?").run(r?.at ?? null, r?.purgeAt ?? null, r?.export ?? null, r?.to ?? null, id),
    forget(id) {
      db.query("delete from agents where id = ?").run(id);
      actions.forget(id);
      projects.forget(id);
    },
    actions,
    devices: deviceStore(db),
    push: pushStore(db),
    templates: templateStore(db),
    packages: packageStore(db),
    projects,
    tx: (f) => db.transaction(f)(),
    close: () => db.close(),
  };
}
