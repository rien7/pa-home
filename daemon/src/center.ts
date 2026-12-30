// What this daemon asks of a center (docs/center.md): so far, that its channel
// is its own. The center is behind the relay's address, told apart by path. Of
// its code the daemon has the types. Whether it is there or not, the agents go on.

import type { Channel, Failure, Operations } from "../../center/src/contract.ts";

/** A center's daemon token, where a relay's own key could be. */
export const isToken = (key: string) => key.startsWith("pac_");

/** `taken`: another principal has the channel. `key`: the center does not take the token. `unreachable`: no answer that says either. */
export type Claimed = { got: "ok" } | { got: "taken" | "key" | "unreachable"; why: string };

export interface CenterOptions {
  /** The relay's address, as it is kept (`wss://…`; `ws://` on this machine). */
  relay: string;
  token: string;
  /** How long an answer is waited for. */
  waitMs?: number;
}

/** `once`: the same for a claim that is sent again because no answer came. */
export async function claim({ relay, token, waitMs = 10_000 }: CenterOptions, channel: string, once: string): Promise<Claimed> {
  try {
    const res = await fetch(`${relay.replace(/^ws/, "http")}/v1/ops/relay.channel.claim`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "idempotency-key": once },
      body: JSON.stringify({ channel } satisfies Operations["relay.channel.claim"]["in"]),
      signal: AbortSignal.timeout(waitMs),
      // The token is for this address.
      redirect: "error",
    });
    const said = (await res.json().catch(() => null)) as (Partial<Channel> & Partial<Failure>) | null;
    if (res.ok && said?.channel === channel) return { got: "ok" };
    const code = said?.error?.code;
    const why = code ? `${code}: ${said.error!.message}` : `it answers ${res.status}, not as a center`;
    return { got: code === "conflict" ? "taken" : code === "unauthorized" || code === "forbidden" ? "key" : "unreachable", why };
  } catch (e) {
    return { got: "unreachable", why: e instanceof Error ? e.message : String(e) };
  }
}
