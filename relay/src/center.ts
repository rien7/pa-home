// Asks a center which daemon may open which channel (docs/center.md). Over HTTP
// only: of the center's code the relay has the types.

import { createHash } from "node:crypto";
import type { Failure, Grant, Operation, Operations } from "../../center/src/contract.ts";
import type { Allowed, RelayOptions } from "./relay.ts";

export interface CenterOptions {
  url: string;
  /** The relay's own, with the scope `relay:check`. */
  token: string;
  log?: (line: string) => void;
  now?: () => number;
  /** How long an answer is waited for. */
  waitMs?: number;
}

/** How long a yes holds. A no is asked again: the daemon may have claimed its channel since. */
const KEPT_MS = 60_000;
/** How often the center is told that a daemon is here; it writes it down less often. */
const SEEN_MS = 60_000;

class Refused extends Error {}

export function byCenter({ url, token, log = () => {}, now = Date.now, waitMs = 5000 }: CenterOptions): Required<Pick<RelayOptions, "authorize" | "seen">> {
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
    // With a `scope` it is the relay that may not ask. `validation`: no token of a center looks like that.
    if ((error?.code === "forbidden" && !error.details?.scope) || error?.code === "validation") throw new Refused(error.message);
    throw new Error(`the center answers ${res.status}${error ? ` ${error.code}: ${error.message}` : ""}`);
  };

  const kept = new Map<string, { allowed: Allowed; until: number }>();
  const seenAt = new Map<string, number>();
  const old = <T>(m: Map<string, T>, over: (v: T) => boolean) => {
    for (const [k, v] of m) if (over(v)) m.delete(k);
  };

  return {
    async authorize(shown, channel) {
      const which = createHash("sha256").update(`${channel} ${shown}`).digest("hex");
      old(kept, (k) => k.until <= now());
      const known = kept.get(which);
      if (known) return known.allowed;
      let grant: Grant;
      try {
        grant = await call("relay.channel.check", { channel, token: shown });
      } catch (e) {
        if (e instanceof Refused) return null;
        throw e;
      }
      const { daemons, apps, waiting, perMinute } = grant.limits ?? {};
      if (!grant.tenant || ![daemons, apps, waiting, perMinute].every((n) => Number.isFinite(n))) throw new Error("the center's answer is not one to relay.channel.check");
      const allowed: Allowed = { tenant: grant.tenant, limits: { daemons, apps, waiting, perMinute } };
      kept.set(which, { allowed, until: now() + KEPT_MS });
      return allowed;
    },
    seen(channel) {
      old(seenAt, (at) => now() - at >= SEEN_MS);
      if (seenAt.has(channel)) return;
      seenAt.set(channel, now());
      // Nobody waits for it, and the next time will do.
      call("relay.channel.seen", { channel }).catch((e) => log(`${channel.slice(0, 6)}: not told to the center that it was seen: ${e instanceof Error ? e.message : String(e)}`));
    },
  };
}
