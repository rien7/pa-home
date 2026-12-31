// The agents this daemon hosts: each brought up from its row in the store,
// started, paused, changed and removed while the others go on. An agent that
// does not run (paused, or its runtime cannot) is still opened, unstarted, on
// its own data, so what it has stays readable.

import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readdirSync, rmdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { scriptedRuntime } from "@botiverse/oar/testing";
import type { AvailableInstallation, Runtime } from "@botiverse/oar";
import type { HostTool, ServedMcpTools } from "@botiverse/oar/mcp";
import { sqlQueue } from "@rien7/agent/index";
import type { Activity, AgentPlugin } from "@rien7/agent/kit";
import { type AgentProblem, type AgentSpec, type AgentState, type Command, OWN_SETTINGS, type OwnSetting, type RemovedAgent, RESTART_KEEP_MS, type Settings } from "../../protocol/src/index.ts";
import { type ActionLog, attentionAct, mountAct, proposedActs } from "./actions.ts";
import { createJudges, type JudgeGiven, type Judges } from "./judge.ts";
import type { Judge } from "@rien7/agent/judge";
import { randomBytes } from "node:crypto";
import { ownerAsks } from "./memory.ts";
import { handedText } from "./approval-text.ts";
import { APP, CHAT, type HostedAgent, type HostedAgentOptions, hostAgent } from "./agent.ts";
import type { MessengerServers } from "./channels.ts";
import { exportAgent, putInPlace, unpack } from "./export.ts";
import { expand } from "./home.ts";
import { createPackages, type Packages } from "./packages.ts";
import { heldCalls } from "./held-calls.ts";
import { projectPlugin } from "./project-plugin.ts";
import { ownerLinePlugin } from "./owner-line.ts";
import { outsidePlugin } from "./outside.ts";
import { proposePlugin } from "./project-propose.ts";
import { sessionPlugin } from "./session-plugin.ts";
import { todoPlugin } from "./todo-plugin.ts";
import { createProjects, type Projects } from "./projects.ts";
import { Refused } from "./refused.ts";
import { checkRuntime, turnProblem } from "./runtimes.ts";
import { changed as changedSettings, later, machineZone, ownerNote, quietFrom, quietUntil } from "./settings.ts";
import { cleanSpec, needsRestart } from "./spec.ts";
import type { AgentRow, Owner, SetAt, Store } from "./store.ts";
import type { TemplateStore } from "./templates.ts";

type SettingsChange = Extract<Command, { kind: "settings_update" }>["settings"];

/** When a copy says it was set; refused (`invalid`) when that is no time. */
const timeOf = (at: unknown): number => (Number.isFinite(at) && (at as number) >= 0 ? (at as number) : refuseAt());
const refuseAt = (): never => {
  throw new Refused("invalid", "at: no time", "at");
};

const DAY_MS = 24 * 3_600_000;

/** Of an agent's directory, where its conversations with others than the owner work (`sessions.ts`). Nothing is in there to keep. */
const APART = "sessions";

/** How long an agent that is let go waits for what still reads its data, and then for what still writes in it. */
const DRAIN_MS = 5000;

/** An agent as the desk reads it. */
export interface DeskAgent {
  row: AgentRow;
  state: AgentState;
  problem?: AgentProblem;
  /** Its data, open; null while it is brought up or down, or when it cannot be opened. Read it through `use`. */
  hosted: HostedAgent | null;
  /** It runs: it takes what the owner says. */
  live: boolean;
  /** When it last started, to tell this run's failures from older ones. */
  startedAt: number;
}

/** What a runtime needs besides its id. */
export interface RuntimeUse {
  runtime: Runtime | undefined;
  /** More of the agent's options (a scripted runtime's own tools). */
  extra?: Pick<HostedAgentOptions, "policies"> & { plugins?: AgentPlugin[] };
}

