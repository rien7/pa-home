// The operations a center serves. Each runs inside one transaction, does not
// wait for anything and calls nothing outside.

import type { Operation, Operations, Principal, Scope } from "./contract.ts";
import { Failed } from "./failed.ts";
import { channel, type Input, text } from "./input.ts";
import type { Store } from "./store.ts";

/** How often it is written that a daemon was here. */
export const SEEN_MS = 5 * 60_000;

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

const OPS: { [K in Operation]?: Op<K> } = {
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
};

export const opOf = (name: string): Op<Operation> | null => (Object.hasOwn(OPS, name) ? (OPS[name as Operation] as Op<Operation>) : null);
