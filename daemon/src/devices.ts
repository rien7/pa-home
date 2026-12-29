// What else may reach this daemon besides the app on its own machine: each
// device has a token of its own, given for a code the owner reads off one
// screen and types on the other, and can be shut out by itself. Kept is only
// the token's hash. A device may do whatever the owner's app may.

import { createHash, randomBytes, randomInt } from "node:crypto";
import type { Database } from "bun:sqlite";
import type { DeviceView, Snapshot } from "../../protocol/src/index.ts";
import { Refused } from "./refused.ts";

/** Without what is misread for something else. */
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const LENGTH = 8;
export const CODE_MS = 10 * 60_000;
/** Wrong codes until there has to be a new one. */
const TRIES = 5;
/** How often it is written that a device was here. */
const SEEN_MS = 5 * 60_000;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export interface DeviceStore {
  list(): DeviceView[];
  add(d: { name: string; hash: string; at: number; key?: string }): number;
  /** By the public key it has at a relay. */
  byKey(key: string): number | null;
  byHash(hash: string): number | null;
  seen(id: number, at: number): void;
  remove(id: number): boolean;
}

export const deviceStore = (db: Database): DeviceStore => ({
  list: () => (db.query("select id, name, at, last_at, key from devices order by at desc, id desc").all() as { id: number; name: string; at: number; last_at: number | null; key: string | null }[]).map((r) => ({ id: r.id, name: r.name, at: r.at, ...(r.last_at ? { lastAt: r.last_at } : {}), ...(r.key ? { relay: true as const } : {}) })),
  add: (d) => Number(db.query("insert into devices (name, hash, at, key) values (?, ?, ?, ?)").run(d.name, d.hash, d.at, d.key ?? null).lastInsertRowid),
  byHash: (h) => (db.query("select id from devices where hash = ?").get(h) as { id: number } | null)?.id ?? null,
  byKey: (key) => (db.query("select id from devices where key = ?").get(key) as { id: number } | null)?.id ?? null,
  seen: (id, at) => void db.query("update devices set last_at = ? where id = ?").run(at, id),
  remove: (id) => db.query("delete from devices where id = ?").run(id).changes === 1,
});

export interface Devices {
  list(): DeviceView[];
  /** The code that is good now. */
  pairing(): Snapshot["pairing"];
  /** A new code; the one before is no longer good. */
  begin(): void;
  cancel(): void;
  /** A device gives the code, once: its token. `key`: it came through the relay with that one. */
  pair(code: string, name: string, key?: string): { id: number; name: string; token: string };
  /** The device whose token this is. */
  who(token: string): number | null;
  /** The device that has this key at the relay. */
  known(key: string): number | null;
  remove(id: number): DeviceView;
}

export function createDevices({ store, now = Date.now }: { store: DeviceStore; now?: () => number }): Devices {
  let open: { code: string; expiresAt: number; left: number } | null = null;
  const good = () => (open && open.expiresAt > now() ? open : (open = null));
  const lastSeen = new Map<number, number>();
  return {
    list: () => store.list(),
    pairing() {
      const o = good();
      return o ? { code: `${o.code.slice(0, 4)}-${o.code.slice(4)}`, expiresAt: o.expiresAt } : undefined;
    },
    begin() {
      open = { code: Array.from({ length: LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join(""), expiresAt: now() + CODE_MS, left: TRIES };
    },
    cancel() {
      open = null;
    },
    pair(given, called, key) {
      const o = good();
      if (!o) throw new Refused("expired", "no code is good now", "code");
      if (given.toUpperCase().replace(/[^A-Z0-9]/g, "") !== o.code) {
        if (--o.left <= 0) open = null;
        throw new Refused(open ? "invalid" : "expired", "not the code", "code");
      }
      open = null;
      const name = called.replace(/\s+/g, " ").trim().slice(0, 40) || "?";
      const token = randomBytes(32).toString("base64url");
      // Let in again: it is one device, with one token.
      const before = key === undefined ? null : store.byKey(key);
      if (before !== null) store.remove(before);
      return { id: store.add({ name, hash: hash(token), at: now(), ...(key ? { key } : {}) }), name, token };
    },
    who(token) {
      const id = store.byHash(hash(token));
      if (id === null) return null;
      if (now() - (lastSeen.get(id) ?? 0) > SEEN_MS) {
        lastSeen.set(id, now());
        store.seen(id, now());
      }
      return id;
    },
    known: (key) => store.byKey(key),
    remove(id) {
      const d = store.list().find((x) => x.id === id);
      if (!d || !store.remove(id)) throw new Refused("not_found", `no device ${id}`);
      return d;
    },
  };
}