export interface HostOptions {
  store: Store;
  /** The daemon's directory: new agents' data and exports go under it. */
  home: string;
  /** The runtime of an agent; `agent` gives the agent once it is up. */
  runtime(id: string, agent: () => HostedAgent | null): RuntimeUse;
  serve?: (o: { name: string; tools: HostTool[] }) => Promise<ServedMcpTools>;
  /** How to start this program as the served tools' stdio bridge (`HostAgentOptions.bridge`). */
  bridge?: { command: string; args?: string[] };
  /** Seals the agents' secrets (`sealingKey`). */
  key?: Uint8Array;
  /** Stand-ins for the messengers' servers. */
  servers?: MessengerServers;
  /** The judge of what the owner set. Default: the kit's (`judgeOf`). */
  judge?: (g: JudgeGiven) => Judge;
  /** What a new agent's id ends in. */
  tail?: () => string;
  /** How long a new MCP server is waited for. */
  tryMs?: number;
  /** How long an agent that is let go waits for its data (`DRAIN_MS`). */
  drainMs?: number;
  /** How long `prepare` is good for. */
  keepMs?: number;
  now?: () => number;
  log?: (line: string) => void;
}

export interface Host {
  /** The daemon's directory. */
  home: string;
  owner(): Owner;
  agents(): DeskAgent[];
  removed(): RemovedAgent[];
  /**
   * Does something with an agent's data. An agent is not reopened while this
   * runs: two connections on one database, one of them in a transaction, would
   * wait for each other. Null: it is not open now.
   */
  use<T>(id: string, f: (h: HostedAgent, a: DeskAgent) => Promise<T>): Promise<T> | null;
  /** Hears that something may have changed: an agent's state, or anything in it. */
  on(listener: () => void): () => void;
  /** `at`: a copy of the name set on another computer then (`later`). */
  setOwnerName(name: string, at?: number): Promise<void>;
  settings(): Settings;
  setAt(): SetAt;
  /** What the owner did. */
  actions: ActionLog;
  /** `at`: a copy of the owner's own settings, set on another computer then; each is taken where it is `later`. */
  setSettings(by: SettingsChange, at?: number): void;
  /** What judges what comes in for every agent (`attention.ts`). */
  judges: Judges;
  /** What new agents can start from. */
  templates: TemplateStore;
  /** The plugins of this machine. An agent that has one starts again when it is replaced, and goes without it when it is removed. */
  packages: Packages;
  projects: Projects;
  /** The owner gave an agent an item of a project to do: it is told, and so woken. */
  handed(project: string, agent: string, todo: string): void;
  /** `first`: gives it what it starts with; when that fails there is no new agent. */
  create(spec: AgentSpec, first?: (h: HostedAgent) => Promise<void>): Promise<string>;
  update(id: string, version: number, spec: AgentSpec): Promise<void>;
  pause(id: string): Promise<void>;
  resume(id: string): Promise<void>;
  /** Where its archive is. `to`: the computer it goes on on. */
  remove(id: string, to?: string): Promise<string>;
  restore(id: string): Promise<void>;
  /** Its archive, made in `dir` (else among the exports) while it goes on. */
  export(id: string, dir?: string, name?: string): Promise<string>;
  /**
   * An agent as it was in its archive: new here, or in the place of the one it
   * was made of, which is exported first (`was`; a removed one was before). A
   * work directory that is not on this machine is left out.
   */
  load(path: string, paused?: boolean): Promise<{ id: string; madeAt: number; was?: string }>;
  /** A runtime was fixed: its agents that could not run, or whose last turn it failed, start again. */
  retry(runtime: string): Promise<void>;
  /** The runtimes of the agents that are not paused. */
  runtimesInUse(): string[];
  /** The runtimes some agent waits for. */
  waitingFor(): string[];
  /** Deletes the data of removed agents whose time is up. */
  purge(): void;
  /** Begins nothing new until another daemon takes over, `by` then at the latest; for a while only, unless it is said again. */
  prepare(by: number): void;
  /** Since when, and which agents are at something still. */
  restarting(): { since: number; by: number; agents: string[] } | null;
  /** Settles when no agent is being brought up or down. */
  idle(): Promise<void>;
  close(): Promise<void>;
}

interface Entry extends DeskAgent {
  db: Database | null;
  /** What `use` has going. */
  using: Set<Promise<unknown>>;
  /** What is done to it, one after another. */
  queue: Promise<void>;
  offs: (() => void)[];
}

