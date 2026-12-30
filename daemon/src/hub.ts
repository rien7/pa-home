// What this daemon asks of a hub (docs/hub.md): that its channel is its own,
// where the owner is woken, and that they are. The hub is behind the relay's
// address, told apart by path, or at one of its own. Of its code the daemon has
// the types. Whether it is there or not, the agents go on.

import type { Channel, Failure, Hello, Operation, Operations, Target } from "../../hub/src/contract.ts";
import { relayAddress } from "../../sealed/src/index.ts";

/** A hub's daemon token, where a relay's own key could be. */
export const isToken = (key: string) => key.startsWith("pac_");

/** The least contract with all this daemon asks for. Raised when it asks for something newer, not with every contract. */
const NEEDS = 1;

/** A hub's address as it is kept (`https://…`, no slash at the end), or null: it is none. In the clear only on this machine. */
export const hubAddress = (said: string) => relayAddress(said)?.replace(/^ws/, "http") ?? null;

/** `taken`: another principal has the channel. `key`: the hub does not take the token. `hub_old`, `hub_new`: it does not know this yet, or no longer. `unreachable`: no answer that says any of these. */
export type Claimed = { got: "ok" } | { got: "taken" | "key" | "hub_old" | "hub_new" | "unreachable"; why: string };

export interface HubOptions {
  /** `https://…`; `http://` on this machine. */
  url: string;
  token: string;
  /** How long an answer is waited for. */
  waitMs?: number;
  needs?: number;
}

/** The same, of a daemon that has its channel there. */
export interface HubAt extends HubOptions {
  channel: string;
}

type Answer<T> = { ok: true; said: T } | { ok: false; code?: Failure["error"]["code"]; why: string };

/** `like`: a yes looks like this; anything else is no hub's. `once`: the same for one that is sent again because no answer came. */
async function ask<K extends Operation>({ url, token, waitMs = 10_000 }: HubOptions, op: K, input: Operations[K]["in"], like: (said: Partial<Operations[K]["out"]>) => boolean, once?: string): Promise<Answer<Operations[K]["out"]>> {
  try {
    const res = await fetch(`${url}/v1/ops/${op}`, {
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
    return error?.code ? { ok: false, code: error.code, why: `${error.code}: ${error.message}` } : { ok: false, why: `it answers ${res.status}, not as a hub` };
  } catch (e) {
    return { ok: false, why: e instanceof Error ? e.message : String(e) };
  }
}

/** Up to where the hub speaks the contract. */
async function hello({ url, waitMs = 10_000 }: HubOptions): Promise<{ contract: number } | { why: string }> {
  try {
    const res = await fetch(`${url}/v1/hello`, { signal: AbortSignal.timeout(waitMs), redirect: "error" });
    // One from before it could say, or a proxy that does not know this path: it has what the first had.
    if (res.status === 404) return { contract: 1 };
    const said = (await res.json().catch(() => null)) as Partial<Hello> | null;
    return res.ok && Number.isInteger(said?.contract) ? { contract: said!.contract! } : { why: `it answers ${res.status}, not as a hub` };
  } catch (e) {
    return { why: e instanceof Error ? e.message : String(e) };
  }
}

export async function claim(at: HubOptions, channel: string, once: string): Promise<Claimed> {
  const { needs = NEEDS } = at;
  const h = await hello(at);
  if ("why" in h) return { got: "unreachable", why: h.why };
  if (h.contract < needs) return { got: "hub_old", why: `its contract is ${h.contract}, and this daemon needs ${needs}` };
  const r = await ask(at, "relay.channel.claim", { channel }, (c: Partial<Channel>) => c.channel === channel, once);
  if (r.ok) return { got: "ok" };
  // A claim finds or makes its channel: what is not found is the operation.
  return { got: r.code === "conflict" ? "taken" : r.code === "unauthorized" || r.code === "forbidden" ? "key" : r.code === "not_found" ? "hub_new" : "unreachable", why: r.why };
}

/** A target as this daemon has it; `id` is its number at the hub too (`Target.device`). */
export type OwnTarget = Pick<Target, "via" | "address" | "text"> & { id: number };

/** Why the hub does not have it. `refused`: the token is not good for that, or for nothing any more. */
export interface Wrong {
  why: string;
  refused: boolean;
}
const wrongOf = ({ code, why }: { code?: Failure["error"]["code"]; why: string }): Wrong => ({ why, refused: code === "forbidden" || code === "unauthorized" });

/** Makes what the hub has the same as what is here. `own` is asked after the hub answered. Null: it is; else what went wrong first, and the rest was tried. */
export async function syncTargets(at: HubAt, own: () => OwnTarget[]): Promise<Wrong | null> {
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

/** So many things wait for the owner. Null: the hub has it; else what went wrong. */
export async function wake(at: HubAt, count: number, once: string): Promise<Wrong | null> {
  const r = await ask(at, "push.wake.send", { channel: at.channel, count }, (w) => typeof w.id === "string", once);
  return r.ok ? null : wrongOf(r);
}
