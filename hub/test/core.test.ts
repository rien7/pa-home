import { afterEach, beforeEach, expect, test } from "bun:test";
import { type Change, type Channel, CONTRACT, type Failure, type Grant, type Limits, type Page, type PrincipalKind, type Scope } from "../src/contract.ts";
import { ANSWER_MS, serveCore } from "../src/core.ts";
import { SEEN_MS } from "../src/ops.ts";
import { LIMITS, openStore, type Store } from "../src/store.ts";

const [ONE, TWO] = ["a".repeat(22), "b".repeat(22)];
let store: Store;
let core: ReturnType<typeof serveCore>;
let clock: number;
const lines: string[] = [];
beforeEach(() => {
  clock = 1_000_000;
  lines.length = 0;
  store = openStore(":memory:");
  core = serveCore({ store, port: 0, hostname: "127.0.0.1", now: () => clock, log: (l) => lines.push(l) });
});
afterEach(async () => {
  await core.stop();
  store.close();
});

/** A tenant with a daemon and a relay, by what each carries. */
function tenant(name: string, limits: Partial<Limits> = {}) {
  const { id } = store.addTenant(name, limits, clock);
  const add = (kind: PrincipalKind, scopes: Scope[]) => {
    const { principal, token } = store.addPrincipal({ tenant: id, name: kind, kind, scopes }, clock);
    return { id: principal.id, token };
  };
  return { id, add, daemon: add("daemon", ["relay:open"]), relay: add("service", ["relay:check"]) };
}

