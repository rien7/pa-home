// What was handed to Lody and is not done yet, watched until it is, and then
// told to the agent where it was handed over. Nothing waits on it: a job is
// kept in the plugin's store, so a restart goes on with it.
//
// How an end is known, as Lody's own observation says (`specs/cli-session-observe.md`):
// - `turn.finished` of the job's turn;
// - or a snapshot read from the session's history (`source: persisted`) whose
//   latest turn is the job's and is over: a turn that ended before its room
//   was opened gives that, and no `turn.finished`;
// - nothing is judged while a session's reading is `unavailable`.
// One process follows the whole workspace while there is a job. Each time it
// (re)starts, every job is looked at by itself first: a workspace's first
// snapshots are of its catalog, which proves no outcome. Of a job whose turn
// is no longer the latest, its history says: a reply that ended, or none while
// a later turn ran (it failed or was cancelled: which, the CLI does not say).
// A session waiting for a permission in Lody is told once: nobody here can
// answer it.

import type { PluginStore, Where } from "../../../protocol/src/plugin.ts";
import type { Lody } from "./cli.ts";

export type Outcome = "completed" | "failed" | "canceled" | "ended" | "gone";
export interface Job {
  where: Where;
  session: string;
  /** The user turn it is about. */
  turn: string;
  at: number;
  title?: string;
  /** Told that it waits for a permission. */
  waiting?: true;
  /** Another input took its turn over (a steer). */
  steeredBy?: string;
}
type Turn = { userTurnId?: string; state?: string; durationMs?: number };
type Session = { sessionId?: string; title?: string; state?: string; freshness?: string; source?: string; latestTurn?: Turn; activeTurns?: Turn[] };
type Entry = { id?: string; role?: string; text?: string; completedAt?: string };

const TERMINAL = new Set(["completed", "failed", "canceled"]);
const MAX_REPLY = 6000;
/** Between tries of following, after it ended by itself. */
const BACKOFF = [1000, 5000, 15000, 60000];

export interface WatchOptions {
  lody: Lody;
  workspace: string;
  store: PluginStore;
  tell(where: Where, text: string): Promise<void>;
  log(line: string): void;
  signal: AbortSignal;
  backoff?: number[];
}

export const linkOf = (workspace: string, session: string) => `lody://session/${session}?workspace=${workspace}`;

