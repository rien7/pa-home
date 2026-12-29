// Backups of everything the daemon hosts, and what becomes of old data.
//
// `backups/pa-home-<time>.tar` holds `backup.json` (who the owner is, the
// settings, the templates, which agents), `projects.json` (the projects, with their notes
// and those about the owner) and each agent's archive as `export.ts` makes it.
// The key that seals the messengers' and servers' secrets is not in there: on
// another machine they are connected again, unless the owner brings the key.
// Once an hour what is due is made, and what is past its time goes.

import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { ARCHIVE_PIECE, type BackupView, type Settings, type Snapshot, type Tone } from "../../protocol/src/index.ts";
import pkg from "../package.json";
import { firstFile, stamp, tar, whole } from "./archive.ts";
import { exported } from "./export.ts";
import { expand } from "./home.ts";
import type { Host } from "./host.ts";
import { forgetMessages } from "./forget.ts";
import { exportedProject, exportProject, projectsIn, readProject } from "./project-export.ts";
import { type Brought, type KeptProject, OWNERS } from "./projects.ts";
import { Refused } from "./refused.ts";
import type { Template } from "./templates.ts";

const FORMAT = 1;
const PROJECTS = "projects.json";
const DAY = 24 * 3_600_000;

/** `backup.json`. */
interface Manifest {
  format: number;
  madeAt: number;
  daemon: string;
  owner?: string;
  settings: Settings;
  agents: { id: string; name: string; tone: Tone; runtime: string; paused: boolean }[];
  /** Absent in one from before there were any. */
  templates?: Template[];
  /** There is a `projects.json`: not in one from before there were any. */
  projects?: true;
}

/** What a backup has that is no agent's and no project's. */
type Rest = Pick<Manifest, "owner" | "settings" | "templates">;

/** What of an archive comes back, and who hears of each once it is there. */
export interface Restoring {
  /** Absent: all in it. */
  agents?: string[];
  /** An agent that was not here is not started. */
  paused?: boolean;
  /** What is no agent's, too: its projects, and what `restore` returns. */
  rest?: boolean;
  agent(r: Awaited<ReturnType<Host["load"]>>): void;
  project(r: Brought & { madeAt: number }): void;
}

export interface Backups {
  view(): Snapshot["backup"];
  /** Hears that `view` or the list changed. */
  on(listener: () => void): () => void;
  /** Newest first. */
  list(): Promise<BackupView[]>;
  /** Any archive on this machine. */
  look(path: string): Promise<BackupView>;
  make(auto?: boolean): Promise<string>;
  /** Brings back what is in an archive, one after another; stops at the first that does not come. What is left of the rest is the caller's to set. */
  restore(path: string, o: Restoring): Promise<Rest | null>;
  remove(path: string): Promise<void>;
  /** A piece of one of the archives of `list`. */
  piece(path: string, from: number): Promise<{ bytes: Uint8Array<ArrayBuffer>; size: number }>;
  /** Takes an agent's archive from another machine, piece by piece and in order; once all of it is here and is one, it is among the others (`path`). */
  take(piece: { id?: string; from: number; size: number; bytes: Uint8Array }): Promise<{ id: string; path?: string }>;
  /** What is due: a backup, old archives, old messages. */
  tick(): Promise<void>;
}

/** The time in a file's name, as `stamp` wrote it. */
const timeOf = (name: string): number | null => {
  const m = /-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)(?:-auto)?(?:-\d+)?\.tar(?:\.gz)?$/.exec(name);
  return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!) : null;
};
/** The name of one that is not all here yet starts so. */
const COMING = ".coming-";
const AUTO = /-auto(-\d+)?\.tar$/;

