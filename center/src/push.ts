// The push reactor by itself: asks the center which wakes are due, sends each to
// its targets and says what became of it. A process of its own, as it calls
// outside; of the center it has the types and what comes over HTTP.
//   CENTER_URL     the center
//   CENTER_TOKEN   a principal's token there, with `push:send`
//   POLL_MS        how often it asks; 3000 unless given
//   HEALTH_PORT    on this machine alone, `GET /healthz` says whether it still asks; no port unless given

import type { Due, Failure, Operation, Operations, Target, Wake } from "./contract.ts";

export interface PushOptions {
  url: string;
  token: string;
  pollMs?: number;
  /** Milliseconds until the first try again, and the longest. */
  retry?: [number, number];
  /** How often a target is tried in all. */
  tries?: number;
  /** How long an answer is waited for. */
  waitMs?: number;
  /** How long after its time a look may end before `alive` says no. */
  lateMs?: number;
  log?: (line: string) => void;
}

const POLL_MS = 3000;
/** With eight tries: for some ten minutes. */
const RETRY: [number, number] = [5000, 5 * 60_000];
const TRIES = 8;

/** The center answered, and it was a no. */
class Refused extends Error {
  constructor(
    readonly code: Failure["error"]["code"] | undefined,
    message: string,
  ) {
    super(message);
  }
}

/** What is known of a wake until it is marked. Lost with the process: then every target of one not marked is tried again. */
interface Going {
  /** The targets, by number, that are through with it. */
  sent: Set<number>;
  failed: Set<number>;
  tries: number;
  /** Not before. */
  at: number;
}

/** What a target says: it took it, it never will, or not now; `wait`: milliseconds, when it says how long. */
type Said = "sent" | "failed" | { wait?: number };

/** `Retry-After`, in seconds or as a date. */
export function retryAfter(said: string | null, now = Date.now()): number | undefined {
  if (!said?.trim()) return undefined;
  const ms = /^\d+$/.test(said.trim()) ? Number(said) * 1000 : Date.parse(said) - now;
  return Number.isNaN(ms) ? undefined : Math.max(0, ms);
}

