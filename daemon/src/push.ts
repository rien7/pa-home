// Waking the owner while no app is open: where, and when. What is kept here is
// where (`push_targets`); a hub (docs/hub.md) is told that, and how many
// asks are open when there are more of them, or none. It sends the rest. Without a
// hub, or while it is not reached, the agents go on and nothing is sent.
//
// The number is the one on the app's icon, and the owner's settings hold as
// they do there: nothing when they want no notices, nothing within their quiet
// hours, and at the end of those once, if something waits.

import type { Database } from "bun:sqlite";
import type { PushTargetView, Snapshot } from "../../protocol/src/index.ts";
import { syncTargets, wake, type Wrong } from "./hub.ts";
import type { Desk } from "./desk.ts";
import { Refused } from "./refused.ts";
import type { Relay } from "./relay.ts";

export interface PushStore {
  /** Oldest first. */
  list(): PushTargetView[];
  /** Null: that address is there. */
  add(t: Omit<PushTargetView, "id">): PushTargetView | null;
  remove(id: number): PushTargetView | null;
}

type Raw = Omit<PushTargetView, "device"> & { device: number | null };
const viewOf = ({ device, ...t }: Raw): PushTargetView => ({ ...t, ...(device === null ? {} : { device }) });

export const pushStore = (db: Database): PushStore => ({
  list: () => (db.query("select id, via, address, text, device, at from push_targets order by id").all() as Raw[]).map(viewOf),
  add(t) {
    const r = db.query("insert into push_targets (via, address, text, device, at) values (?, ?, ?, ?, ?) on conflict (address) do nothing returning *").get(t.via, t.address, t.text, t.device ?? null, t.at) as Raw | null;
    return r && viewOf(r);
  },
  remove(id) {
    const r = db.query("delete from push_targets where id = ? returning *").get(id) as Raw | null;
    return r && viewOf(r);
  },
});