export function createBackups(o: { host: Host; now?: () => number; log?: (line: string) => void }): Backups {
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  const { home } = o.host;
  const dirs = { all: join(home, "backups"), agent: join(home, "exports") };
  const filesIn = (dir: string): string[] => {
    try {
      return readdirSync(dir).filter((f) => !f.startsWith(".") && timeOf(f) !== null).sort((a, b) => timeOf(b)! - timeOf(a)!);
    } catch {
      // None was made yet.
      return [];
    }
  };
  let making: Promise<string> | null = null;
  let problem: Snapshot["backup"]["problem"];
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const l of listeners) l();
  };

  const manifest = async (path: string): Promise<Manifest | null> => {
    try {
      const m = JSON.parse((await firstFile(path, "backup.json")) ?? "null") as Manifest | null;
      return m?.format === FORMAT && Array.isArray(m.agents) ? m : null;
    } catch {
      return null;
    }
  };

  type Known = Omit<BackupView, "agents"> & { agents: Omit<BackupView["agents"][number], "here">[] };
  const seen = new Map<string, Known | null>();
  const known = async (path: string): Promise<Known | null> => {
    const { size, mtimeMs } = statSync(path);
    const key = `${path}|${size}|${mtimeMs}`;
    if (!seen.has(key)) {
      const m = await manifest(path);
      const x = m ? null : await exported(path);
      const agent = x?.agent;
      const p = m || x ? null : await exportedProject(path);
      seen.set(
        key,
        m
          ? { path, of: "all", at: m.madeAt, bytes: size, ...(AUTO.test(path) ? { auto: true } : {}), agents: m.agents.map((a) => ({ id: a.id, name: a.name, tone: a.tone, runtime: a.runtime })) }
          : agent
            ? { path, of: "agent", at: x.exportedAt, bytes: size, agents: [{ id: agent.id, name: agent.name, tone: agent.tone, runtime: agent.runtime }] }
            : p
              ? { path, of: "project", project: { kind: p.id === OWNERS.id ? "owner" : "project", name: p.name }, at: p.exportedAt, bytes: size, agents: [] }
              : null,
      );
    }
    return seen.get(key)!;
  };
  const viewOf = (k: Known): BackupView => {
    const here = new Set([...o.host.agents().map((a) => a.row.id), ...o.host.removed().map((r) => r.id)]);
    return { ...k, agents: k.agents.map((a) => ({ ...a, ...(here.has(a.id) ? { here: true as const } : {}) })) };
  };

  const make = (auto = false): Promise<string> => {
    making ??= (async () => {
      changed();
      try {
        const at = now();
        const path = await whole(dirs.all, `pa-home-${stamp(at)}${auto ? "-auto" : ""}`, ".tar", async (staging) => {
          const agents = o.host.agents().map((a) => a.row);
          const about: Manifest = {
            format: FORMAT,
            madeAt: at,
            daemon: pkg.version,
            ...(o.host.owner().name ? { owner: o.host.owner().name } : {}),
            settings: o.host.settings(),
            agents: agents.map((a) => ({ id: a.id, name: a.name, tone: a.tone, runtime: a.runtime, paused: a.paused })),
            templates: o.host.templates.all(),
            projects: true,
          };
          writeFileSync(join(staging, "backup.json"), JSON.stringify(about, null, 2));
          writeFileSync(join(staging, PROJECTS), JSON.stringify(await o.host.projects.keep()));
          for (const a of agents) await o.host.export(a.id, staging, a.id);
          const made = join(staging, "out.tar");
          await tar(["-cf", made, "-C", staging, "backup.json", PROJECTS, ...agents.map((a) => `${a.id}.tar.gz`)]);
          return made;
        });
        problem = undefined;
        log(`backed up to ${path}`);
        return path;
      } catch (e) {
        problem = { at: now(), detail: e instanceof Error ? e.message : String(e) };
        log(`not backed up: ${problem.detail}`);
        throw e;
      } finally {
        making = null;
        changed();
      }
    })();
    return making;
  };

  const look = async (given: string): Promise<BackupView> => {
    const path = expand(given.trim());
    if (!given.trim() || !existsSync(path) || !statSync(path).isFile()) throw new Refused("not_found", `no file ${path}`, "backup");
    const k = await known(path);
    if (!k) throw new Refused("invalid", "not a backup", "backup");
    return viewOf(k);
  };

  const forgetOld = async () => {
    // What stopped coming halfway.
    for (const f of existsSync(dirs.agent) ? readdirSync(dirs.agent) : []) if (f.startsWith(COMING) && statSync(join(dirs.agent, f)).mtimeMs < now() - DAY) rmSync(join(dirs.agent, f), { force: true });
    const { backup, keepExports, keepMessages } = o.host.settings();
    if (backup) for (const f of filesIn(dirs.all).filter((f) => AUTO.test(f)).slice(backup.keep)) rmSync(join(dirs.all, f), { force: true });
    if (keepExports) {
      // Of an agent that can still be taken back, it stays.
      const needed = new Set(o.host.removed().map((r) => basename(r.export)));
      for (const f of filesIn(dirs.agent)) if (!needed.has(f) && timeOf(f)! < now() - keepExports * DAY) rmSync(join(dirs.agent, f), { force: true });
    }
    if (keepMessages)
      for (const a of o.host.agents()) {
        const n = await o.host.use(a.row.id, async (h) => forgetMessages({ inbox: h.inbox, agent: h.id, tasks: new Set((await h.crew.crew().list({ all: true })).map((t) => t.id)), before: now() - keepMessages * DAY, now: now(), files: join(a.row.dir, "files") }))?.catch((e) => (log(`[${a.row.id}] old messages were not forgotten: ${e instanceof Error ? e.message : String(e)}`), 0));
        if (n) log(`[${a.row.id}] forgot ${n} messages older than ${keepMessages} days`);
      }
  };

  /** One of those the daemon made or took, by name: nothing else of this machine is read or deleted for the app. */
  const mine = (path: string) => {
    if (!Object.values(dirs).includes(dirname(path)) || timeOf(basename(path)) === null || !existsSync(path)) throw new Refused("not_found", `no archive ${path}`, "backup");
    return path;
  };

  return {
    view() {
      const [last] = filesIn(dirs.all);
      return { making: making !== null, ...(last ? { last: { at: timeOf(last)!, path: join(dirs.all, last) } } : {}), ...(problem ? { problem } : {}) };
    },
    on(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    async list() {
      const paths = Object.values(dirs).flatMap((d) => filesIn(d).map((f) => join(d, f)));
      const all = await Promise.all(paths.map((p) => known(p).catch(() => null)));
      return all.filter((k) => k !== null).map(viewOf).sort((a, b) => b.at - a.at);
    },
    look,
    make,
    async restore(given, { agents, paused, rest: all, agent: each, project }) {
      const { path, of, at: madeAt, agents: inside } = await look(given);
      const under = join(home, "agents");
      const bring = (kept: KeptProject[]) => o.host.projects.bring(kept, (p) => exportProject(p, dirs.agent, now()), (b) => project({ ...b, madeAt }));
      if (of === "project") {
        await bring([await readProject(path, under)]);
        changed();
        return null;
      }
      const wanted = agents ?? inside.map((a) => a.id);
      const lost = wanted.find((id) => !inside.some((a) => a.id === id));
      if (lost !== undefined) throw new Refused("not_found", `${lost} is not in it`, "backup");
      if (of === "agent") {
        for (const _ of wanted) each(await o.host.load(path, paused));
        return null;
      }
      const m = (await manifest(path))!;
      mkdirSync(under, { recursive: true, mode: 0o700 });
      const staging = mkdtempSync(join(under, ".restoring-"));
      try {
        // Read before anything is brought back: with projects that are not as they should be, nothing is.
        let projects: KeptProject[] | null = null;
        if (all && m.projects) {
          await tar(["-xf", path, "-C", staging, PROJECTS]);
          projects = projectsIn(readFileSync(join(staging, PROJECTS), "utf8"));
        }
        for (const id of wanted) {
          await tar(["-xf", path, "-C", staging, `${id}.tar.gz`]);
          each(await o.host.load(join(staging, `${id}.tar.gz`), paused || m.agents.find((a) => a.id === id)?.paused));
          rmSync(join(staging, `${id}.tar.gz`), { force: true });
        }
        if (!all) return null;
        if (projects) {
          await bring(projects);
          changed();
        }
        return { settings: m.settings, ...(m.owner ? { owner: m.owner } : {}), ...(m.templates ? { templates: m.templates } : {}) };
      } finally {
        rmSync(staging, { recursive: true, force: true });
      }
    },
    async remove(path) {
      mine(path);
      if (o.host.removed().some((r) => r.export === path)) throw new Refused("busy", "its agent can still be taken back", "backup");
      rmSync(path);
      changed();
    },
    async piece(path, from) {
      const file = Bun.file(mine(path));
      return { bytes: new Uint8Array(await file.slice(from, from + ARCHIVE_PIECE).arrayBuffer()), size: file.size };
    },
    async take({ id = crypto.randomUUID(), from, size, bytes }) {
      const wrong = (what: string) => new Refused("invalid", what, "backup");
      if (!/^[0-9a-f-]{36}$/.test(id) || !Number.isSafeInteger(from) || !Number.isSafeInteger(size) || !bytes.length || bytes.length > ARCHIVE_PIECE || from + bytes.length > size) throw wrong("not a piece");
      const part = join(dirs.agent, `${COMING}${id}`);
      if (!from) {
        mkdirSync(dirs.agent, { recursive: true, mode: 0o700 });
        writeFileSync(part, "", { mode: 0o600 });
      }
      if (!existsSync(part) || statSync(part).size !== from) throw wrong("not the next piece");
      appendFileSync(part, bytes);
      if (from + bytes.length < size) return { id };
      const x = await exported(part);
      if (!x) {
        rmSync(part, { force: true });
        throw wrong("not an agent's archive");
      }
      const name = `${x.agent.id}-${stamp(x.exportedAt)}`;
      let path = join(dirs.agent, `${name}.tar.gz`);
      for (let n = 2; existsSync(path); n++) path = join(dirs.agent, `${name}-${n}.tar.gz`);
      chmodSync(part, 0o600);
      renameSync(part, path);
      changed();
      return { id, path };
    },
    async tick() {
      const every = o.host.settings().backup?.every;
      const [last] = filesIn(dirs.all);
      // A little early rather than an hour late.
      if (every && (!last || now() - timeOf(last)! >= (every === "day" ? DAY : 7 * DAY) - 30 * 60_000)) await make(true).catch(() => undefined);
      await forgetOld();
    },
  };
}
