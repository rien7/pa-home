// The one Snapshot of all the agents a host runs, and the commands on them. Any
// change the host tells of (an agent's state, its activity, a task, an inbox
// entry) takes a new snapshot soon after; what has no events (the journal,
// reminders) is read again on a slow tick. Listeners hear only snapshots that
// differ.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ActionView, BackupView, Command, CommandResult, DiagnosticsView, FetchAsk, FetchRefused, MemorySummary, MemoryView, Message, PackageRefused, Paired, SettingOptions, Snapshot, SourceView, TrustView, HungOn, OnProject, PushTargetView } from "../../protocol/src/index.ts";
import { answerAsk, askAt } from "@rien7/agent/kit";
import type { MemorySpace } from "@rien7/agent/memory";
import { actsOf, answerOf, type Before, labelOf } from "./actions.ts";
import type { HostedAgent } from "./agent.ts";
import { type Backups, createBackups } from "./backups.ts";
import type { Devices } from "./devices.ts";
import { diagnose, saveReport } from "./diagnostics.ts";
import type { Host } from "./host.ts";
import { begin, beginSelf, cleanName, cleanSelf, specOf, startOf } from "./templates.ts";
import { contactNote } from "./contact-notes.ts";
import { editMemory, type LineBack, mayPutNote, memoryView, type NoteBack, notesBrief, putBack, putNotes, putStatusBack, type StatusBack, takeNote, writeStatus } from "./memory.ts";
import { type Machine, thisMachine } from "./machine.ts";
import { isGiven, mountable, onProject } from "./mounts.ts";
import { agentOfHome, OWNER } from "./project-ids.ts";
import { PLUGIN } from "./plugins.ts";
import type { ServerAt } from "./agent-packages.ts";
import type { Push } from "./push.ts";
import type { Relay } from "./relay.ts";
import { type Fetched, pluginFetch, refusedFetch } from "./plugin-fetch.ts";
import { catalog, packageFrom, pluginFrom, Unread } from "./sources.ts";
import { Refused } from "./refused.ts";
import type { Rule } from "./rules.ts";
import type { AttentionDid, AttentionSetup } from "./attention.ts";
import type { TodoBack } from "./todos.ts";
import type { Runtimes } from "./runtimes.ts";
import { scrubActions, scrubText } from "./scrub.ts";
import { quietUntil } from "./settings.ts";
import type { SelfUpdate } from "./self-update.ts";
import { attachment, collectAgent, history, merge, type Part, search, stillAgent } from "./snapshot.ts";

export interface DeskOptions {
  host: Host;
  runtimes: Runtimes;
  /** Absent: a daemon that is nobody's to start. */
  machine?: Machine;
  backups?: Backups;
  /** Absent: no other device gets in. */
  devices?: Devices;
  /** Absent: this daemon can use none. */
  relay?: Relay;
  /** Absent: the owner is woken nowhere. */
  push?: Push;
  /** Absent: this daemon takes no updates. */
  updates?: SelfUpdate;
  now?: () => number;
  /** Where a sign-in to an MCP server sends the browser back to. */
  callback?: () => string;
  /** How soon after a change a snapshot is taken. Default 120 ms. */
  settleMs?: number;
  /** How often everything is read again. Default 2 s. */
  tickMs?: number;
}

export interface Desk {
  snapshot(): Promise<Snapshot>;
  /** Hears every new snapshot that differs from the last. */
  on(listener: (s: Snapshot) => void): () => void;
  /** `device`: the one it came from; null: the app on this machine. */
  command(c: Command, device?: number | null): Promise<CommandResult>;
  /** The browser came back from a sign-in; what to show there. Null: from none begun here. */
  signedIn(url: string): Promise<{ ok: boolean; say: string } | null>;
  history(agent: string, stream: string, limit?: number, before?: number): Promise<Message[]>;
  /** A conversation's messages with these words, newest first. */
  search(agent: string, stream: string, q: string, limit?: number): Promise<Message[]>;
  /** A piece of a file a message came with, and how long all of it is. */
  attachment(agent: string, stream: string, seq: number, index: number, from: number): Promise<{ bytes: Uint8Array<ArrayBuffer>; size: number; name: string }>;
  /** One project's notes in full. */
  memory(project: string): Promise<MemoryView>;
  /** The log's end, and the report made of the state now. */
  diagnostics(): Promise<DiagnosticsView>;
  /** A device gives the code it was shown. */
  pair(code: string, name: string, key?: string): Promise<Paired>;
  /** The device whose token this is. */
  who(token: string): number | null;
  /** The device that has this key at the relay. */
  known(key: string): number | null;
  /** A code is good now. */
  pairing(): boolean;
  /** A piece of an archive of this machine, and how long all of it is. */
  piece(path: string, from: number): Promise<{ bytes: Uint8Array<ArrayBuffer>; size: number }>;
  /** Takes a piece of one from another machine; `path` once it is whole. */
  take(piece: { id?: string; from: number; size: number; bytes: Uint8Array }): Promise<{ id: string; path?: string }>;
  /** Takes a piece of a file the owner gives an agent, for the message it goes with. */
  takeFile(agent: string, piece: { id?: string; from: number; size: number; name?: string; type?: string; bytes: Uint8Array }): Promise<{ id: string }>;
  /** The archives there are, newest first. */
  backups(): Promise<BackupView[]>;
  /** One anywhere on this machine; rejects when it is none. */
  backup(path: string): Promise<BackupView>;
  /** What the owner did, newest first. */
  actions(): Promise<ActionView[]>;
  /** What a server of an agent's plugin would run. */
  trust(agent: string, plugin: string, server: ServerAt): Promise<TrustView>;
  /** Sends a request to the server of a part of an agent's plugin. */
  fetch(to: { agent: string; plugin: string; part: string }, ask: FetchAsk, signal: AbortSignal): Promise<Fetched | FetchRefused>;
  /** What a plugin's code lists for a setting of it, in one agent. */
  options(agent: string, plugin: string, setting: string, signal: AbortSignal, over?: Record<string, string>): Promise<SettingOptions>;
  /** What the sources of extensions have. */
  extensions(signal: AbortSignal): Promise<SourceView[]>;
  /** The package of one of them. */
  /** `host`: the app it is to run in; absent: pa-home. */
  extension(source: string, id: string, signal: AbortSignal, host?: string): Promise<Uint8Array<ArrayBuffer> | PackageRefused>;
  close(): Promise<void>;
}