async function post<T>(op: string, token: string | null, input: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${core.url}/v1/ops/${op}`, { method: "POST", headers: { ...(token === null ? {} : { authorization: `Bearer ${token}` }), ...headers }, body: typeof input === "string" ? input : JSON.stringify(input) });
  return { status: res.status, body: (await res.json()) as T };
}
const claim = (token: string, channel = ONE, headers = {}) => post<Channel & Failure>("relay.channel.claim", token, { channel }, headers);
const check = (relay: string, token: string, channel = ONE) => post<Grant & Failure>("relay.channel.check", relay, { channel, token });
const seen = (relay: string, channel = ONE) => post<Channel & Failure>("relay.channel.seen", relay, { channel });
const changes = async (token: string, query = "") => {
  const res = await fetch(`${core.url}/v1/changes${query}`, { headers: { authorization: `Bearer ${token}` } });
  return { status: res.status, body: (await res.json()) as Page<Change> & Failure };
};

test("a daemon claims its channel, and from then on it alone opens it", async () => {
  const t = tenant("one", { daemons: 3 });
  // Not before: a question claims nothing.
  expect((await check(t.relay.token, t.daemon.token)).status).toBe(403);
  expect(await claim(t.daemon.token)).toEqual({ status: 200, body: { tenant: t.id, channel: ONE, principal: t.daemon.id, claimedAt: clock, seenAt: null } } as never);
  expect(await check(t.relay.token, t.daemon.token)).toEqual({ status: 200, body: { principal: t.daemon.id, tenant: t.id, limits: { ...LIMITS, daemons: 3 } } } as never);
  // Again it is as it was.
  clock += 5;
  expect((await claim(t.daemon.token)).body.claimedAt).toBe(clock - 5);

  const other = t.add("daemon", ["relay:open"]);
  expect(await claim(other.token)).toMatchObject({ status: 409, body: { error: { code: "conflict" } } });
  expect(await check(t.relay.token, other.token)).toMatchObject({ status: 403, body: { error: { code: "forbidden" } } });
  expect((await check(t.relay.token, "nobody's")).status).toBe(403);
  expect((await check(t.relay.token, t.daemon.token, TWO)).status).toBe(403);
  expect((await claim(other.token, TWO)).status).toBe(200);
});

test("a token does what its scopes say and no more", async () => {
  const t = tenant("one");
  const reactor = t.add("service", ["push:send"]);
  const waker = t.add("daemon", ["push:wake"]);
  const owner = t.add("owner", ["*"]);
  const lacks = (scope: Scope) => ({ status: 403, body: { error: { code: "forbidden", details: { scope } } } });
  expect(await claim(t.relay.token)).toMatchObject(lacks("relay:open"));
  expect(await claim(waker.token)).toMatchObject(lacks("relay:open"));
  expect(await check(t.daemon.token, t.daemon.token)).toMatchObject(lacks("relay:check"));
  expect(await seen(reactor.token)).toMatchObject(lacks("relay:check"));
  expect(await changes(t.daemon.token)).toMatchObject(lacks("push:send"));
  expect(await changes(t.relay.token)).toMatchObject(lacks("push:send"));
  expect((await changes(reactor.token)).status).toBe(200);
  // The owner may all of it.
  expect((await claim(owner.token)).status).toBe(200);
  expect((await check(owner.token, owner.token)).status).toBe(200);
  expect((await seen(owner.token)).status).toBe(200);
  expect((await changes(owner.token)).status).toBe(200);
});

test("two tenants see nothing of each other, whatever the input says", async () => {
  const [a, b] = [tenant("a"), tenant("b")];
  const [ownerA, ownerB] = [a.add("owner", ["*"]), b.add("owner", ["*"])];
  expect((await post<Channel>("relay.channel.claim", a.daemon.token, { channel: ONE, tenant: b.id, principal: b.daemon.id })).body).toMatchObject({ tenant: a.id, principal: a.daemon.id });
  // A relay has one of each number, so it is taken for all; whose it is, is not said.
  const taken = await claim(ownerB.token);
  expect(taken.status).toBe(409);
  expect(JSON.stringify(taken.body)).not.toContain(a.id);
  expect((await check(b.relay.token, a.daemon.token)).status).toBe(403);
  expect((await check(a.relay.token, b.daemon.token)).status).toBe(403);
  expect(await seen(b.relay.token)).toMatchObject({ status: 404, body: { error: { code: "not_found" } } });
  await claim(b.daemon.token, TWO);
  expect((await changes(ownerA.token)).body.items.map((c) => c.uri)).toEqual([`relay.channel/${ONE}`]);
  expect((await changes(ownerB.token)).body.items.map((c) => c.uri)).toEqual([`relay.channel/${TWO}`]);
});

test("a command sent again with its key gets the first answer; with another input it is refused", async () => {
  const t = tenant("one");
  const key = { "idempotency-key": "k-1" };
  const first = await claim(t.daemon.token, ONE, key);
  await seen(t.relay.token);
  // As it was then, not as it is now.
  expect(await claim(t.daemon.token, ONE, key)).toEqual(first);
  expect((await claim(t.daemon.token)).body.seenAt).toBe(clock);
  expect(await claim(t.daemon.token, TWO, key)).toMatchObject({ status: 409, body: { error: { code: "conflict" } } });
  // Nothing came of that one, and a key is its principal's own.
  const other = t.add("daemon", ["relay:open"]);
  expect((await claim(other.token, TWO, key)).status).toBe(200);
  // What was refused is tried again, not remembered.
  const late = { "idempotency-key": "k-2" };
  expect((await seen(t.relay.token, "c".repeat(22))).status).toBe(404);
  expect((await post("relay.channel.seen", t.relay.token, { channel: "c".repeat(22) }, late)).status).toBe(404);
  await claim(t.daemon.token, "c".repeat(22));
  expect((await post("relay.channel.seen", t.relay.token, { channel: "c".repeat(22) }, late)).status).toBe(200);
  // The key is not kept for ever.
  clock += ANSWER_MS + 1;
  expect((await claim(t.daemon.token, "d".repeat(22), key)).status).toBe(200);
  expect(await claim(t.daemon.token, ONE, { "idempotency-key": "x".repeat(201) })).toMatchObject({ status: 400, body: { error: { code: "validation" } } });
});

test("that a daemon was seen is written every five minutes at most", async () => {
  const t = tenant("one");
  await claim(t.daemon.token);
  const at = clock;
  expect((await seen(t.relay.token)).body.seenAt).toBe(at);
  clock = at + SEEN_MS - 1;
  expect((await seen(t.relay.token)).body.seenAt).toBe(at);
  clock = at + SEEN_MS;
  expect((await seen(t.relay.token)).body.seenAt).toBe(clock);
});

test("what is wrong is said in one form", async () => {
  const t = tenant("one");
  const { token } = t.daemon;
  const failed = async (r: Promise<{ status: number; body: unknown }>) => {
    const { status, body } = await r;
    const { error } = body as Failure;
    expect(Object.keys(body as object)).toEqual(["error"]);
    expect(typeof error.message).toBe("string");
    return [status, error.code, error.details?.field];
  };
  const op = "relay.channel.claim";
  expect(await failed(post(op, null, { channel: ONE }))).toEqual([401, "unauthorized", undefined]);
  expect(await failed(post(op, "wrong", { channel: ONE }))).toEqual([401, "unauthorized", undefined]);
  expect(await failed(post(op, token, "{"))).toEqual([400, "validation", undefined]);
  expect(await failed(post(op, token, "[]"))).toEqual([400, "validation", undefined]);
  expect(await failed(post(op, token, {}))).toEqual([400, "validation", "channel"]);
  expect(await failed(post(op, token, { channel: "short" }))).toEqual([400, "validation", "channel"]);
  expect(await failed(post("relay.channel.check", t.relay.token, { channel: ONE, token: 7 }))).toEqual([400, "validation", "token"]);
  expect(await failed(post(op, token, { channel: ONE, more: "x".repeat(70_000) }))).toEqual([413, "too_large", undefined]);
  for (const none of ["push.wake.other", "relay.channel.other", "constructor"]) expect(await failed(post(none, token, {}))).toEqual([404, "not_found", undefined]);
  const get = await fetch(`${core.url}/v1/ops/${op}`);
  expect([get.status, ((await get.json()) as Failure).error.code]).toEqual([404, "not_found"]);
  expect((await fetch(`${core.url}/health`)).status).toBe(200);
  expect((await fetch(`${core.url}/healthz`)).status).toBe(200);
  // Asked without a token, and nothing else is said.
  expect(await (await fetch(`${core.url}/v1/hello`)).json()).toEqual({ contract: CONTRACT });
  // What nobody foresaw is in the log, not in the answer.
  store.claim = () => {
    throw new Error("the disk is full");
  };
  const broke = await claim(token);
  expect([broke.status, broke.body.error.code]).toEqual([500, "internal"]);
  expect(JSON.stringify(broke.body)).not.toContain("disk");
  expect(lines.join("\n")).toContain("the disk is full");
});

test("changes are read on from the last one seen", async () => {
  const t = tenant("one");
  const { token } = t.add("service", ["push:send"]);
  const channels = [ONE, TWO, "c".repeat(22)];
  for (const c of channels) await claim(t.daemon.token, c);
  // None of these is one.
  await claim(t.daemon.token, ONE);
  await seen(t.relay.token);
  const all = (await changes(token)).body;
  expect(all.items.map((c) => [c.uri, c.op])).toEqual(channels.map((c) => [`relay.channel/${c}`, "create"]));
  expect(all.nextCursor).toBeNull();
  const page = (await changes(token, "?limit=2")).body;
  expect(page.items).toEqual(all.items.slice(0, 2));
  expect(page.nextCursor).toBe(all.items[1]!.seq);
  expect((await changes(token, `?after=${page.nextCursor}`)).body).toEqual({ items: all.items.slice(2), nextCursor: null } as never);
  expect((await changes(token, `?after=${all.items[2]!.seq}`)).body.items).toEqual([]);
  for (const q of ["?after=-1", "?after=x", "?limit=0", "?limit=501"]) expect(await changes(token, q)).toMatchObject({ status: 400, body: { error: { code: "validation" } } });
});

test("it is not well when its database cannot be read, and says so in the log", async () => {
  store.close();
  expect((await fetch(`${core.url}/healthz`)).status).toBe(503);
  expect((await fetch(`${core.url}/health`)).status).toBe(200);
  expect(lines.some((l) => l.startsWith("/healthz: "))).toBe(true);
});