/** Every ntfy message is shown: that nothing waits any more is no reason to make a phone ring. */
const wakes = (t: Target, w: Wake) => t.via !== "ntfy" || w.count > 0;

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function startPush({ url, token, pollMs = POLL_MS, retry: [first, longest] = RETRY, tries = TRIES, waitMs = 10_000, lateMs = 60_000, log = () => {} }: PushOptions): { stop(): Promise<void>; alive(): boolean } {
  const base = url.replace(/\/+$/, "");
  const call = async <K extends Operation>(op: K, input: Operations[K]["in"]): Promise<Operations[K]["out"]> => {
    const res = await fetch(`${base}/v1/ops/${op}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(waitMs),
      redirect: "error",
    });
    if (res.ok) return (await res.json()) as Operations[K]["out"];
    const error = ((await res.json().catch(() => null)) as Partial<Failure> | null)?.error;
    throw new Refused(error?.code, `the center answers ${res.status}${error ? ` ${error.code}: ${error.message}` : ""}`);
  };

  /** The text with its number, and nothing else: neither the channel nor who sends it. */
  const send = async (t: Target, w: Wake): Promise<Said> => {
    // The topic lets one read along: not in a log.
    const at = `wake ${w.id}: ${new URL(t.address).host}`;
    try {
      const res = await fetch(t.address, { method: "POST", body: t.text.replaceAll("{count}", String(w.count)), signal: AbortSignal.timeout(waitMs), redirect: "manual" });
      await res.body?.cancel();
      if (!res.ok) log(`${at} answers ${res.status}`);
      if (res.ok) return "sent";
      if (res.status !== 429 && res.status < 500) return "failed";
      const wait = res.status === 429 ? retryAfter(res.headers.get("retry-after")) : undefined;
      return wait === undefined ? {} : { wait };
    } catch (e) {
      log(`${at} is not reached: ${why(e)}`);
      return {};
    }
  };

  const going = new Map<string, Going>();
  const settle = async ({ wake, targets }: Due) => {
    const g = going.get(wake.id) ?? { sent: new Set(), failed: new Set(), tries: 0, at: 0 };
    going.set(wake.id, g);
    if (Date.now() < g.at) return;
    const left = () => targets.filter((t) => wakes(t, wake) && !g.sent.has(t.device) && !g.failed.has(t.device));
    if (left().length) {
      const usual = first * 2 ** g.tries++;
      let wait = 0;
      await Promise.all(
        left().map(async (t) => {
          const said = await send(t, wake);
          if (typeof said === "string") g[said].add(t.device);
          else if (g.tries >= tries) g.failed.add(t.device);
          else wait = Math.max(wait, Math.min(longest, said.wait ?? usual));
        }),
      );
      g.at = Date.now() + wait;
      if (left().length) return;
    }
    try {
      await call("push.wake.mark", { id: wake.id, state: g.failed.size ? "failed" : "sent" });
    } catch (e) {
      // A newer one took its place meanwhile. Anything else: it is asked for again, and only marked then.
      if (!(e instanceof Refused) || (e.code !== "not_found" && e.code !== "conflict")) throw e;
    }
    going.delete(wake.id);
  };

  let trouble = "";
  const look = async () => {
    const due: Due[] = [];
    for (let after: number | null = 0; after !== null; ) {
      const page: Operations["push.wake.due"]["out"] = await call("push.wake.due", { after });
      due.push(...page.items);
      after = page.nextCursor;
    }
    // Replaced or marked: no longer to be tried.
    const ids = new Set(due.map((d) => d.wake.id));
    for (const id of going.keys()) if (!ids.has(id)) going.delete(id);
    // All of them before the next look, so that a channel's newer one never overtakes the one before.
    const failed = (await Promise.allSettled(due.map(settle))).find((r) => r.status === "rejected");
    if (failed) throw failed.reason;
  };

  let over = false;
  let looked = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let looking: Promise<void> = Promise.resolve();
  const again = () => {
    looking = look()
      .then(
        () => {
          if (trouble) log("the center answers again");
          trouble = "";
        },
        (e) => {
          // Said once, not with every look.
          if (why(e) !== trouble) log(why(e));
          trouble = why(e);
        },
      )
      .then(() => {
        looked = Date.now();
        if (!over) timer = setTimeout(again, pollMs);
      });
  };
  again();
  return {
    /** It goes on looking. Not that the center answers: that is the center's to say, and this one's log has it. */
    alive: () => Date.now() - looked < pollMs + lateMs,
    /** What is being sent is finished and marked first. */
    async stop() {
      over = true;
      clearTimeout(timer);
      await looking;
    },
  };
}

if (import.meta.main) {
  const { CENTER_URL = "", CENTER_TOKEN = "", POLL_MS: poll, HEALTH_PORT: port } = process.env;
  const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);
  const wrong = !/^https?:$/.test(URL.parse(CENTER_URL.trim())?.protocol ?? "") ? "CENTER_URL is missing or not an http(s) address" : !CENTER_TOKEN.trim() ? "CENTER_TOKEN is missing: a principal's token with push:send" : poll && !/^[1-9]\d{1,7}$/.test(poll) ? "POLL_MS: milliseconds are expected, 10 or more" : port && !/^[1-9]\d{0,4}$/.test(port) ? "HEALTH_PORT: a port is expected" : null;
  if (wrong) {
    console.error(wrong);
    process.exit(2);
  }
  const push = startPush({ url: CENTER_URL.trim(), token: CENTER_TOKEN.trim(), ...(poll ? { pollMs: Number(poll) } : {}), log });
  if (port) Bun.serve({ hostname: "127.0.0.1", port: Number(port), fetch: () => (push.alive() ? new Response("ok\n") : new Response("it no longer asks the center\n", { status: 503 })) });
  log(`pa-home push, by the center at ${new URL(CENTER_URL.trim()).host}`);
  const stop = () => void push.stop().then(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