/** Its server alone: the topic lets one read along. */
const hostOf = (t: PushTargetView) => new URL(t.address).host;

/** How it hangs on one of them; empty: it does not. */
const at = (mounts: readonly HungOn[], project: string) => mounts.filter((m) => m.project === project);

export function createDesk(o: DeskOptions): Desk {
  const now = o.now ?? Date.now;
  const machine = o.machine ?? thisMachine({ home: "", service: null, now });
  const backups = o.backups ?? createBackups({ host: o.host, now });
  const { devices, relay, push, updates } = o;
  const listeners = new Set<(s: Snapshot) => void>();
  let last = "";
  let current: Snapshot | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let taking: Promise<Snapshot> | null = null;
  let closed = false;

  /** Each opened agent's notes in brief, kept while they do not change. */
  const summaries = new WeakMap<HostedAgent, () => Promise<MemorySummary>>();
  const summaryOf = (h: HostedAgent) => {
    let f = summaries.get(h);
    if (!f) {
      const brief = notesBrief(h.id, h.memory.space, now);
      f = async () => (await brief()).summary;
      summaries.set(h, f);
    }
    return f;
  };

  /** What each agent last showed: it goes on showing while the agent is brought up or down. */
  const shown = new Map<string, Part>();

  /** Answers already in the log, and WeChat accounts that were just signed in. */
  const noted = new Set<string>();
  const nameOf = (agent: string) => o.host.agents().find((a) => a.row.id === agent)?.row.name ?? o.host.removed().find((r) => r.id === agent)?.name;
  const note = (a: Parameters<typeof o.host.actions.add>[0]) => {
    const name = a.agent && nameOf(a.agent);
    o.host.actions.add({ ...a, ...(name ? { name } : {}) });
  };
  /** What the owner did that no command tells of. */
  const noteSeen = (parts: Part[]) => {
    for (const p of parts) {
      for (const ask of p.asks) {
        const a = answerOf(ask, o.host.owner().id);
        if (!a || noted.has(a.key)) continue;
        noted.add(a.key);
        note(a);
      }
      for (const b of p.bridges) {
        const key = `${b.agent}/${b.bridge}`;
        if (b.login?.state !== "confirmed") noted.delete(key);
        else if (!noted.has(key)) {
          noted.add(key);
          note({ at: now(), agent: b.agent, did: { kind: "bridge_connect", bridge: b.bridge } });
        }
      }
    }
  };

  const take = async (): Promise<Snapshot> => {
    const agents = o.host.agents();
    const parts = await Promise.all(
      agents.map(async (a) => {
        const id = a.row.id;
        const part = await o.host.use(id, (h) => collectAgent(a, h, summaryOf(h), o.host.restarting() !== null));
        if (part) shown.set(id, part);
        return part ?? stillAgent(a, shown.get(id));
      }),
    );
    for (const id of shown.keys()) if (!agents.some((a) => a.row.id === id)) shown.delete(id);
    noteSeen(parts);
    const settings = o.host.settings();
    const quiet = quietUntil(settings, now());
    const pairing = devices?.pairing();
    const through = relay?.view();
    const ending = o.host.restarting();
    const making = backups.view();
    const judge = o.host.judges.view();
    const runtimes = o.runtimes.views();
    const restarting = ending && { since: ending.since, by: ending.by, waits: { agents: ending.agents, runtimes: runtimes.filter((r) => r.job?.state === "running").map((r) => r.id), ...(making.making ? { backup: true as const } : {}) } };
    const projects = await o.host.projects.views(
      agents.map(({ row: { id, name } }) => ({ id, name, notes: parts.flatMap((p) => p.memory).find((m) => m.agent === id) })),
      o.host.owner().name ?? "",
      (id) => parts.flatMap((p) => [
        ...p.plugins.flatMap((x) => at(x.mounts, id).map((m) => ({ plugin: "server" as const, agent: x.agent, name: x.name, private: m.private, ...(m.own ? { own: m.own } : {}) }))),
        ...p.uses.flatMap((x) => at(x.mounts, id).map((m) => ({ plugin: "package" as const, agent: x.agent, name: x.package, private: m.private, ...(m.own ? { own: m.own } : {}) }))),
      ]),
    );
    return merge({ projects, owner: o.host.owner(), settings, setAt: o.host.setAt(), ...(quiet ? { quietUntil: quiet } : {}), host: { ...machine.view(), ...(restarting ? { restarting } : {}), ...(updates?.view() ? { update: updates.view()! } : {}) }, now: now(), removed: o.host.removed(), runtimes, templates: o.host.templates.list(), packages: o.host.packages.list(), devices: devices?.list() ?? [], ...(pairing ? { pairing } : {}), ...(through ? { relay: through } : {}), pushTargets: push?.list() ?? [], ...(push?.refused() ? { pushRefused: true as const } : {}), backup: making, actions: o.host.actions.rev(), ...(judge ? { judge } : {}) }, parts, o.host.projects.opened);
  };

  /** Something changed while a snapshot was being taken: it may have missed it. */
  let missed = false;

  const refresh = async () => {
    if (closed) return;
    if (taking) {
      missed = true;
      await taking;
      return;
    }
    taking = take();
    let s: Snapshot;
    try {
      s = await taking;
    } finally {
      taking = null;
      if (missed) {
        missed = false;
        soon();
      }
    }
    current = s;
    // `now` changes every time: compare without it.
    const key = JSON.stringify({ ...s, now: 0 });
    if (key === last) return;
    last = key;
    for (const l of listeners) l(s);
  };

  const soon = () => {
    if (timer || closed) return;
    timer = setTimeout(() => {
      timer = null;
      void refresh();
    }, o.settleMs ?? 120);
  };

  /** A snapshot begun after now, told of before this settles. */
  const afresh = async () => {
    await taking?.catch(() => undefined);
    await refresh();
  };

  const offs = [o.host.on(soon), o.runtimes.on(soon), backups.on(soon), ...(relay ? [relay.on(soon)] : []), ...(push ? [push.on(soon)] : []), ...(updates ? [updates.on(soon)] : [])];
  const tick = setInterval(() => void refresh(), o.tickMs ?? 2000);

  /** On its data: there while it is open, running or not. */
  const data = <T>(id: string, f: (h: HostedAgent) => Promise<T>): Promise<T> => {
    const doing = o.host.use(id, f);
    if (!doing) throw new Refused("not_running", `agent ${id} is not open`);
    return doing;
  };
  /** With the agent itself, while it runs. */
  /** A plugin a source the owner gave has, installed from where it came. */
  const installFrom = async (source: string, name: string) => {
    if (!o.host.settings().sources?.includes(source)) throw new Refused("not_found", "no such source");
    const into = await mkdtemp(join(tmpdir(), "pa-home-plugin-"));
    try {
      const dir = await pluginFrom(source, name, into, AbortSignal.timeout(10 * 60_000)).catch((e) => {
        throw e instanceof Unread ? new Refused(e.reason === "not_found" ? "not_found" : e.reason === "damaged" ? "changed" : e.reason === "invalid" || e.reason === "other" || e.reason === "too_large" ? "invalid" : "unreachable", e.message) : e;
      });
      return await o.host.packages.install(dir, source);
    } finally {
      await rm(into, { recursive: true, force: true });
    }
  };
  const live = <T>(id: string, f: (h: HostedAgent) => Promise<T>): Promise<T> =>
    data(id, (h) => {
      if (!o.host.agents().find((a) => a.row.id === id)?.live) throw new Refused("not_running", `agent ${id} is not running`);
      return f(h);
    });

  /** For what can hang on a project: of what an agent was given, only while it has it. */
  const withIt = <T>(m: OnProject, f: (h?: HostedAgent) => Promise<T>): Promise<T> =>
    isGiven(m)
      ? data(m.agent, async (h) => {
          if (!h.given().some((x) => x.plugin === m.plugin && x.name === m.name)) throw new Refused("not_found", `the agent has no ${m.plugin} ${m.name}`);
          return f(h);
        })
      : f();

  /** Changes the notes of a project: an agent's own, in its data, or another. */
  const onNotes = <T>(project: string, f: (space: MemorySpace) => Promise<T>): Promise<T> => {
    const agent = agentOfHome(String(project));
    return agent === null ? o.host.projects.inTurn(String(project), f) : data(agent, (h) => f(h.memory.space()));
  };

  /** Sign-ins under way, by what names them in the address the browser comes back to. */
  const signIns = new Map<string, { agent: string; name: string; package?: string; project?: string; say: { done: string; failed: string } }>();

  const mayPair = (): Devices => {
    if (!devices) throw new Refused("unsupported", "no other device can be let in here");
    return devices;
  };

  const mayRelay = (): Relay => {
    if (!relay) throw new Refused("unsupported", "no relay can be used here");
    return relay;
  };

  const mayPush = (): Push => {
    if (!push) throw new Refused("unsupported", "nobody can be woken from here");
    return push;
  };

  const owner = () => o.host.owner().id;

  /** What an action needs to know of how things stand. */
  const standing = (): Omit<Before, "snapshot"> => {
    const rows = new Map(o.host.agents().map((a) => [a.row.id, { ...a.row }]));
    return { settings: o.host.settings(), owner: o.host.owner(), atLogin: machine.view().service?.on ?? null, packages: o.host.packages.list(), projects: o.host.projects.all(), row: (id) => rows.get(id) };
  };

  /** The last snapshot, with what the owner may just have changed read anew. */
  const beforeIt = (): Before["snapshot"] => {
    const open = o.host.agents().flatMap((a) => (a.hosted ? [{ id: a.row.id, h: a.hosted, live: a.live }] : []));
    return { tasks: current?.tasks ?? [], grants: current?.grants ?? [], contacts: open.flatMap((a) => a.h.channels.view(a.live).contacts), plugins: open.flatMap((a) => a.h.servers.view(a.id, a.live)), uses: open.flatMap((a) => a.h.packages.uses(a.id)) };
  };

  const undo = async (id: number) => {
    const u = o.host.actions.undo(id);
    if (!u) throw new Refused("changed", `action ${id} cannot be undone`);
    if (u.kind === "lines") await onNotes(u.project, (space) => putBack(space, u.back, now()));
    else if (u.kind === "todo") await o.host.projects.todos(u.project, (t) => t.putBack(u.back));
    else if (u.kind === "status") await onNotes(u.project, (space) => putStatusBack(space, u, now()));
    else if (u.kind === "confirmed") await o.host.projects.confirmBack(u.project, u);
    else if (u.kind === "contact")
      await data(u.agent, async (h) => {
        await mayPutNote(h.memory.space(), u.note);
        await h.channels.saveContact(u.contact);
        await putNotes(h.memory.space(), u.note, now());
      });
    else if (u.kind === "rule_back") await data(u.agent, (h) => h.rules.putBack(u.rule));
    else if (u.kind === "attention_back") await data(u.agent, (h) => h.attention.putBack(u.setup));
    else if (u.kind === "contact_remove") {
      const was: Before = { ...standing(), snapshot: beforeIt() };
      const { taken } = (await run(u, true)) ?? {};
      // What was kept of them since is lost with it, and can be had back by itself.
      if (taken) for (const a of actsOf(u, was, standing(), { taken })) note({ ...a, at: now() });
    }
    // Its own undo is the last word on that agent's settings: whatever version they are at.
    else if (u.kind === "agent_update") await run({ ...u, version: o.host.agents().find((a) => a.row.id === u.agent)?.row.version ?? u.version });
    else await run(u, true);
    o.host.actions.undone(id, now());
  };

  const create = async ({ spec, from, self }: Extract<Command, { kind: "agent_create" }>) => {
    if (!from) {
      const lines = cleanSelf(self);
      return { agent: await o.host.create(spec, lines.length ? (h) => beginSelf(h, lines, now()) : undefined) };
    }
    const t = from.template === undefined ? null : o.host.templates.get(String(from.template));
    const other = o.host.agents().find((a) => a.row.id === from.agent);
    const was = t?.name ?? other?.row.name;
    if (was === undefined) throw new Refused("not_found", "nothing to start from");
    const start = t ?? (await data(from.agent!, startOf));
    return { agent: await o.host.create(spec, (h) => begin(h, start, from, now())), was };
  };

  const finish = (h: HostedAgent, of: ServerAt & { package?: string }, given: string) => (of.package ? h.packages.finish(of.package, of, given) : h.servers.finish(of.name, given));

  /** What the owner did to an item: an agent is told of one that is now its to do, and was not before. */
  const handed = (project: string, todo: TodoBack) => {
    const { was, now } = todo;
    if (now?.agent !== undefined && !now.doneAt && now.agent !== was?.agent) o.host.handed(project, now.agent, now.id);
    return { todo };
  };

  /** `undoing`: it is no action of its own. `device`: whose command it is, when not this machine's app's. */
  const run = async (c: Command, undoing = false, device: number | null = null): Promise<{ agent?: string; project?: string; package?: string; open?: string; path?: string; back?: LineBack[]; taken?: NoteBack; status?: StatusBack; stands?: string; mounted?: boolean; given?: string[]; todo?: TodoBack; was?: string; rule?: { title: string; changed?: boolean; back?: Rule }; attention?: { was: AttentionSetup; did: AttentionDid }; update?: { from: string; to: string } } | void> => {
    switch (c.kind) {
      case "answer":
        return live(c.agent, async (h) => {
          const state = await askAt(h.inbox, c.stream, c.seq);
          if (!state) throw new Refused("not_found", "no such ask");
          if (state.decision.state !== "open") throw new Refused("settled", "already settled");
          await answerAsk(h.inbox, c.stream, { ask: state.ask, seq: c.seq, by: owner(), choice: c.choice });
        });
      case "text": {
        const files = Array.isArray(c.files) ? c.files.filter((f): f is string => typeof f === "string") : [];
        if (!String(c.text ?? "").trim() && !files.length) throw new Error("empty");
        return live(c.agent, (h) => h.text(String(c.text ?? ""), c.stream, files));
      }
      case "stop_task":
        return live(c.agent, async (h) => {
          if (!(await h.crew.crew().stop(c.task, undefined, { by: owner() }))) throw new Error("not running");
        });
      case "turn_stop":
        return live(c.agent, async (h) => {
          const r = h.kit.runs().find((x) => x.run.current() && x.run.focus().includes(c.stream));
          if (!r) throw new Refused("not_found", "no turn here");
          await r.run.stop();
        });
      case "note_task":
        if (!c.text.trim()) throw new Error("empty");
        return live(c.agent, async (h) => void (await h.crew.crew().send(c.task, c.text, { by: owner() })));
      case "revoke_grant":
        return data(c.agent, async (h) => {
          if (!(await h.approvals.revoke(c.principal, c.what, { by: owner() }))) throw new Refused("not_found", "no such grant");
        });
      case "memory_edit":
        return onNotes(c.project, async (space) => ({ back: await editMemory(space, c.edits, now()) }));
      case "project_status":
        // Of one of the owner's making: the others do not stand anywhere.
        if (!o.host.projects.all().some((p) => p.id === c.project)) throw new Refused("not_found", `no project ${c.project}`);
        return onNotes(c.project, async (space) => ({ status: await writeStatus(space, String(c.text ?? ""), Number(c.version), now()) }));
      case "project_status_confirm":
        return { stands: await o.host.projects.confirm(String(c.project), Number(c.at)) };
      case "project_save":
        return { project: o.host.projects.save(c) };
      case "project_archive":
        return o.host.projects.archive(c.project);
      case "project_restore":
        return o.host.projects.restore(c.project);
      case "plugin_mount": {
        const m = mountable(c);
        if (!m) throw new Refused("unsupported", `${c.plugin} cannot be hung on a project, or taken off`);
        return withIt(m, async () => ({ mounted: await o.host.projects.mount(String(c.project), m, c.on === true) }));
      }
      case "mount_set": {
        const m = onProject(c);
        if (!m) throw new Refused("unsupported", `${c.plugin} does not hang on projects`);
        return withIt(m, async () => ({ mounted: await o.host.projects.setPrivate(String(c.project), m, c.private === true) }));
      }
      case "mount_values": {
        const m = mountable(c);
        if (!m || !isGiven(m)) throw new Refused("unsupported", `${c.plugin} takes no values`);
        return withIt(m, async (h) => {
          const values = Array.isArray(c.values) ? c.values : [];
          if (m.plugin === "server") h?.servers.checkOwn(m.name, values);
          const names = await o.host.projects.setOwn(String(c.project), m, values);
          if (!names) return;
          if (m.plugin === "server") h?.servers.ownChanged(m.name, String(c.project));
          return { given: names };
        });
      }
      case "todo_add":
        return handed(String(c.project), await o.host.projects.todos(String(c.project), (t) => t.add(c)));
      case "todo_change":
        return handed(String(c.project), await o.host.projects.todos(String(c.project), (t) => t.change(String(c.todo), { ...c, version: Number(c.version) })));
      case "todo_remove":
        return { todo: await o.host.projects.todos(String(c.project), (t) => t.remove(String(c.todo), Number(c.version))) };
      case "rule_set":
        return data(c.agent, async (h) => ({ rule: await h.rules.set(c.rule, c.on) }));
      case "attention_set":
        return data(c.agent, async (h) => {
          const changed = await h.attention.set(c);
          return changed ? { attention: changed } : {};
        });
      case "judge_set":
        return o.host.judges.set(c.judge);
      case "rule_remove":
        return data(c.agent, async (h) => {
          const back = await h.rules.remove(c.rule);
          return { rule: { title: back.title, back } };
        });
      case "telegram_connect":
        return data(c.agent, async (h) => {
          const account = await h.channels.checkTelegram(String(c.token ?? ""));
          // Two agents on one bot would take each other's messages.
          const other = o.host.agents().find((a) => a.row.id !== c.agent && a.hosted?.channels.bot("telegram") === account.bot.id);
          if (other) throw new Refused("taken", `${other.row.name} has that bot`, "token");
          await h.channels.useTelegram(account);
        });
      case "lark_connect":
        return data(c.agent, async (h) => {
          const kept = await h.channels.checkLark({ appId: String(c.appId ?? ""), appSecret: String(c.appSecret ?? ""), region: c.region === "lark" ? "lark" : "feishu" });
          // Two agents on one app would take each other's messages: the platform gives each to one connection.
          const other = o.host.agents().find((a) => a.row.id !== c.agent && a.hosted?.channels.bot("lark") === kept.app.appId);
          if (other) throw new Refused("taken", `${other.row.name} has that app`, "app");
          await h.channels.useLark(kept);
        });
      case "wechat_login":
        return data(c.agent, (h) => h.channels.loginWechat());
      case "wechat_code":
        return data(c.agent, async (h) => h.channels.enterCode(String(c.code ?? "")));
      case "wechat_cancel":
        return data(c.agent, async (h) => h.channels.cancelLogin());
      case "bridge_retry":
        return live(c.agent, async (h) => h.channels.retry(c.bridge));
      case "bridge_disconnect":
        return data(c.agent, (h) => h.channels.disconnect(c.bridge));
      case "contact_save":
        return data(c.agent, (h) => h.channels.saveContact(c.contact));
      case "contact_remove":
        return data(c.agent, async (h) => {
          const name = String(c.name);
          const was = h.channels.view(false).contacts.find((x) => x.name === name);
          // Both or neither: what was kept of them goes only once they are gone, and they are back when it cannot.
          await h.channels.removeContact(name);
          try {
            const taken = await takeNote(h.memory.space(), contactNote(name), now());
            return taken && { taken };
          } catch (e) {
            if (was) await h.channels.saveContact({ name, description: was.description, kind: was.kind, identities: was.identities });
            throw e;
          }
        });
      case "stranger_forget":
        return data(c.agent, (h) => h.channels.forgetStranger(c.bridge, c.id));
      case "group_mode":
        return data(c.agent, (h) => h.channels.setGroup(c.stream, c.mode));
      case "peer_continue":
        return live(c.agent, (h) => h.channels.letGoOn(c.name));
      case "plugin_add":
        return data(c.agent, (h) => h.servers.add(c.plugin));
      case "plugin_update":
        return data(c.agent, (h) => h.servers.update(c.plugin));
      case "plugin_set":
        return data(c.agent, (h) => h.servers.set(c.name, c));
      case "plugin_remove":
        return data(c.agent, (h) => h.servers.remove(c.name));
      case "plugin_retry":
        return live(c.agent, (h) => (c.package ? h.packages.retry(c.package, c) : h.servers.retry(c.name)));
      case "plugin_login":
        return live(c.agent, async (h) => {
          const back = o.callback?.() ?? "http://127.0.0.1/callback";
          const begun = await (c.package ? h.packages.login(c.package, c, back) : h.servers.login(c.name, back));
          for (const [state, s] of signIns) if (s.agent === c.agent && s.name === c.name && s.package === c.package && s.project === c.project) signIns.delete(state);
          signIns.set(begun.state, { agent: c.agent, name: c.name, ...(c.package ? { package: c.package } : {}), ...(c.project ? { project: c.project } : {}), say: { done: String(c.say?.done ?? ""), failed: String(c.say?.failed ?? "") } });
          return { open: begun.url };
        });
      case "plugin_login_finish":
        return live(c.agent, (h) => finish(h, c, String(c.given ?? "").trim()));
      case "plugin_logout":
        return data(c.agent, (h) => (c.package ? h.packages.logout(c.package, c) : h.servers.logout(c.name)));
      case "package_install": {
        const { name, was } = "source" in c ? await installFrom(String(c.source ?? ""), String(c.name ?? "")) : await o.host.packages.install(String(c.path ?? ""));
        return { package: name, ...(was === undefined ? {} : { was }) };
      }
      case "package_code_trust":
        return o.host.packages.trustCode(String(c.package ?? ""), { hash: String(c.hash ?? ""), by: owner() });
      case "package_code_untrust":
        return o.host.packages.trustCode(String(c.package ?? ""), null);
      case "package_remove":
        return o.host.packages.remove(String(c.package ?? ""));
      case "package_set":
        return data(c.agent, async (h) => {
          await h.packages.set(String(c.package ?? ""), c);
          // It starts again now, and shows what it last did: not this as it was.
          const was = shown.get(c.agent);
          if (was) shown.set(c.agent, { ...was, uses: h.packages.uses(c.agent) });
        });
      case "package_trust":
        return live(c.agent, (h) => h.packages.trust(c.package, c, { hash: String(c.hash ?? ""), by: owner() }));
      case "package_untrust":
        return live(c.agent, (h) => h.packages.untrust(c.package, c));
      case "owner_update":
        return o.host.setOwnerName(String(c.name ?? ""), c.at);
      case "settings_update":
        return o.host.setSettings(c.settings, c.at);
      case "service_set":
        return machine.atLogin(c.on === true);
      case "restart_prepare": {
        const by = Number(c.by);
        if (!Number.isFinite(by)) throw new Refused("invalid", "by: no time", "at");
        const fresh = !o.host.restarting();
        o.host.prepare(by);
        // Whoever asks looks next at what there is to wait for.
        if (fresh) await afresh();
        return;
      }
      case "update_look":
        if (!updates) throw new Refused("unsupported", "this daemon takes no updates");
        return updates.look();
      case "update_install":
        if (!updates) throw new Refused("unsupported", "this daemon takes no updates");
        return { update: updates.install() };
      case "update_app":
        if (device !== null) throw new Refused("invalid", "only the app on this computer says this");
        return updates?.appSaid(c.said, c.detail === undefined ? undefined : String(c.detail).slice(0, 300));
      case "agent_create":
        return create(c);
      case "template_save": {
        const name = cleanName(c.name);
        const row = o.host.agents().find((a) => a.row.id === c.agent)?.row;
        const start = await data(c.agent, startOf);
        if (!row || o.host.templates.add({ name, at: now(), spec: specOf(row), ...start }) === null) throw new Refused("taken", `there is a template ${name}`, "name");
        return;
      }
      case "template_remove": {
        const t = o.host.templates.remove(String(c.template ?? ""));
        if (!t) throw new Refused("not_found", "no such template");
        return { was: t.name };
      }
      case "agent_update":
        return o.host.update(c.agent, c.version, c.spec);
      case "agent_pause":
        return o.host.pause(c.agent);
      case "agent_resume":
        return o.host.resume(c.agent);
      case "agent_remove":
        return { path: await o.host.remove(c.agent, labelOf(c.to)) };
      case "agent_restore":
        return o.host.restore(c.agent);
      case "runtime_check":
        return o.runtimes.check(c.runtime, { updates: true });
      case "diagnostics_save": {
        const { home } = machine.view();
        if (!home) throw new Refused("unsupported", "this daemon has no directory");
        return { path: saveReport(diagnose(await snapshot(), home), home, now()) };
      }
      case "action_undo":
        return undo(c.id);
      case "pair_begin":
        return mayPair().begin();
      case "pair_cancel":
        return mayPair().cancel();
      case "device_remove":
        note({ at: now(), did: { kind: "device_remove", device: mayPair().remove(c.id).name } });
        // Where it had the owner woken went with it.
        push?.changed();
        return;
      case "relay_set": {
        await mayRelay().set(String(c.url ?? ""), String(c.key ?? ""), String(c.hub ?? ""));
        note({ at: now(), did: { kind: c.kind, relay: new URL(relay!.view()!.url).host } });
        return;
      }
      case "relay_off": {
        const at = mayRelay().view()?.url;
        mayRelay().off();
        note({ at: now(), did: { kind: c.kind, relay: new URL(at!).host } });
        return;
      }
      case "push_target_add":
        // Shut out while it asked: it would stay without its device.
        if (device !== null && !devices?.list().some((d) => d.id === device)) throw new Refused("not_found", `no device ${device}`);
        note({ at: now(), did: { kind: c.kind, server: hostOf(mayPush().add({ address: String(c.address ?? ""), text: String(c.text ?? ""), device })) } });
        return;
      case "push_target_remove":
        note({ at: now(), did: { kind: c.kind, server: hostOf(mayPush().remove(Number(c.id))) } });
        return;
      case "backup_make":
        // It says itself how it goes.
        void backups.make().catch(() => undefined);
        return;
      case "agent_export":
        return { path: await o.host.export(c.agent) };
      case "backup_restore": {
        const undoBy = (was?: string) => (was ? { undo: { kind: "backup_restore" as const, path: was } } : {});
        const whole = await backups.restore(String(c.path ?? ""), {
          ...(c.agents ? { agents: c.agents } : {}),
          paused: c.paused === true,
          rest: c.settings === true,
          agent({ id, madeAt, was }) {
            if (!undoing) note({ at: now(), agent: id, topic: `run:${id}`, did: { kind: "backup_restore", madeAt }, ...undoBy(was) });
          },
          project({ id, name, madeAt, was, confirmed }) {
            if (!undoing) note({ at: now(), topic: `project:${id}`, did: { kind: "backup_restore", madeAt, ...(id === OWNER ? { owner: true as const } : { project: name }) }, ...(confirmed ? { undo: { kind: "confirmed" as const, project: id, ...confirmed } } : undoBy(was)) });
          },
        });
        if (!whole) return;
        // One of that name that is here stays as it is.
        for (const t of whole.templates) o.host.templates.add(t);
        const was = o.host.settings();
        const back = Object.fromEntries([...new Set([...Object.keys(was), ...Object.keys(whole.settings)])].map((k) => [k, whole.settings[k as keyof typeof was] ?? null]));
        // As the owner would, so each can be undone.
        for (const x of [{ kind: "settings_update", settings: back }, ...(whole.owner ? [{ kind: "owner_update", name: whole.owner }] : [])] as Command[]) {
          const r = await command(x);
          if (!r.ok) throw new Error(r.error);
        }
        return;
      }
      case "backup_delete":
        return backups.remove(String(c.path ?? ""));
      case "quota_check":
        return o.runtimes.readQuota(o.host.runtimesInUse());
      case "runtime_install":
        return o.runtimes.install(c.runtime, c.line);
      case "runtime_login":
        return o.runtimes.login(c.runtime);
      case "runtime_logout":
        return o.runtimes.logout(c.runtime);
      case "runtime_upgrade":
        return o.runtimes.upgrade(c.runtime);
      case "runtime_reply":
        return o.runtimes.reply(c.runtime, c.ask, String(c.text ?? ""));
      case "runtime_cancel":
        return o.runtimes.cancel(c.runtime);
      default:
        throw new Error(`unknown command ${(c as { kind: string }).kind}`);
    }
  };

  const command = async (c: Command, device: number | null = null): Promise<CommandResult> => {
    try {
      const was: Before = { ...standing(), snapshot: beforeIt() };
      const { back, taken, status, stands, mounted, given, todo, was: from, rule, attention, update, ...made } = (await run(c, false, device)) ?? {};
      for (const a of actsOf(c, was, standing(), { ...made, ...(back ? { back } : {}), ...(taken ? { taken } : {}), ...(status ? { status } : {}), ...(stands ? { stands } : {}), ...(mounted ? { mounted } : {}), ...(given ? { given } : {}), ...(todo ? { todo } : {}), ...(from ? { from } : {}), ...(rule ? { rule } : {}), ...(attention ? { attention } : {}), ...(update ? { update } : {}) })) note({ ...a, at: now() });
      // What agents there are is shown by the time the command is answered.
      if (c.kind.startsWith("agent_") || c.kind === "owner_update" || c.kind === "settings_update" || c.kind === "service_set" || c.kind.startsWith("pair_") || c.kind.startsWith("relay_") || c.kind.startsWith("push_") || c.kind.startsWith("template_") || c.kind.startsWith("package_") || c.kind.startsWith("project_") || c.kind.startsWith("todo_") || c.kind.startsWith("rule_") || c.kind === "attention_set" || c.kind === "judge_set" || c.kind === "plugin_mount" || c.kind === "mount_set" || c.kind === "mount_values" || c.kind === "device_remove" || c.kind === "action_undo" || c.kind === "backup_restore") await afresh();
      else soon();
      return { ok: true, ...made };
    } catch (e) {
      return { ok: false, error: scrubText(e), ...(e instanceof Refused ? { code: e.code, ...(e.field ? { field: e.field } : {}) } : {}) };
    }
  };

  const snapshot = async () => {
    if (!current) await refresh();
    return current as Snapshot;
  };
  return {
    snapshot,
    diagnostics: async () => diagnose(await snapshot(), machine.view().home),
    on(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    command,
    async signedIn(url) {
      const state = new URL(url).searchParams.get("state") ?? "";
      const of = signIns.get(state);
      if (!of) return null;
      signIns.delete(state);
      const ok = await live(of.agent, (h) => finish(h, of, url)).then(
        () => true,
        () => false,
      );
      if (ok) note({ at: now(), agent: of.agent, did: { kind: "plugin_login", plugin: of.package ?? of.name } });
      soon();
      return { ok, say: ok ? of.say.done : of.say.failed };
    },
    history: async (agent, stream, limit, before) => data(agent, (h) => history(h, stream, limit, before)),
    search: async (agent, stream, q, limit) => data(agent, (h) => search(h, stream, q, limit)),
    attachment: async (agent, stream, seq, index, from) => data(agent, (h) => attachment(h, stream, seq, index, from)),
    async memory(project) {
      const agent = agentOfHome(project);
      return agent === null ? o.host.projects.view(project) : data(agent, (h) => memoryView(project, h.memory.space()));
    },
    async pair(code, name, key) {
      try {
        const made = mayPair().pair(code, name, key);
        note({ at: now(), did: { kind: "device_add", device: made.name } });
        // It is among the devices by the time it comes back with its token.
        await afresh();
        return { ok: true, token: made.token };
      } catch (e) {
        return { ok: false, code: e instanceof Refused && e.code === "invalid" ? "invalid" : "expired" };
      }
    },
    who: (token) => devices?.who(token) ?? null,
    known: (key) => devices?.known(key) ?? null,
    pairing: () => devices?.pairing() !== undefined,
    extensions: (signal) => catalog(o.host.settings().sources ?? [], signal),
    async extension(source, id, signal, host) {
      try {
        if (!o.host.settings().sources?.includes(source)) throw new Unread("not_found", "no such source");
        return await packageFrom(source, id, signal, host);
      } catch (e) {
        return { reason: e instanceof Unread ? e.reason : "unreachable", error: scrubText(e) };
      }
    },
    backups: () => backups.list(),
    backup: (path) => backups.look(path),
    piece: (path, from) => backups.piece(path, from),
    take: (p) => backups.take(p),
    takeFile: (agent, p) => live(agent, async (h) => h.channels.takeFile(p)),
    actions: async () => scrubActions(o.host.actions.list()),
    trust: (agent, plugin, server) => live(agent, (h) => h.packages.subject(plugin, server)),
    async options(agent, plugin, setting, signal, over) {
      try {
        return await live(agent, (h) => h.packages.options(plugin, setting, signal, over));
      } catch (e) {
        return { problem: e instanceof Refused && e.code === "not_running" ? "not_running" : "not_found", detail: scrubText(e) };
      }
    },
    async fetch({ agent, plugin, part }, ask, signal) {
      try {
        // Read to its end while the agent stays open: its sign-in may be renewed on the way.
        return await live(agent, (h) => pluginFetch(h.kit.serverFetch(plugin === PLUGIN ? h.servers.ref(part) : { plugin, id: part }), ask, signal));
      } catch (e) {
        return refusedFetch(e instanceof Refused && e.code === "not_running" ? "not_running" : "not_found", scrubText(e));
      }
    },
    async close() {
      closed = true;
      clearInterval(tick);
      if (timer) clearTimeout(timer);
      for (const off of offs) off();
      relay?.close();
      updates?.close();
      o.runtimes.close();
      await o.host.close();
    },
  };
}