/** Stands in for the runtime of an agent that is only opened: it never gets a turn. */
const idleRuntime = () => scriptedRuntime({ id: "idle", model: "none", turn: (t) => t.say("") });

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** It, in any of its conversations, or a worker of its, is in a turn, or something it began runs beside one. A worker that waits for its turn is taken up again after a restart. */
export const atWork = (a: Activity): boolean => !!a.turn || a.calls.length > 0 || a.tasks.length > 0 || !!a.runs?.some((r) => r.activity && (r.activity.turn || r.activity.calls.length > 0 || r.activity.tasks.length > 0)) || a.work.some((w) => w.plugin !== "crew") || a.workers.some(atWork);

/** An id from the name's Latin letters, else `agent`; numbered when it is taken. */
export function newId(name: string, taken: (id: string) => boolean, tail: () => string = randomTail): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^[^a-z]+|-+$/g, "")
      .slice(0, 24)
      .replace(/-+$/, "") || "agent";
  for (;;) {
    const id = `${base}-${tail()}`;
    if (!taken(id)) return id;
  }
}
/** Four letters or digits: an agent that is moved keeps its id, so it is one no agent of another machine has. */
const randomTail = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => (n % 36).toString(36)).join("");

export function createHost(o: HostOptions): Host {
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const l of listeners) l();
  };
  const entries = new Map<string, Entry>();
  let closed = false;
  let ending: { since: number; by: number } | null = null;
  let lapse: ReturnType<typeof setTimeout> | undefined;

  const packages = createPackages({ store: o.store.packages, home: o.home, now });
  // Without the daemon's key, one of this run's own: no key outlives it.
  const judges = createJudges({ get: o.store.get, set: o.store.set, key: o.key ?? randomBytes(32), ...(o.judge ? { make: o.judge } : {}) });

  const projects = createProjects({ store: o.store.projects, agents: () => [...entries.values()].map((e) => ({ id: e.row.id, name: e.row.name })), nameOf: (id) => o.store.agent(id)?.name, now, ...(o.key ? { key: o.key } : {}), changed() {
    for (const e of entries.values()) e.hosted?.projectsChanged();
    changed();
  } });

  const exportsDir = join(o.home, "exports");
  /** Where workers sent for a project work, when the owner gave it a directory. */
  const dirOfProject = (id: string | undefined) => {
    const dir = id === undefined ? undefined : projects.all().find((p) => p.id === id)?.cwd;
    return dir && expand(dir);
  };
  const workDir = (row: AgentRow) => (row.cwd ? expand(row.cwd) : join(row.dir, "work"));

  /** Stops it and lets go of its data, once nothing reads it any more. */
  const letGo = async (e: Entry) => {
    const was = e.hosted;
    e.live = false;
    e.hosted = null;
    for (const off of e.offs.splice(0)) off();
    await was?.close().catch((x) => log(`[${e.row.id}] did not close cleanly: ${message(x)}`));
    // Bounded: what was asked of a run that is over may never answer.
    const settled = async (what: Promise<unknown>) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([what, new Promise((r) => (timer = setTimeout(r, o.drainMs ?? DRAIN_MS)))]);
      clearTimeout(timer);
    };
    await settled(Promise.all(e.using));
    // A write begun before it closed may be under way still. Closed in the middle of that, the file stays locked, and the agent could not start again on it. One that never ends is given up: what it wrote goes, and the file is free.
    if (e.db) await settled(sqlQueue(e.db, () => undefined));
    if (e.db?.inTransaction) e.db.exec("ROLLBACK");
    e.db?.close();
    e.db = null;
  };

  const connect = (e: Entry): Database => {
    e.db?.close();
    e.db = new Database(join(e.row.dir, "agent.db"));
    return e.db;
  };

  const open = async (e: Entry, use: RuntimeUse & { runtime: Runtime }, installation: AvailableInstallation, serve: boolean): Promise<HostedAgent> => {
    const { row } = e;
    const cwd = workDir(row);
    if (!row.cwd) mkdirSync(cwd, { recursive: true });
    const db = connect(e);
    await projects.ready(row.id);
    const held = heldCalls(projects, row.id);
    const hosted = await hostAgent({
      id: row.id,
      name: row.name,
      owner: o.store.owner(),
      runtime: use.runtime,
      installation,
      sessionOptions: (conversation, project) => ({ cwd: dirOfProject(project) ?? cwd, ...(row.model ? { model: row.model } : {}), ...(row.effort ? { effort: row.effort } : {}), ...(row.serviceTier ? { serviceTier: row.serviceTier } : {}), env: { CONVERSATION: conversation } }),
      db,
      ...(serve && o.serve ? { serve: o.serve, ...(o.bridge ? { bridge: o.bridge } : {}) } : {}),
      about: () => ownerNote(o.store.settings()),
      zone: () => o.store.settings().timeZone ?? machineZone(),
      judge: () => judges.current(),
      quietUntil: (at) => quietUntil(o.store.settings(), at),
      quietFrom: (at) => quietFrom(o.store.settings(), at),
      onAttention(was, did) {
        o.store.actions.add({ ...attentionAct(row.id, was, did, true), at: now(), name: e.row.name });
        changed();
      },
      mode: () => e.row.approvals ?? o.store.settings().approvals,
      ...(row.maxWorkers ? { maxWorkers: row.maxWorkers } : {}),
      ...(o.key ? { key: o.key } : {}),
      files: join(row.dir, "files"),
      installed: packages,
      kept: join(row.dir, "packages"),
      cwd,
      places: () => projects.all().flatMap((p) => (p.cwd && !p.archivedAt && p.agents.includes(row.id) ? [expand(p.cwd)] : [])),
      apart: join(row.dir, APART),
      ...(o.servers ? { servers: o.servers } : {}),
      log,
      // Only an agent that runs has its MCP servers.
      ...(serve ? { reload: () => void next(e, () => (entries.get(row.id) === e ? bring(e) : Promise.resolve())) } : {}),
      ...(o.tryMs ? { tryMs: o.tryMs } : {}),
      resting: () => ending !== null,
      ...use.extra,
      spaces: held.spaces,
      projects,
      // They go by the notes themselves: a call may be run while the agent is not here yet, or not any more.
      plugins: (memory, given, whose) => [
        projectPlugin({ projects, held, agent: row.id, given, ledger: async () => (e.hosted ? e.hosted.kit.engine.ledger(e.hosted.kit.conversation) : null), memory }),
        ownerLinePlugin({ projects, held, agent: row.id, home: () => memory.space(), now }),
        proposePlugin({
          projects,
          agent: row.id,
          made(was, is) {
            for (const act of proposedActs(was, is, (id) => entries.get(id)?.row.name)) o.store.actions.add({ ...act, agent: row.id, at: now(), name: e.row.name });
            changed();
          },
        }),
        todoPlugin({
          projects,
          held,
          agent: row.id,
          given,
          mounted(project, plugin, on) {
            o.store.actions.add({ ...mountAct(project, plugin, on, projects.all(), row.id), at: now(), name: e.row.name });
            changed();
          },
        }),
        outsidePlugin({ projects, held, agent: row.id, owner: o.store.owner().id, chat: CHAT, given, whose, home: () => memory.space(), withWhom: async (run) => (await e.hosted?.channels.audience(run))?.name ?? "" }),
        sessionPlugin({ projects, agent: row.id, by: APP, has: async (run) => !!(await e.hosted?.channels.audience(run)), now, asks: () => ownerAsks(memory.space()) }),
        ...(use.extra?.plugins ?? []),
      ],
    });
    e.offs.push(hosted.onChannels(changed), hosted.kit.on(changed), hosted.crew.crew().on(changed), hosted.inbox.on(changed));
    return hosted;
  };

  const settle = (e: Entry, state: AgentState, problem?: AgentProblem) => {
    e.state = state;
    if (problem) e.problem = problem;
    else delete e.problem;
    changed();
  };

  /** Brings an agent to what its row says: down first, then running, or open and not running. */
  const bring = async (e: Entry) => {
    await letGo(e);
    if (closed) return;
    mkdirSync(e.row.dir, { recursive: true, mode: 0o700 });
    let problem: AgentProblem | undefined;
    if (!e.row.paused) {
      settle(e, "starting");
      try {
        const use = o.runtime(e.row.runtime, () => e.hosted);
        const check = await checkRuntime(e.row.runtime, use.runtime);
        if (check.ok && use.runtime) {
          e.hosted = await open(e, { ...use, runtime: use.runtime }, check.installation, true);
          e.startedAt = now();
          await e.hosted.start();
          e.live = true;
          return settle(e, "running");
        }
        if (!check.ok) problem = check.problem;
      } catch (x) {
        // The runtime will not have the agent as it is (its tools, say): another runtime will, the same one again will not.
        problem = { kind: (x as { failure?: unknown } | null)?.failure === "refused" ? "runtime_refused" : "failed", detail: message(x) };
        await letGo(e);
      }
      log(`[${e.row.id}] does not run: ${problem?.kind}${problem?.detail ? ` (${problem.detail})` : ""}`);
    }
    try {
      e.hosted = await open(e, { runtime: idleRuntime() }, { kind: "available", via: "bundled" }, false);
    } catch (x) {
      e.hosted = null;
      problem ??= { kind: "failed", detail: message(x) };
    }
    settle(e, problem ? "error" : "paused", problem);
  };

  /** One thing at a time per agent; what fails is the caller's to hear, and does not stop what waits behind it. */
  const next = <T>(e: Entry, f: () => Promise<T>): Promise<T> => {
    const r = e.queue.then(f);
    e.queue = r.then(
      () => undefined,
      () => undefined,
    );
    return r;
  };

  const entryOf = (row: AgentRow): Entry => ({ row, state: row.paused ? "paused" : "starting", hosted: null, live: false, startedAt: 0, db: null, using: new Set(), queue: Promise.resolve(), offs: [] });
  const add = (row: AgentRow): Entry => {
    const e = entryOf(row);
    entries.set(row.id, e);
    return e;
  };

  const entry = (id: string): Entry => {
    const e = entries.get(id);
    if (!e) throw new Refused("not_found", `no agent ${id}`);
    return e;
  };
  const reread = (e: Entry) => {
    e.row = o.store.agent(e.row.id) ?? e.row;
  };

  for (const row of o.store.agents()) if (!row.removed) void next(add(row), () => bring(entries.get(row.id)!));

  return {
    home: o.home,
    owner: () => o.store.owner(),
    agents: () => [...entries.values()],
    removed: () =>
      o.store
        .agents()
        .filter((r) => r.removed)
        .map((r) => ({ id: r.id, name: r.name, tone: r.tone, removedAt: r.removed!.at, purgeAt: r.removed!.purgeAt, export: r.removed!.export, ...(r.removed!.to ? { to: r.removed!.to } : {}) })),
    use(id, f) {
      const e = entry(id);
      if (!e.hosted) return null;
      const doing = f(e.hosted, e);
      const over = doing.catch(() => undefined).finally(() => e.using.delete(over));
      e.using.add(over);
      return doing;
    },
    on(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },

    async setOwnerName(given, at) {
      const name = given.trim();
      if (!name || name.length > 40) throw new Refused("invalid", "name: empty or too long", "name");
      if (at !== undefined && !later(timeOf(at), name, o.store.setAt().name, o.store.owner().name)) return;
      o.store.setOwner({ ...o.store.owner(), name });
      o.store.markSet({ name: at ?? now() });
      await Promise.all([...entries.values()].map((e) => next(e, async () => e.hosted?.setOwnerName(name))));
      changed();
    },

    actions: o.store.actions,
    templates: o.store.templates,
    projects,
    handed(project, agent, todo) {
      const e = entries.get(agent);
      // Of one that was put away it can do nothing.
      const p = e && projects.reach(agent).find((x) => x.id === project);
      if (!p) return;
      // In its turn: one that is being started has its chat only then. The item is in the list all the same.
      void next(e, async () => e.hosted?.happened(handedText(project, p.name, todo), { project, todo })).catch((x) => log(`[${agent}] was not told of ${todo}: ${message(x)}`));
    },
    packages: {
      ...packages,
      async install(path, from) {
        const made = await packages.install(path, from);
        for (const e of [...entries.values()]) if (e.hosted?.packages.has(made.name) && !e.row.paused) void next(e, () => (entries.get(e.row.id) === e ? bring(e) : Promise.resolve()));
        changed();
        return made;
      },
      async trustCode(name, approval) {
        await packages.trustCode(name, approval);
        // Its code is had, or no longer, as each of them starts again.
        for (const e of [...entries.values()]) if (e.hosted?.packages.has(name) && !e.row.paused) void next(e, () => (entries.get(e.row.id) === e ? bring(e) : Promise.resolve()));
        changed();
      },
      async remove(name) {
        if (!packages.list().some((p) => p.name === name)) throw new Refused("not_found", `no plugin ${name}`);
        // While it is there still: what an agent signed in to is read off it.
        for (const e of [...entries.values()]) await next(e, async () => e.hosted?.packages.drop(name));
        await packages.remove(name);
        changed();
      },
    },
    judges: {
      ...judges,
      set(given) {
        judges.set(given);
        changed();
      },
    },
    settings: () => o.store.settings(),
    setAt: () => o.store.setAt(),
    setSettings(by, at) {
      const given = by ?? {};
      const was = o.store.settings();
      const keys = Object.keys(given) as (keyof Settings)[];
      const own = (k: keyof Settings): k is OwnSetting => (OWN_SETTINGS as readonly string[]).includes(k);
      let take: SettingsChange = given;
      if (at !== undefined) {
        const other = keys.find((k) => !own(k));
        if (other) throw new Refused("invalid", `${other}: not the owner's own`, other);
        const stamps = o.store.setAt();
        take = Object.fromEntries(keys.filter((k) => own(k) && later(timeOf(at), given[k], stamps[k], was[k])).map((k) => [k, given[k]]));
        if (!Object.keys(take).length) return;
      }
      o.store.setSettings(changedSettings(was, take));
      const stamped = (Object.keys(take) as (keyof Settings)[]).filter(own);
      if (stamped.length) o.store.markSet(Object.fromEntries(stamped.map((k) => [k, at ?? now()])));
      changed();
    },

    async create(given, first) {
      const spec = cleanSpec(given);
      const known = new Set(o.store.agents().map((r) => r.id));
      const id = newId(spec.name, (x) => known.has(x) || existsSync(join(o.home, "agents", x)), o.tail);
      const row = { ...spec, id, dir: join(o.home, "agents", id), paused: false, createdAt: now() };
      if (first) {
        // Not one of the agents before it has all of it.
        mkdirSync(row.dir, { recursive: true, mode: 0o700 });
        const e = entryOf({ ...row, version: 1 });
        try {
          await first(await open(e, { runtime: idleRuntime() }, { kind: "available", via: "bundled" }, false));
          await letGo(e);
        } catch (x) {
          await letGo(e);
          rmSync(row.dir, { recursive: true, force: true });
          throw x;
        }
      }
      o.store.add(row);
      const e = add(o.store.agent(id)!);
      void next(e, () => bring(e));
      changed();
      return id;
    },

    async update(id, version, given) {
      const e = entry(id);
      const spec = cleanSpec(given);
      const before = e.row;
      if (!o.store.update(id, version, spec)) throw new Refused("changed", `agent ${id} is at version ${before.version}, not ${version}`);
      reread(e);
      if (needsRestart(before, e.row)) void next(e, () => bring(e));
      changed();
    },

    async pause(id) {
      const e = entry(id);
      o.store.setPaused(id, true);
      reread(e);
      await next(e, () => bring(e));
    },

    async resume(id) {
      const e = entry(id);
      o.store.setPaused(id, false);
      reread(e);
      settle(e, "starting");
      void next(e, () => bring(e));
    },

    async remove(id, to) {
      const e = entry(id);
      const path = await next(e, async () => {
        await letGo(e);
        try {
          mkdirSync(e.row.dir, { recursive: true, mode: 0o700 });
          const path = await exportAgent(e.row, projects.home(e.row.id), exportsDir, now());
          o.store.setRemoved(id, { at: now(), purgeAt: now() + o.store.settings().keepRemoved * DAY_MS, export: path, ...(to ? { to } : {}) });
        } catch (x) {
          // Nothing is removed without its export: it goes on as it was.
          await bring(e);
          throw x;
        }
        entries.delete(id);
        return o.store.agent(id)!.removed!.export;
      });
      changed();
      return path;
    },

    async restore(id) {
      const row = o.store.agent(id);
      if (!row?.removed) throw new Refused("not_found", `no removed agent ${id}`);
      o.store.setRemoved(id, null);
      const e = add(o.store.agent(id)!);
      void next(e, () => bring(e));
      changed();
    },

    export(id, dir = exportsDir, name) {
      const e = entry(id);
      // Not while it is brought up or down.
      return next(e, () => exportAgent(e.row, projects.home(id), dir, now(), name));
    },

    async load(path, paused = false) {
      const { dir, of } = await unpack(path, join(o.home, "agents"));
      try {
        const { id, createdAt, ...given } = of.agent;
        const missing = given.cwd && !existsSync(expand(given.cwd));
        const spec = cleanSpec(missing ? { ...given, cwd: undefined } : given);
        const row = o.store.agent(id);
        if (row ? row.createdAt !== createdAt : existsSync(join(o.home, "agents", id, "agent.db"))) throw new Refused("taken", `another agent is ${id}`, "backup");
        const e = entries.get(id);
        if (!row || !e) {
          const to = row?.dir ?? join(o.home, "agents", id);
          await projects.bringHome(id, of.home, async () => {
            putInPlace(dir, to);
            o.store.tx(() => {
              if (!row) return o.store.add({ ...spec, id, dir: to, paused, createdAt });
              o.store.setRemoved(id, null);
              o.store.update(id, row.version, spec);
            });
          });
          projects.reset(id);
          const made = add(o.store.agent(id)!);
          void next(made, () => bring(made));
          changed();
          return { id, madeAt: of.exportedAt };
        }
        const was = await next(e, async () => {
          await letGo(e);
          try {
            // What it is to do is the owner's to write also while it is let go: not between the two.
            const kept = await projects.bringHome(id, of.home, async () => {
              const kept = await exportAgent(e.row, projects.home(id), exportsDir, now());
              putInPlace(dir, e.row.dir);
              return kept;
            });
            // It goes on in another session than the one that had them open.
            projects.reset(id);
            o.store.update(id, e.row.version, spec);
            reread(e);
            return kept;
          } finally {
            await bring(e);
          }
        });
        changed();
        return { id, madeAt: of.exportedAt, was };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },

    async retry(runtime) {
      await Promise.all(
        [...entries.values()]
          .filter((e) => e.row.runtime === runtime && !e.row.paused)
          .map((e) =>
            next(e, async () => {
              if (e.live) {
                const [last] = (await e.hosted?.journal.list({ limit: 1 }).catch(() => [])) ?? [];
                if (last?.outcome !== "failed" || !turnProblem(last.failure)) return;
              }
              if (entries.get(e.row.id) === e) await bring(e);
            }),
          ),
      );
    },
    runtimesInUse: () => [...new Set([...entries.values()].filter((e) => !e.row.paused).map((e) => e.row.runtime))],
    waitingFor: () => [...new Set([...entries.values()].filter((e) => e.state === "error" && e.problem && e.problem.kind !== "failed" && e.problem.kind !== "runtime_refused").map((e) => e.row.runtime))],

    purge() {
      for (const row of o.store.agents()) {
        if (!row.removed || row.removed.purgeAt > now()) continue;
        // What the daemon made, by name: the directory may hold more, and a chosen work directory is the owner's.
        for (const f of ["agent.db", "agent.db-wal", "agent.db-shm"]) rmSync(join(row.dir, f), { force: true });
        for (const d of ["files", "packages", APART]) rmSync(join(row.dir, d), { recursive: true, force: true });
        if (!row.cwd) rmSync(join(row.dir, "work"), { recursive: true, force: true });
        if (existsSync(row.dir) && !readdirSync(row.dir).length) rmdirSync(row.dir);
        o.store.forget(row.id);
        log(`[${row.id}] removed ${new Date(row.removed.at).toISOString()}, deleted now; its export stays at ${row.removed.export}`);
        changed();
      }
    },

    prepare(by) {
      if (!ending) log("begins nothing new: another daemon is to take over");
      ending = { since: ending?.since ?? now(), by: Math.min(ending?.by ?? Infinity, by) };
      clearTimeout(lapse);
      lapse = setTimeout(() => {
        ending = null;
        if (closed) return;
        log("goes on as before: no other daemon took over");
        for (const e of entries.values()) if (e.live) e.hosted?.wake();
        changed();
      }, o.keepMs ?? RESTART_KEEP_MS);
      changed();
    },
    restarting: () => ending && { ...ending, agents: [...entries.values()].filter((e) => e.live && e.hosted && atWork(e.hosted.kit.activity())).map((e) => e.row.id) },

    async idle() {
      await Promise.all([...entries.values()].map((e) => e.queue));
    },

    async close() {
      closed = true;
      clearTimeout(lapse);
      await Promise.all(
        [...entries.values()].map((e) => next(e, () => letGo(e))),
      );
      entries.clear();
    },
  };
}
