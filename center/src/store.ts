// What a center keeps, in one SQLite: ids, times and limits. Every row has its
// tenant, and what is read for a call is read by its principal's tenant. Of a
// token only the SHA-256 is kept.

import { Database } from "bun:sqlite";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Change, Channel, Limits, Page, Principal, PrincipalKind, Scope, Target, Tenant, Via, Wake, WakeState } from "./contract.ts";

const MIGRATIONS = [
  `create table tenants (
     id text primary key,
     name text not null,
     limits text not null,
     created_at integer not null
   );
   create table principals (
     id text primary key,
     tenant text not null references tenants (id),
     name text not null,
     kind text not null,
     scopes text not null,
     created_at integer not null
   );
   create table tokens (
     hash text primary key,
     tenant text not null references tenants (id),
     principal text not null references principals (id),
     created_at integer not null
   );
   create table channels (
     channel text primary key,
     tenant text not null references tenants (id),
     principal text not null references principals (id),
     claimed_at integer not null,
     seen_at integer
   );
   create table changes (
     seq integer primary key autoincrement,
     tenant text not null references tenants (id),
     uri text not null,
     op text not null
   );
   create index changes_tenant on changes (tenant, seq);
   create table answers (
     tenant text not null references tenants (id),
     principal text not null references principals (id),
     key text not null,
     input text not null,
     answer text not null,
     at integer not null,
     primary key (principal, key)
   );
   create index answers_at on answers (at);`,
  `create table targets (
     channel text not null references channels (channel),
     device integer not null,
     tenant text not null references tenants (id),
     via text not null,
     address text not null,
     text text not null,
     created_at integer not null,
     primary key (channel, device)
   );
   create table wakes (
     seq integer primary key autoincrement,
     id text not null unique,
     tenant text not null references tenants (id),
     channel text not null,
     count integer not null,
     at integer not null,
     state text not null
   );
   create index wakes_tenant on wakes (tenant, seq);
   create unique index wakes_waiting on wakes (channel) where state = 'waiting';`,
];

/** Those a relay without a center has. */
export const LIMITS: Limits = { daemons: 100, apps: 32, waiting: 4 * 1024 * 1024, perMinute: 120 };

/** What each kind may be given. */
export const SCOPES: Record<PrincipalKind, Scope[]> = {
  owner: ["*"],
  daemon: ["relay:open", "push:wake", "push:target"],
  service: ["relay:check", "push:send"],
};

export const hash = (t: string) => createHash("sha256").update(t).digest("hex");

type ChannelRow = { tenant: string; channel: string; principal: string; claimed_at: number; seen_at: number | null };
type TenantRow = { id: string; name: string; limits: string; created_at: number };
type PrincipalRow = { id: string; tenant: string; name: string; kind: PrincipalKind; scopes: string; created_at: number };

type TargetRow = { tenant: string; channel: string; device: number; via: Via; address: string; text: string; created_at: number };
type WakeRow = Wake & { seq: number };

const targetOf = (r: TargetRow): Target => ({ tenant: r.tenant, channel: r.channel, device: r.device, via: r.via, address: r.address, text: r.text, createdAt: r.created_at });
const wakeOf = (r: WakeRow): Wake => ({ id: r.id, tenant: r.tenant, channel: r.channel, count: r.count, at: r.at, state: r.state });
const channelOf = (r: ChannelRow): Channel => ({ tenant: r.tenant, channel: r.channel, principal: r.principal, claimedAt: r.claimed_at, seenAt: r.seen_at });
const tenantOf = (r: TenantRow): Tenant => ({ id: r.id, name: r.name, limits: { ...LIMITS, ...(JSON.parse(r.limits) as Partial<Limits>) }, createdAt: r.created_at });
const principalOf = (r: PrincipalRow): Principal => ({ id: r.id, tenant: r.tenant, name: r.name, kind: r.kind, scopes: JSON.parse(r.scopes) as Scope[], createdAt: r.created_at });

