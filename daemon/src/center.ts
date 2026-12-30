// What this daemon asks of a center (docs/center.md): that its channel is its
// own, where the owner is woken, and that they are. The center is behind the
// relay's address, told apart by path. Of its code the daemon has the types.
// Whether it is there or not, the agents go on.

import type { Channel, Failure, Operation, Operations, Target } from "../../center/src/contract.ts";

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

/** The same, of a daemon that has its channel there. */
export interface CenterAt extends CenterOptions {
  channel: string;
}

type Answer<T> = { ok: true; said: T } | { ok: false; code?: Failure["error"]["code"]; why: string };

/** `like`: a yes looks like this; anything else is no center's. `once`: the same for one that is sent again because no answer came. */
async function ask<K extends Operation>({ relay, token, waitMs = 10_000 }: CenterOptions, op: K, input: Operations[K]["in"], like: (said: Partial<Operations[K]["out"]>) => boolean, once?: string): Promise<Answer<Operations[K]["out"]>> {
  try {
    const res = await fetch(`${relay.replace(/^ws/, "http")}/v1/ops/${op}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(once ? { "idempotency-key": once } : {}) },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(waitMs),
      // The token is for this address.
      redirect: "error",
    });
    const said = (await res.json().catch(() => null)) as (Operations[K]["out"] & Partial<Failure>) | null;
    if (res.ok && said && like(said)) return { ok: true, said };
    const error = said?.error;
    return error?.code ? { ok: false, code: error.code, why: `${error.code}: ${error.message}` } : { ok: false, why: `it answers ${res.status}, not as a center` };
  } catch (e) {
    return { ok: false, why: e instanceof Error ? e.message : String(e) };
  }
}

export async function claim(at: CenterOptions, channel: string, once: string): Promise<Claimed> {
  const r = await ask(at, "relay.channel.claim", { channel }, (c: Partial<Channel>) => c.channel === channel, once);
  if (r.ok) return { got: "ok" };
  return { got: r.code === "conflict" ? "taken" : r.code === "unauthorized" || r.code === "forbidden" ? "key" : "unreachable", why: r.why };
}

/** A target as this daemon has it; `id` is its number at the center too (`Target.device`). */
export type OwnTarget = Pick<Target, "via" | "address" | "text"> & { id: number };

/** Why the center does not have it. `refused`: the token is not good for that, or for nothing any more. */
export interface Wrong {
  why: string;
  refused: boolean;
}
const wrongOf = ({ code, why }: { code?: Failure["error"]["code"]; why: string }): Wrong => ({ why, refused: code === "forbidden" || code === "unauthorized" });

/** Makes what the center has the same as what is here. `own` is asked after the center answered. Null: it is; else what went wrong first, and the rest was tried. */
export async function syncTargets(at: CenterAt, own: () => OwnTarget[]): Promise<Wrong | null> {
  const { channel } = at;
  const there = await ask(at, "push.target.list", { channel }, (l) => Array.isArray(l));
  if (!there.ok) return wrongOf(there);
  const here = own();
  let wrong: Wrong | null = null;
  for (const t of there.said) {
    if (here.some((o) => o.id === t.device)) continue;
    const r = await ask(at, "push.target.remove", { channel, device: t.device }, (x) => typeof x.removed === "number");
    if (!r.ok) wrong ??= wrongOf(r);
  }
  for (const { id, via, address, text } of here) {
    const t = there.said.find((x) => x.device === id);
    if (t && t.via === via && t.address === address && t.text === text) continue;
    const r = await ask(at, "push.target.set", { channel, device: id, via, address, text }, (x) => x.device === id);
    if (!r.ok) wrong ??= wrongOf(r);
  }
  return wrong;
}

/** So many things wait for the owner. Null: the center has it; else what went wrong. */
export async function wake(at: CenterAt, count: number, once: string): Promise<Wrong | null> {
  const r = await ask(at, "push.wake.send", { channel: at.channel, count }, (w) => typeof w.id === "string", once);
  return r.ok ? null : wrongOf(r);
}
