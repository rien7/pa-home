// All that can be asked of a hub. Types, and the number of what they say: no IO,
// no runtime imports.
// The core implements it; the relay, the push reactor and the daemon import it.
// Why it is as it is: docs/hub.md.
//
//   POST /v1/ops/<domain>.<noun>.<verb>   `Authorization: Bearer <a principal's token>`
//                                         the operation's `in` as JSON; answers its `out`, or a `Failure`
//   GET  /v1/hello                        without a token; answers a `Hello`
//   GET  /v1/changes?after=&limit=        answers a `Page<Change>`
//
// The tenant of a call is its principal's. Times are milliseconds since 1970.
// Changes here are additive: a new field is nullable or has a default, another
// meaning is another name, and what was there stays. Each raises `CONTRACT`.

/** Raised with every change of this file but its comments; `test/contract.test.ts` holds one to it. 1 had no `Hello`. */
export const CONTRACT = 2;

/** What a hub speaks: everything up to this. */
export interface Hello {
  contract: number;
}

/** What one tenant may take of a relay. */
export interface Limits {
  daemons: number;
  /** Devices at once, per daemon. */
  apps: number;
  /** Bytes that may wait for one device. */
  waiting: number;
  /** Connections from one address in a minute. */
  perMinute: number;
}

export interface Tenant {
  id: string;
  name: string;
  limits: Limits;
  createdAt: number;
}

export type PrincipalKind = "owner" | "daemon" | "service";

/** `*`: everything in its tenant. */
export type Scope = "relay:open" | "relay:check" | "push:wake" | "push:target" | "push:send" | "*";

export interface Principal {
  id: string;
  tenant: string;
  name: string;
  kind: PrincipalKind;
  scopes: Scope[];
  createdAt: number;
}

/** 22 letters, made from a daemon's public key. Only the principal that claimed it opens it. */
export interface Channel {
  tenant: string;
  channel: string;
  principal: string;
  claimedAt: number;
  /** When its daemon was last at the relay, give or take five minutes; null: not yet. */
  seenAt: number | null;
}

/** What a relay needs to know of a daemon that may open its channel. */
export interface Grant {
  principal: string;
  tenant: string;
  limits: Limits;
}

export type Via = "ntfy" | "webpush" | "apns" | "fcm" | "gateway";

/** Where a channel's owner is woken: one phone's topic, or whatever else the daemon was given. */
export interface Target {
  tenant: string;
  channel: string;
  /** The daemon's own number for this target; it need not be a device the daemon let in. */
  device: number;
  /** So far only `ntfy` is taken. */
  via: Via;
  /** For `ntfy` the address of a topic: `https://<server>/<topic>`. */
  address: string;
  /** What is shown there, chosen by the daemon's side, with `{count}` for how many things wait. The hub puts the number in and reads nothing of it. */
  text: string;
  createdAt: number;
}

/** `sent`: every target took it. `failed`: one did not, and is not tried again. */
export type WakeState = "waiting" | "sent" | "failed";

/** Something waits on a channel, or no longer does (`count` 0). At most one of a channel's is `waiting`. */
export interface Wake {
  id: string;
  tenant: string;
  channel: string;
  /** How many things, in all. */
  count: number;
  at: number;
  state: WakeState;
}

/** A wake to be sent, and where to. */
export interface Due {
  wake: Wake;
  targets: Target[];
}

export interface Page<T> {
  items: T[];
  /** Give it as `after` for what follows; null: that is all for now. */
  nextCursor: number | null;
}

/** Each with who may call it. A command takes an `Idempotency-Key`: the same key and input get the first answer again. */
export interface Operations {
  /** `relay:open`, a command. Again by the same principal, it answers the channel as it is; another's is a `conflict`. */
  "relay.channel.claim": { in: { channel: string }; out: Channel };
  /** `relay:check`, a query. `token` is what a daemon showed the relay; `forbidden` when it may not open the channel. */
  "relay.channel.check": { in: { channel: string; token: string }; out: Grant };
  /** `relay:check`, a command. Written every five minutes at most, and not in the change feed. */
  "relay.channel.seen": { in: { channel: string }; out: Channel };

  // Of these, those with a channel are for the principal that claimed it; to any other it is `not_found`.
  /** `push:target`, a command. The same `device` again is given the new address and text. */
  "push.target.set": { in: { channel: string; device: number; via: Via; address: string; text: string }; out: Target };
  /** `push:target`, a command. */
  "push.target.remove": { in: { channel: string; device: number }; out: { removed: number } };
  /** `push:target`, a query. */
  "push.target.list": { in: { channel: string }; out: Target[] };
  /** `push:wake`, a command. It replaces one not yet sent for the same channel. */
  "push.wake.send": { in: { channel: string; count: number }; out: Wake };
  /** `push:send`, a query: those `waiting`, with their targets. */
  "push.wake.due": { in: { after?: number; limit?: number }; out: Page<Due> };
  /** `push:send`, a query: all of the last week, the oldest first. */
  "push.wake.list": { in: { after?: number; limit?: number }; out: Page<Wake> };
  /** `push:send`, a command. `not_found` when a newer one took its place; what is marked stays so, and otherwise is a `conflict`. */
  "push.wake.mark": { in: { id: string; state: Exclude<WakeState, "waiting"> }; out: Wake };
}
export type Operation = keyof Operations;

/** That something is new, changed or gone; not what it is now. Read with `push:send`. */
export interface Change {
  /** Only grows; a tenant's own are not one after the other. */
  seq: number;
  /** `relay.channel/<channel>` or `push.wake/<id>` */
  uri: string;
  op: "create" | "update" | "delete";
}

/** 400, 401, 403, 404, 409, 413 and 500. */
export type ErrorCode = "validation" | "unauthorized" | "forbidden" | "not_found" | "conflict" | "too_large" | "internal";

export interface Failure {
  error: {
    code: ErrorCode;
    /** For who reads a log, not for a screen. */
    message: string;
    /** `field`: what is wrong with the input. `scope`: what the caller's token lacks. */
    details?: { field?: string; scope?: Scope };
  };
}
