// All that can be asked of a center. Types only: no IO, no runtime imports.
// The core implements it; the relay, the push reactor and the daemon import it.
// Why it is as it is: docs/center.md.
//
//   POST /v1/ops/<domain>.<noun>.<verb>   `Authorization: Bearer <a principal's token>`
//                                         the operation's `in` as JSON; answers its `out`, or a `Failure`
//   GET  /v1/changes?after=&limit=        answers a `Page<Change>`
//
// The tenant of a call is its principal's. Times are milliseconds since 1970.
// Changes here are additive: a new field is nullable or has a default, and
// another meaning is another name.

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

/** Where one device of a channel is woken. */
export interface Target {
  tenant: string;
  channel: string;
  /** The daemon's number for it. */
  device: number;
  via: Via;
  /** A topic, a subscription or a push token. */
  address: string;
  createdAt: number;
}

export type WakeState = "waiting" | "sent" | "failed";

/** Something waits on a channel. */
export interface Wake {
  id: string;
  tenant: string;
  channel: string;
  /** How many things, in all. */
  count: number;
  at: number;
  state: WakeState;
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

  // Not served yet: step 4 of docs/center.md.
  /** `push:target`, a command. */
  "push.target.set": { in: { channel: string; device: number; via: Via; address: string }; out: Target };
  /** `push:target`, a command. */
  "push.target.remove": { in: { channel: string; device: number }; out: { removed: number } };
  /** `push:target`, a query. */
  "push.target.list": { in: { channel: string }; out: Target[] };
  /** `push:wake`, a command. It replaces one not yet sent for the same channel. */
  "push.wake.send": { in: { channel: string; count: number }; out: Wake };
  /** `push:send`, a query. */
  "push.wake.list": { in: { after?: number; limit?: number }; out: Page<Wake> };
  /** `push:send`, a command. */
  "push.wake.mark": { in: { id: string; state: WakeState }; out: Wake };
}
export type Operation = keyof Operations;

/** That something is new, changed or gone; not what it is now. Read with `push:send`. */
export interface Change {
  /** Only grows; a tenant's own are not one after the other. */
  seq: number;
  /** `relay.channel/<channel>` */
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
