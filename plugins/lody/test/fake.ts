// A Lody in memory, as its CLI answers: sessions, their history, and those who
// follow the workspace. Synthetic: ids and words are made up here.

import type { PluginApi, PluginStore, Where } from "../../../protocol/src/plugin.ts";
import type { Lody } from "../daemon/cli.ts";
import { LodyError } from "../daemon/cli.ts";

export type Turn = { userTurnId: string; assistantTurnId?: string; state: string; durationMs?: number };
export type Entry = { id: string; role: "user" | "assistant"; text: string; timestamp: string; completedAt?: string };
export interface FakeSession {
  sessionId: string;
  title?: string;
  state: string;
  freshness: string;
  source: string;
  latestTurn?: Turn;
  activeTurns: Turn[];
  entries: Entry[];
}

export function fakeLody() {
  const sessions = new Map<string, FakeSession>();
  const calls: string[][] = [];
  const inputs: (string | undefined)[] = [];
  const followers = new Set<{ line: (v: Record<string, unknown>) => void; end: (r: { code: number | null; error?: string }) => void }>();
  let n = 0;
  let follows = 0;
  const failing = new Map<string, string>();
  let delivery: string | undefined;
  let chatted: ((sid: string, turn: string) => void) | undefined;
  const view = (s: FakeSession) => {
    const { entries: _, ...rest } = s;
    return structuredClone(rest);
  };
  const ask = (s: FakeSession, text: string) => {
    const id = `turn-${++n}`;
    s.entries.push({ id, role: "user", text, timestamp: new Date(1_800_000_000_000 + n * 1000).toISOString() });
    return id;
  };

  const lody: Lody = {
    async json(args, o = {}) {
      calls.push(args);
      inputs.push(o.input);
      const cmd = args.slice(0, 2).join(" ");
      if (failing.has(cmd)) throw new LodyError(failing.get(cmd)!, 1);
      const id = args[2] ?? "";
      const s = sessions.get(id);
      switch (cmd) {
        case "session create": {
          const sid = `session-${++n}`;
          const t = args.includes("--title") ? args[args.indexOf("--title") + 1] : undefined;
          const ns: FakeSession = { sessionId: sid, ...(t ? { title: t } : {}), state: "running", freshness: "synced", source: "persisted", activeTurns: [], entries: [] };
          sessions.set(sid, ns);
          const turn = ask(ns, o.input ?? "");
          ns.latestTurn = { userTurnId: turn, state: "running" };
          ns.activeTurns = [{ userTurnId: turn, state: "running" }];
          return { ok: true, sessionId: sid, userTurnId: turn };
        }
        case "session chat": {
          if (!s) throw new LodyError("Session not found", 1);
          const turn = ask(s, o.input ?? "");
          const d = delivery ?? "dispatched";
          delivery = undefined;
          chatted?.(id, turn);
          return { ok: true, sessionId: id, userTurnId: turn, delivery: d };
        }
        case "session observe":
          if (!s) throw new LodyError(`Session ${id} not found`, 1);
          return { ok: true, version: 1, session: view(s) };
        case "session history":
          if (!s) throw new LodyError(`Session ${id} not found`, 1);
          return { ok: true, sessionId: id, entries: structuredClone(s.entries.slice(-Number(args[args.indexOf("--limit") + 1] ?? 50))) };
        case "session cancel":
          return { ok: true, sessionId: id };
        case "workspace list":
          return {
            ok: true,
            defaultWorkspaceId: "ws-c",
            workspaces: [
              { id: "ws-a", name: "Alpha", slug: "alpha", isDefault: false },
              { id: "ws-b", name: "Beta", slug: "beta", isDefault: true },
              { id: "ws-c", name: "", slug: "gamma", isDefault: false },
            ],
          };
        case "agent-config list":
          return {
            ok: true,
            items: args[args.indexOf("--machine") + 1] === "m-1" ? [{ id: "ac-claude", name: "Claude Code", machineId: "m-1" }, { id: "ac-codex", name: "Codex", machineId: "m-1" }] : [],
            hasMore: false,
          };
        case "machine list":
          return {
            ok: true,
            workspaceId: args[args.indexOf("--workspace") + 1],
            items: [
              { id: "m-1", name: "desk", onlineStatus: "online", canUse: true },
              { id: "m-2", name: "laptop", onlineStatus: "offline", canUse: true },
              { id: "m-3", name: "theirs", onlineStatus: "online", canUse: false },
              { id: "m-4", name: "far", onlineStatus: "unknown", canUse: true },
            ],
            hasMore: false,
          };
      }
      throw new LodyError(`unknown command ${cmd}`, 1);
    },
    lines(args, line, signal) {
      calls.push(args);
      follows++;
      return new Promise((resolve) => {
        const f = {
          line,
          end: (r: { code: number | null; error?: string }) => {
            followers.delete(f);
            resolve(r);
          },
        };
        followers.add(f);
        signal.addEventListener("abort", () => f.end({ code: null }), { once: true });
      });
    },
  };

  return {
    lody,
    sessions,
    calls,
    inputs,
    get follows() {
      return follows;
    },
    get following() {
      return followers.size;
    },
    /** What the CLI answers next to `chat`. */
    deliver(d: string) {
      delivery = d;
    },
    /** Before `chat` answers: what Lody does meanwhile. */
    onChat(f: (sid: string, turn: string) => void) {
      chatted = f;
    },
    fail(cmd: string, error: string) {
      failing.set(cmd, error);
    },
    /** An event to each who follows. */
    push(v: Record<string, unknown>) {
      for (const f of followers) f.line({ version: 1, workspaceId: "ws-b", ...v });
    },
    /** Following ends by itself. */
    endFollowing(error = "connection lost") {
      for (const f of [...followers]) f.end({ code: 1, error });
    },
    /** The session's turn ends: its reply, and how the session is seen then. */
    end(sid: string, turn: string, state: "completed" | "failed" | "canceled", reply?: string) {
      const s = sessions.get(sid)!;
      if (reply !== undefined) s.entries.push({ id: `assistant:${turn}`, role: "assistant", text: reply, timestamp: new Date().toISOString(), ...(state === "completed" ? { completedAt: new Date().toISOString() } : {}) });
      s.latestTurn = { userTurnId: turn, assistantTurnId: `assistant:${turn}`, state, durationMs: 4200 };
      s.activeTurns = s.activeTurns.filter((t) => t.userTurnId !== turn);
      s.state = s.activeTurns.length ? "running" : "idle";
      return view(s);
    },
    /** Someone in Lody gives the session a message, not here: the turn it runs. */
    begin(sid: string, text = "from Lody") {
      const s = sessions.get(sid)!;
      const turn = ask(s, text);
      s.latestTurn = { userTurnId: turn, state: "running" };
      s.activeTurns = [...s.activeTurns, { userTurnId: turn, state: "running" }];
      s.state = "running";
      return turn;
    },
    /** A session made in Lody, not here. */
    add(s: Partial<FakeSession> & { sessionId: string }) {
      const full: FakeSession = { state: "idle", freshness: "synced", source: "persisted", activeTurns: [], entries: [], ...s };
      sessions.set(s.sessionId, full);
      return full;
    },
  };
}

export function memoryStore(): PluginStore & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async (k) => structuredClone(data.get(k)),
    put: async (k, v) => void (v === undefined ? data.delete(k) : data.set(k, structuredClone(v))),
    delete: async (k) => void data.delete(k),
    keys: async () => [...data.keys()],
  };
}

export function fakeApi(o: { values?: Record<string, string>; store?: PluginStore } = {}) {
  const stop = new AbortController();
  const told: { where: string; text: string }[] = [];
  const logged: string[] = [];
  const api: PluginApi = {
    api: "1.2",
    agent: "agent-1",
    values: o.values ?? { LODY_WORKSPACE: "ws-b" },
    dir: "/nowhere",
    store: o.store ?? memoryStore(),
    log: (l) => void logged.push(l),
    signal: stop.signal,
    owner: "owner" as Where,
    tell: async (where, text) => void told.push({ where, text }),
    emit: async () => {},
  };
  return { api, told, logged, stop: () => stop.abort() };
}

export const where = (s: string) => s as Where;

export async function until(f: () => boolean, ms = 2000) {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error("it did not come to be");
    await new Promise((r) => setTimeout(r, 5));
  }
}