export type Store = ReturnType<typeof openStore>;

export function openStore(path: string) {
  const db = new Database(path, { create: true, strict: true });
  // The CLI may write while the core runs.
  db.exec("pragma busy_timeout = 5000; pragma journal_mode = wal; pragma foreign_keys = on;");
  const whole = <T>(f: () => T): T => db.transaction(f).immediate();
  whole(() => {
    const { user_version: at } = db.query("pragma user_version").get() as { user_version: number };
    if (at > MIGRATIONS.length) throw new Error(`${path} is from a newer center`);
    for (const m of MIGRATIONS.slice(at)) db.exec(m);
    db.exec(`pragma user_version = ${MIGRATIONS.length}`);
  });

  return {
    /** All of it or nothing. */
    whole,
    close: () => db.close(),
    /** Throws when the database cannot be read. Of a table: `select 1` alone does not open the file. */
    check: () => void db.query("select 1 from tenants limit 1").get(),

    tenants: () => (db.query("select * from tenants order by created_at").all() as TenantRow[]).map(tenantOf),
    tenant: (id: string) => tenantOf(db.query("select * from tenants where id = ?").get(id) as TenantRow),
    setLimits: (id: string, limits: Limits) => void db.query("update tenants set limits = ? where id = ?").run(JSON.stringify(limits), id),
    addTenant(name: string, limits: Partial<Limits>, now: number): Tenant {
      const t: Tenant = { id: randomUUID(), name, limits: { ...LIMITS, ...limits }, createdAt: now };
      db.query("insert into tenants (id, name, limits, created_at) values (?, ?, ?, ?)").run(t.id, t.name, JSON.stringify(t.limits), t.createdAt);
      return t;
    },

    /** The one time its token is there to be read. */
    addPrincipal(p: Pick<Principal, "tenant" | "name" | "kind" | "scopes">, now: number): { principal: Principal; token: string } {
      const principal: Principal = { id: randomUUID(), tenant: p.tenant, name: p.name, kind: p.kind, scopes: p.scopes, createdAt: now };
      const token = `pac_${randomBytes(32).toString("base64url")}`;
      whole(() => {
        db.query("insert into principals (id, tenant, name, kind, scopes, created_at) values (?, ?, ?, ?, ?, ?)").run(principal.id, p.tenant, p.name, p.kind, JSON.stringify(p.scopes), now);
        db.query("insert into tokens (hash, tenant, principal, created_at) values (?, ?, ?, ?)").run(hash(token), p.tenant, principal.id, now);
      });
      return { principal, token };
    },
    principals: (tenant: string) => (db.query("select * from principals where tenant = ? order by created_at").all(tenant) as PrincipalRow[]).map(principalOf),
    /** Its tokens are gone; its channels stay its own, and nobody opens them. False: there were none. */
    revoke: (tenant: string, principal: string) => db.query("delete from tokens where tenant = ? and principal = ?").run(tenant, principal).changes > 0,
    /** Whose token this is. */
    byToken(token: string): Principal | null {
      const r = db.query("select p.* from tokens t join principals p on p.id = t.principal where t.hash = ?").get(hash(token)) as PrincipalRow | null;
      return r && principalOf(r);
    },

    channels: (tenant: string) => (db.query("select * from channels where tenant = ? order by claimed_at").all(tenant) as ChannelRow[]).map(channelOf),
    channel(tenant: string, channel: string): Channel | null {
      const r = db.query("select * from channels where tenant = ? and channel = ?").get(tenant, channel) as ChannelRow | null;
      return r && channelOf(r);
    },
    /** False: it is somebody's, of this tenant or another. A relay knows a channel by its number alone, so there is one of each. */
    claim: (tenant: string, channel: string, principal: string, now: number) =>
      db.query("insert into channels (channel, tenant, principal, claimed_at) values (?, ?, ?, ?) on conflict (channel) do nothing").run(channel, tenant, principal, now).changes === 1,
    /** With where it wakes: who claims it next is not to have that. False: there is no such channel. */
    release(tenant: string, channel: string): boolean {
      db.query("delete from targets where tenant = ? and channel = ?").run(tenant, channel);
      return db.query("delete from channels where tenant = ? and channel = ?").run(tenant, channel).changes === 1;
    },
    seen: (tenant: string, channel: string, now: number) => void db.query("update channels set seen_at = ? where tenant = ? and channel = ?").run(now, tenant, channel),

    targets: (tenant: string, channel: string) => (db.query("select * from targets where tenant = ? and channel = ? order by device").all(tenant, channel) as TargetRow[]).map(targetOf),
    setTarget(t: Omit<Target, "createdAt">, now: number): Target {
      const r = db
        .query("insert into targets (tenant, channel, device, via, address, text, created_at) values (?, ?, ?, ?, ?, ?, ?) on conflict (channel, device) do update set via = excluded.via, address = excluded.address, text = excluded.text returning *")
        .get(t.tenant, t.channel, t.device, t.via, t.address, t.text, now) as TargetRow;
      return targetOf(r);
    },
    removeTarget: (tenant: string, channel: string, device: number) => db.query("delete from targets where tenant = ? and channel = ? and device = ?").run(tenant, channel, device).changes,

    addWake(tenant: string, channel: string, count: number, now: number): Wake {
      const w: Wake = { id: randomUUID(), tenant, channel, count, at: now, state: "waiting" };
      db.query("insert into wakes (id, tenant, channel, count, at, state) values (?, ?, ?, ?, ?, ?)").run(w.id, tenant, channel, count, now, w.state);
      return w;
    },
    /** Takes away the one that waits, if one does: its id. */
    dropWaiting: (tenant: string, channel: string) => (db.query("delete from wakes where tenant = ? and channel = ? and state = 'waiting' returning id").get(tenant, channel) as { id: string } | null)?.id ?? null,
    forgetWakes: (tenant: string, before: number) => void db.query("delete from wakes where tenant = ? and at < ? and state <> 'waiting'").run(tenant, before),
    wake(tenant: string, id: string): Wake | null {
      const r = db.query("select * from wakes where tenant = ? and id = ?").get(tenant, id) as WakeRow | null;
      return r && wakeOf(r);
    },
    markWake: (tenant: string, id: string, state: WakeState) => void db.query("update wakes set state = ? where tenant = ? and id = ?").run(state, tenant, id),
    wakes(tenant: string, after: number, limit: number, waiting = false): Page<Wake> {
      const rows = db.query(`select * from wakes where tenant = ? and seq > ? ${waiting ? "and state = 'waiting'" : ""} order by seq limit ?`).all(tenant, after, limit + 1) as WakeRow[];
      return { items: rows.slice(0, limit).map(wakeOf), nextCursor: rows.length > limit ? rows[limit - 1]!.seq : null };
    },

    changed: (tenant: string, uri: string, op: Change["op"]) => void db.query("insert into changes (tenant, uri, op) values (?, ?, ?)").run(tenant, uri, op),
    changes(tenant: string, after: number, limit: number): Page<Change> {
      const items = db.query("select seq, uri, op from changes where tenant = ? and seq > ? order by seq limit ?").all(tenant, after, limit + 1) as Change[];
      const more = items.length > limit;
      if (more) items.pop();
      return { items, nextCursor: more ? items.at(-1)!.seq : null };
    },

    answer: (principal: string, key: string) => db.query("select input, answer from answers where principal = ? and key = ?").get(principal, key) as { input: string; answer: string } | null,
    keepAnswer: (p: Principal, key: string, input: string, answer: string, now: number) => void db.query("insert into answers (tenant, principal, key, input, answer, at) values (?, ?, ?, ?, ?, ?)").run(p.tenant, p.id, key, input, answer, now),
    forgetAnswers: (before: number) => void db.query("delete from answers where at < ?").run(before),
  };
}