const seconds = (ms: number | undefined) => (typeof ms === "number" && ms > 0 ? ` after ${ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 60_000)} min`}` : "");

export interface Watcher {
  /** Watch it from now; it is kept. */
  add(job: Job): Promise<void>;
  /** Those not done yet. */
  jobs(): Job[];
  /** Another input (`by`) took over the turn of this job. */
  steered(session: string, turn: string, by: string): Promise<void>;
  /** Done with what was kept, and following if there is something to follow. */
  ready: Promise<void>;
}

export function watcher(o: WatchOptions): Watcher {
  const backoff = o.backoff ?? BACKOFF;
  const W = ["--workspace", o.workspace];
  let jobs: Job[] = [];
  let loop: Promise<void> | null = null;
  let follow: AbortController | null = null;
  const ending = new Set<string>();
  const keyOf = (j: Pick<Job, "session" | "turn">) => `${j.session}/${j.turn}`;
  // Each workspace its own: those of another one wait until it is chosen again.
  const KEY = `jobs/${o.workspace}`;
  const keep = () => o.store.put(KEY, jobs);
  const sleep = (ms: number) => new Promise<void>((r) => {
    const t = setTimeout(r, ms);
    o.signal.addEventListener("abort", () => (clearTimeout(t), r()), { once: true });
  });

  const reply = async (j: Job): Promise<string | null> => {
    try {
      const h = await o.lody.json(["session", "history", j.session, ...W, "--limit", "30", "--json"], { signal: o.signal });
      const e = ((h.entries ?? []) as Entry[]).find((x) => x.id === `assistant:${j.turn}`);
      return typeof e?.text === "string" ? e.text : null;
    } catch (e) {
      o.log(`the reply of ${j.session} was not read: ${(e as Error).message}`);
      return null;
    }
  };

  const textOf = (j: Job, outcome: Outcome, ms: number | undefined, said: string | null) => {
    const name = j.title ? `Lody session "${j.title}"` : `Lody session ${j.session}`;
    const head = {
      completed: `${name} is done${seconds(ms)}.`,
      failed: `${name} failed${seconds(ms)}. Lody does not say why here; the owner can see it in the session.`,
      canceled: `${name} was cancelled${seconds(ms)}.`,
      ended: `${name} ended before its reply was whole: it failed or was cancelled.`,
      gone: `${name} was deleted in Lody before it was done.`,
    }[outcome];
    const lines = [head, `Session ${j.session}: ${linkOf(o.workspace, j.session)}`];
    if (j.steeredBy) lines.push(`Another message (${j.steeredBy}) took over its turn, so this reply is where it stopped; that one's result is told by itself.`);
    if (said) {
      const cut = said.length > MAX_REPLY ? `${said.slice(0, MAX_REPLY)}\n… (cut here: lody-read has all of it)` : said;
      lines.push("It replied:", cut);
    }
    return lines.join("\n");
  };

  const finish = async (j: Job, outcome: Outcome, ms?: number) => {
    const key = keyOf(j);
    if (ending.has(key) || !jobs.some((x) => keyOf(x) === key)) return;
    ending.add(key);
    try {
      const said = outcome === "gone" ? null : await reply(j);
      jobs = jobs.filter((x) => keyOf(x) !== key);
      await keep();
      await o.tell(j.where, textOf(j, outcome, ms, said)).catch((e) => o.log(`${j.session} was not told: ${(e as Error).message}`));
    } finally {
      ending.delete(key);
    }
    if (!jobs.length) follow?.abort();
  };

  const waiting = async (j: Job) => {
    if (j.waiting) return;
    j.waiting = true;
    await keep();
    const name = j.title ? `Lody session "${j.title}"` : `Lody session ${j.session}`;
    await o.tell(j.where, `${name} waits for someone to allow what it asked to do, in Lody. Nobody can answer that from here: tell the owner. It goes on once it is answered: ${linkOf(o.workspace, j.session)}`).catch((e) => o.log(`${j.session} was not told: ${(e as Error).message}`));
  };

  /** What a reading of a session says of its jobs. */
  const seen = async (s: Session) => {
    if (s.source !== "persisted" || s.freshness !== "synced") return;
    for (const j of jobs.filter((x) => x.session === s.sessionId)) {
      const lt = s.latestTurn;
      if (lt?.userTurnId === j.turn && lt.state && TERMINAL.has(lt.state)) await finish(j, lt.state as Outcome, lt.durationMs);
      else if (s.state === "waiting" && (s.activeTurns ?? []).some((t) => t.userTurnId === j.turn)) await waiting(j);
      else if (lt?.userTurnId && lt.userTurnId !== j.turn && !(s.activeTurns ?? []).some((t) => t.userTurnId === j.turn)) await byHistory(j);
    }
  };

  /** A job whose turn is not the latest: what its history has. */
  const byHistory = async (j: Job) => {
    let entries: Entry[];
    try {
      entries = ((await o.lody.json(["session", "history", j.session, ...W, "--limit", "50", "--json"], { signal: o.signal })).entries ?? []) as Entry[];
    } catch (e) {
      return o.log(`${j.session} was not read: ${(e as Error).message}`);
    }
    const answer = entries.find((e) => e.id === `assistant:${j.turn}`);
    if (answer?.completedAt) return finish(j, "completed");
    const at = entries.findIndex((e) => e.id === j.turn && e.role === "user");
    if (at < 0) return;
    // Queued, or not ended: it ended without a whole reply only once a turn given after it has one.
    const replied = new Set(entries.filter((e) => e.role === "assistant").map((e) => e.id));
    if (entries.slice(at + 1).some((e) => e.role === "user" && replied.has(`assistant:${e.id}`))) return finish(j, "ended");
  };

  /** One job, by itself: as its session is now. */
  const look = async (j: Job) => {
    try {
      const v = await o.lody.json(["session", "observe", j.session, ...W, "--json"], { signal: o.signal });
      await seen((v.session ?? {}) as Session);
    } catch (e) {
      const m = (e as Error).message;
      if (/not found|deleted|no such session/i.test(m)) return finish(j, "gone");
      o.log(`${j.session} was not looked at: ${m}`);
    }
  };

  const onEvent = (v: Record<string, unknown>) => {
    const type = v.type;
    const session = typeof v.sessionId === "string" ? v.sessionId : undefined;
    let next: Promise<unknown> = Promise.resolve();
    if (type === "turn.finished" && session) {
      const j = jobs.find((x) => x.session === session && x.turn === v.userTurnId);
      const outcome = typeof v.outcome === "string" && TERMINAL.has(v.outcome) ? (v.outcome as Outcome) : null;
      if (j && outcome) next = finish(j, outcome, typeof v.durationMs === "number" ? v.durationMs : undefined);
    } else if ((type === "snapshot" || type === "session.changed") && v.session) next = seen(v.session as Session);
    else if (type === "session.removed" && session) next = Promise.all(jobs.filter((x) => x.session === session).map((j) => finish(j, "gone")));
    else if (type === "error") o.log(`following Lody: ${String(v.error)}`);
    void next.catch((e) => o.log(`following Lody: ${(e as Error).message}`));
  };

  const run = async () => {
    let tries = 0;
    while (!o.signal.aborted && jobs.length) {
      for (const j of [...jobs]) await look(j);
      if (!jobs.length || o.signal.aborted) break;
      follow = new AbortController();
      const began = Date.now();
      const r = await o.lody.lines(["session", "observe", ...W, "--all", "--follow", "--jsonl"], onEvent, AbortSignal.any([o.signal, follow.signal]));
      if (o.signal.aborted || !jobs.length) break;
      if (Date.now() - began > 60_000) tries = 0;
      o.log(`following Lody ended (${r.error ?? `exit ${r.code}`}); again soon`);
      await sleep(backoff[Math.min(tries++, backoff.length - 1)]!);
    }
    follow = null;
  };
  const ensure = () => {
    loop ??= run().finally(() => {
      loop = null;
      // One added while it was ending.
      if (jobs.length && !o.signal.aborted) ensure();
    });
  };

  const ready = (async () => {
    const kept = await o.store.get(KEY);
    jobs = Array.isArray(kept) ? (kept as Job[]).filter((j) => j && typeof j.session === "string" && typeof j.turn === "string") : [];
    if (jobs.length) ensure();
  })();

  return {
    ready,
    jobs: () => jobs.map((j) => ({ ...j })),
    async add(job) {
      await ready;
      if (jobs.some((x) => keyOf(x) === keyOf(job))) return;
      jobs = [...jobs, job];
      await keep();
      ensure();
    },
    async steered(session, turn, by) {
      await ready;
      const j = jobs.find((x) => x.session === session && x.turn === turn);
      if (!j || j.steeredBy) return;
      j.steeredBy = by;
      await keep();
    },
  };
}
