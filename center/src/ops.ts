// The operations a center serves. Each runs inside one transaction, does not
// wait for anything and calls nothing outside.

import type { Channel, Operation, Operations, Principal, Scope } from "./contract.ts";
import { Failed } from "./failed.ts";
import { channel, type Input, number, oneOf, page, template, text, topic } from "./input.ts";
import type { Store } from "./store.ts";

/** How often it is written that a daemon was here. */
export const SEEN_MS = 5 * 60_000;

/** How long it is kept what became of a wake. */
export const WAKE_MS = 7 * 24 * 60 * 60_000;

export interface Call {
  store: Store;
  /** Who calls, and so whose tenant it is. */
  by: Principal;
  now: number;
}

interface Op<K extends Operation> {
  scope: Scope;
  /** A query changes nothing. */
  kind: "query" | "command";
  read(i: Input): Operations[K]["in"];
  run(c: Call, i: Operations[K]["in"]): Operations[K]["out"];
}

export const allowed = (p: Principal, scope: Scope) => p.scopes.includes(scope) || p.scopes.includes("*");

/** The channel, if the caller claimed it. To others it is as if there were none, in the same tenant too. */
function own({ store, by }: Call, name: string): Channel {
  const c = store.channel(by.tenant, name);
  if (c?.principal !== by.id) throw new Failed("not_found", "no such channel");
  return c;
}
const device = (i: Input) => number(i, "device", 0, Number.MAX_SAFE_INTEGER);

const OPS: { [K in Operation]: Op<K> } = {
  "relay.channel.claim": {
    scope: "relay:open",
    kind: "command",
    read: (i) => ({ channel: channel(i) }),
    run({ store, by, now }, i) {
      const isNew = store.claim(by.tenant, i.channel, by.id, now);
      if (isNew) store.changed(by.tenant, `relay.channel/${i.channel}`, "create");
      const c = store.channel(by.tenant, i.channel);
      // The same for one of another tenant: whose it is, is not said.
      if (c?.principal !== by.id) throw new Failed("conflict", "the channel is another principal's");
      return c;
    },
  },
  "relay.channel.check": {
    scope: "relay:check",
    kind: "query",
    read: (i) => ({ channel: channel(i), token: text(i, "token", 1024) }),
    run({ store, by }, i) {
      const p = store.byToken(i.token);
      const c = store.channel(by.tenant, i.channel);
      // One answer for all of it: a relay need not know what was wrong.
      if (!p || p.tenant !== by.tenant || !allowed(p, "relay:open") || c?.principal !== p.id) throw new Failed("forbidden", "this token may not open this channel");
      return { principal: p.id, tenant: p.tenant, limits: store.tenant(p.tenant).limits };
    },
  },
  "relay.channel.seen": {
    scope: "relay:check",
    kind: "command",
    read: (i) => ({ channel: channel(i) }),
    run({ store, by, now }, i) {
      const c = store.channel(by.tenant, i.channel);
      if (!c) throw new Failed("not_found", "no such channel");
      if (c.seenAt !== null && now - c.seenAt < SEEN_MS) return c;
      store.seen(by.tenant, i.channel, now);
      return { ...c, seenAt: now };
    },
  },
  "push.target.set": {
    scope: "push:target",
    kind: "command",
    // What cannot be sent is not taken: a wake would wait for it for nothing.
    read: (i) => ({ channel: channel(i), device: device(i), via: oneOf(i, "via", ["ntfy"]), address: topic(i, "address"), text: template(i, "text") }),
    run(c, i) {
      own(c, i.channel);
      return c.store.setTarget({ tenant: c.by.tenant, ...i }, c.now);
    },
  },
  "push.target.remove": {
    scope: "push:target",
    kind: "command",
    read: (i) => ({ channel: channel(i), device: device(i) }),
    run(c, i) {
      own(c, i.channel);
      return { removed: c.store.removeTarget(c.by.tenant, i.channel, i.device) };
    },
  },
  "push.target.list": {
    scope: "push:target",
    kind: "query",
    read: (i) => ({ channel: channel(i) }),
    run(c, i) {
      own(c, i.channel);
      return c.store.targets(c.by.tenant, i.channel);
    },
  },
  "push.wake.send": {
    scope: "push:wake",
    kind: "command",
    read: (i) => ({ channel: channel(i), count: number(i, "count", 0, 1_000_000) }),
    run(c, i) {
      const { store, by, now } = c;
      own(c, i.channel);
      store.forgetWakes(by.tenant, now - WAKE_MS);
      // Another id, not another count: one that is being sent just now is not marked as this one.
      const before = store.dropWaiting(by.tenant, i.channel);
      if (before) store.changed(by.tenant, `push.wake/${before}`, "delete");
      const w = store.addWake(by.tenant, i.channel, i.count, now);
      store.changed(by.tenant, `push.wake/${w.id}`, "create");
      return w;
    },
  },
  "push.wake.due": {
    scope: "push:send",
    kind: "query",
    read: page,
    run({ store, by }, { after = 0, limit = 100 }) {
      const { items, nextCursor } = store.wakes(by.tenant, after, limit, true);
      return { items: items.map((wake) => ({ wake, targets: store.targets(by.tenant, wake.channel) })), nextCursor };
    },
  },
  "push.wake.list": {
    scope: "push:send",
    kind: "query",
    read: page,
    run: ({ store, by }, { after = 0, limit = 100 }) => store.wakes(by.tenant, after, limit),
  },
  "push.wake.mark": {
    scope: "push:send",
    kind: "command",
    read: (i) => ({ id: text(i, "id", 100), state: oneOf(i, "state", ["sent", "failed"]) }),
    run({ store, by }, { id, state }) {
      const w = store.wake(by.tenant, id);
      if (!w) throw new Failed("not_found", "no such wake");
      if (w.state === state) return w;
      if (w.state !== "waiting") throw new Failed("conflict", `it is ${w.state} already`);
      store.markWake(by.tenant, id, state);
      store.changed(by.tenant, `push.wake/${id}`, "update");
      return { ...w, state };
    },
  },
};

export const opOf = (name: string): Op<Operation> | null => (Object.hasOwn(OPS, name) ? (OPS[name as Operation] as Op<Operation>) : null);