/** A topic at an ntfy server, by TLS; in the clear only on this machine. As the hub takes it. */
function topic(said: string): string {
  const u = said.length <= 500 && !/[?#]/.test(said) ? URL.parse(said) : null;
  if (!u || !(u.protocol === "https:" || (u.protocol === "http:" && u.hostname === "127.0.0.1")) || u.username || u.password || !/^\/[A-Za-z0-9_-]{1,64}$/.test(u.pathname)) throw new Refused("invalid", "address: https://<an ntfy server>/<topic> is expected", "address");
  return u.href;
}
function words(said: string): string {
  if ([...said].length > 200 || !said.includes("{count}")) throw new Refused("invalid", "text: 1 to 200 characters with {count} among them", "text");
  return said;
}

export interface Push {
  list(): PushTargetView[];
  /** The hub it is connected by does not take the token for this. */
  refused(): boolean;
  /** That changed. */
  on(f: () => void): () => void;
  add(t: { address: string; text: string; device: number | null }): PushTargetView;
  remove(id: number): PushTargetView;
  /** Some went with their device. */
  changed(): void;
  /** From here on it counts what waits at this desk. */
  start(desk: Pick<Desk, "on">): void;
  close(): void;
}

export interface PushOptions {
  store: PushStore;
  relay: Pick<Relay, "hub" | "on">;
  log?: (line: string) => void;
  now?: () => number;
  /** How long the number has to stay before it is told. */
  settleMs?: number;
  /** Milliseconds until the first try again, and the longest. */
  retry?: [number, number];
}

const SETTLE_MS = 2000;
const AGAIN: [number, number] = [5000, 5 * 60_000];

export function createPush({ store, relay, log = () => {}, now = Date.now, settleMs = SETTLE_MS, retry: [first, longest] = AGAIN }: PushOptions): Push {
  /** What the last snapshot said. `may`: they want notices, and there is somewhere to send them. */
  let seen: { count: number; may: boolean; quiet: boolean } | null = null;
  /** The number the owner knows of: only more than that is news, and none. Null: not known, since the daemon began. */
  let told: number | null = null;
  /** The number still to be told. `once` names it to the hub until it has it. */
  let owed: { count: number; once: string } | null = null;
  /** The hub may have other targets than are here. */
  let stale = true;
  let settling: ReturnType<typeof setTimeout> | undefined;

  let over = false;
  let working = false;
  let again = false;
  let trying: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  let trouble: string | null = null;

  /** What the token is not good for, each until it is; and which token that is. */
  const refusals = new Set<"targets" | "wake">();
  let token = "";
  const listeners = new Set<() => void>();
  const refused = () => refusals.size > 0 && relay.hub() !== null;
  const heard = (what: "targets" | "wake", wrong: Wrong | null, by: string) => {
    // Asked with a token let go of meanwhile: what that one was not good for is no news of this one.
    if (by !== relay.hub()?.token) return wrong?.why ?? null;
    const was = refusals.size;
    if (wrong === null) refusals.delete(what);
    else if (wrong.refused) refusals.add(what);
    if (!was !== !refusals.size) for (const f of listeners) f();
    return wrong?.why ?? null;
  };

  const targets = async (at: NonNullable<ReturnType<Relay["hub"]>>) => {
    if (!stale) return null;
    // Before it begins: one that is added meanwhile makes another round.
    stale = false;
    const wrong = await syncTargets(at, store.list);
    if (wrong !== null) stale = true;
    return heard("targets", wrong, at.token);
  };
  const number = async (at: NonNullable<ReturnType<Relay["hub"]>>) => {
    const it = owed;
    if (!it) return null;
    const wrong = heard("wake", await wake(at, it.count, it.once), at.token);
    if (wrong !== null) return wrong;
    // Let go of meanwhile: there are fewer, and that is what they know of.
    if (!owed) return null;
    const next = owed === it ? null : owed;
    // More than was told before this one, but not more than this one.
    const fewer = next !== null && next.count > 0 && next.count <= it.count;
    told = fewer ? next.count : it.count;
    owed = fewer ? null : next;
    return null;
  };
  /** One round at a time; what comes up meanwhile gets one more. */
  const work = async () => {
    again = true;
    if (working) return;
    working = true;
    clearTimeout(trying);
    let wrong: string | null = null;
    while (again && !over) {
      again = false;
      wrong = null;
      const at = relay.hub();
      // When it is connected again it is asked for anew.
      if (!at) break;
      const where = await targets(at);
      const many = await number(at);
      wrong = where ?? many;
      if (wrong === null) {
        if (trouble !== null) log("push: the hub has it now");
        [trouble, tries] = [null, 0];
      }
    }
    working = false;
    if (wrong === null || over) return;
    // Said once, not with every try.
    if (wrong !== trouble) log(`push: the hub did not take it (${wrong})`);
    trouble = wrong;
    trying = setTimeout(() => void work(), Math.min(longest, first * 2 ** Math.min(tries++, 16)) * (0.75 + Math.random() / 2));
  };

  const tell = (count: number) => {
    if (owed?.count !== count) owed = { count, once: crypto.randomUUID() };
    void work();
  };

  /** The number stayed. Fewer is no news, unless it is none: that takes the place of what was not sent yet. */
  const settle = () => {
    const { count } = seen!;
    if (owed?.count === count) return;
    if (told === null || count > told || (count === 0 && (told > 0 || owed))) return tell(count);
    owed = null;
    told = count;
  };

  const look = (s: Snapshot) => {
    if (over) return;
    const was = seen;
    const is = (seen = { count: s.asks.filter((a) => a.decision.state === "open").length, may: s.settings.notify && s.pushTargets.length > 0, quiet: s.quietUntil !== undefined });
    if (!is.may || is.quiet) {
      clearTimeout(settling);
      owed = null;
      // Only what changes from now on. Within quiet hours, their end tells.
      if (!is.may) told = is.count;
      return;
    }
    if (was?.quiet) {
      if (is.count) tell(is.count);
      else told = 0;
      return;
    }
    if (is.count === was?.count) return;
    clearTimeout(settling);
    settling = setTimeout(settle, settleMs);
  };

  const offs = [
    relay.on(() => {
      const at = relay.hub();
      if (!at) return;
      // Another may be good for more.
      if (at.token !== token) refusals.clear();
      token = at.token;
      stale = true;
      if (seen?.may && !seen.quiet) settle();
      void work();
    }),
  ];
  const changed = () => {
    stale = true;
    void work();
  };
  return {
    list: store.list,
    refused,
    on(f) {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    add({ address, text, device }) {
      const t = store.add({ via: "ntfy", address: topic(address), text: words(text), ...(device === null ? {} : { device }), at: now() });
      if (!t) throw new Refused("taken", "that topic is there already", "address");
      changed();
      return t;
    },
    remove(id) {
      const t = store.remove(id);
      if (!t) throw new Refused("not_found", `no push target ${id}`);
      changed();
      return t;
    },
    changed,
    start: (desk) => void offs.push(desk.on(look)),
    close() {
      over = true;
      clearTimeout(settling);
      clearTimeout(trying);
      for (const off of offs) off();
    },
  };
}
