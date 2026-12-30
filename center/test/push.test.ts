import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Change, Due, Failure, Page, PrincipalKind, Scope, Target, Wake } from "../src/contract.ts";
import { serveCore } from "../src/core.ts";
import { WAKE_MS } from "../src/ops.ts";
import { type PushOptions, retryAfter, startPush } from "../src/push.ts";
import { openStore, type Store } from "../src/store.ts";

const [ONE, TWO] = ["a".repeat(22), "b".repeat(22)];
let store: Store;
let core: ReturnType<typeof serveCore>;
let later: number;
let push: ReturnType<typeof startPush> | null = null;
/** An ntfy server in name only: what came to which topic, and what it answers there when not 200. */
let ntfy: ReturnType<typeof Bun.serve>;
let got: string[];
let requests: { headers: Headers; url: string }[];
let answers: Record<string, number>;
/** What it says with a 429. */
let retry: string | null;
const lines: string[] = [];

beforeEach(() => {
  [later, got, requests, answers, retry] = [0, [], [], {}, null];
  lines.length = 0;
  store = openStore(":memory:");
  core = serveCore({ store, port: 0, hostname: "127.0.0.1", now: () => 1_000_000 + later });
  ntfy = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const topic = new URL(req.url).pathname.slice(1);
      got.push(`${topic}: ${await req.text()}`);
      requests.push(req);
      const status = answers[topic] ?? 200;
      return new Response("{}", { status, headers: { ...(status === 302 ? { location: "/elsewhere" } : {}), ...(status === 429 && retry !== null ? { "retry-after": retry } : {}) } });
    },
  });
});
afterEach(async () => {
  await push?.stop();
  push = null;
  await ntfy.stop(true);
  await core.stop();
  store.close();
});

function tenant(name = "one") {
  const { id } = store.addTenant(name, {}, 0);
  const add = (kind: PrincipalKind, scopes: Scope[]) => store.addPrincipal({ tenant: id, name: kind, kind, scopes }, 0).token;
  return { id, add, daemon: add("daemon", ["relay:open", "push:wake", "push:target"]), reactor: add("service", ["push:send"]) };
}
async function post<T>(op: string, token: string, input: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${core.url}/v1/ops/${op}`, { method: "POST", headers: { authorization: `Bearer ${token}`, ...headers }, body: JSON.stringify(input) });
  return { status: res.status, body: (await res.json()) as T & Failure };
}
const claim = (token: string, channel = ONE) => post("relay.channel.claim", token, { channel });
const https = { via: "ntfy", address: "https://ntfy.example.com/synthetic-topic", text: "{count} 件事等你" };
const target = (token: string, more: object = {}) => post<Target>("push.target.set", token, { channel: ONE, device: 1, ...https, ...more });
const local = (topic: string) => ({ address: `http://127.0.0.1:${ntfy.port}/${topic}` });
const wake = (token: string, count: number, channel = ONE, headers = {}) => post<Wake>("push.wake.send", token, { channel, count }, headers);
const due = async (token: string, input = {}) => (await post<Page<Due>>("push.wake.due", token, input)).body;
const mark = (token: string, id: string, state: string) => post<Wake>("push.wake.mark", token, { id, state });
const states = async (token: string) => (await post<Page<Wake>>("push.wake.list", token, {})).body.items.map((w) => [w.count, w.state]);
const changes = async (token: string) => ((await (await fetch(`${core.url}/v1/changes`, { headers: { authorization: `Bearer ${token}` } })).json()) as Page<Change>).items.filter((c) => c.uri.startsWith("push."));

const start = (token: string, o: Partial<PushOptions> = {}) => (push = startPush({ url: core.url, token, pollMs: 5, retry: [5, 20], waitMs: 1000, log: (l) => lines.push(l), ...o }));
const until = async (f: () => unknown) => {
  for (let i = 0; i < 400 && !(await f()); i++) await Bun.sleep(5);
  if (!(await f())) throw new Error(`timed out; got ${JSON.stringify(got)}, said ${JSON.stringify(lines)}`);
};
const settled = (token: string, count: number, state: string) => until(async () => (await states(token)).some(([c, s]) => c === count && s === state));

test("a daemon says where its channel wakes somebody, and with what words", async () => {
  const t = tenant();
  await claim(t.daemon);
  const { status, body } = await target(t.daemon);
  expect([status, body]).toEqual([200, { tenant: t.id, channel: ONE, device: 1, ...https, createdAt: 1_000_000 } as never]);
  // The same number again is the same target.
  later = 5;
  expect((await target(t.daemon, { text: "还有 {count} 件" })).body).toMatchObject({ text: "还有 {count} 件", createdAt: 1_000_000 });
  await target(t.daemon, { device: 2, ...local("here") });
  expect((await post<Target[]>("push.target.list", t.daemon, { channel: ONE })).body.map((x) => x.device)).toEqual([1, 2]);
  expect((await post("push.target.remove", t.daemon, { channel: ONE, device: 1 })).body).toEqual({ removed: 1 } as never);
  expect((await post("push.target.remove", t.daemon, { channel: ONE, device: 1 })).body).toEqual({ removed: 0 } as never);
});

test("what cannot be sent is not taken", async () => {
  const t = tenant();
  await claim(t.daemon);
  const field = async (more: object) => {
    const { status, body } = await target(t.daemon, more);
    return [status, body.error?.details?.field];
  };
  for (const via of ["webpush", "apns", "fcm", "gateway", "mail", undefined]) expect(await field({ via })).toEqual([400, "via"]);
  for (const address of ["http://ntfy.example.com/x", "https://ntfy.example.com", "https://ntfy.example.com/a/b", "https://ntfy.example.com/x?auth=1", "https://ntfy.example.com/x#y", "https://me:pw@ntfy.example.com/x", "http://127.0.0.1.example.com/x", "ftp://127.0.0.1/x", "x", 7]) expect(await field({ address })).toEqual([400, "address"]);
  for (const text of ["", "no number", `{count}${"字".repeat(194)}`, 7]) expect(await field({ text })).toEqual([400, "text"]);
  expect((await target(t.daemon, { text: `{count}${"字".repeat(193)}` })).status).toBe(200);
  for (const device of [-1, 1.5, "1", undefined]) expect(await field({ device })).toEqual([400, "device"]);
  for (const count of [-1, 1.5, "1", undefined]) expect((await wake(t.daemon, count as number)).body.error.details?.field).toBe("count");
  expect((await mark(t.reactor, "x", "waiting")).body.error.details?.field).toBe("state");
  expect((await post("push.wake.due", t.reactor, { limit: 0 })).body.error.details?.field).toBe("limit");
});

test("each scope has its own operations, and the reactor none that change a target", async () => {
  const t = tenant();
  const opener = t.add("daemon", ["relay:open"]);
  await claim(opener);
  const lacks = async (op: string, token: string, input: object = { channel: ONE, device: 1, count: 1, id: "x", state: "sent", ...https }) => (await post(op, token, input)).body.error?.details?.scope;
  for (const op of ["push.target.set", "push.target.remove", "push.target.list"]) for (const token of [opener, t.reactor]) expect(await lacks(op, token)).toBe("push:target");
  for (const token of [opener, t.reactor]) expect(await lacks("push.wake.send", token)).toBe("push:wake");
  for (const op of ["push.wake.due", "push.wake.list", "push.wake.mark"]) expect(await lacks(op, t.daemon)).toBe("push:send");
});

test("another's channel is as good as none, in the same tenant and in another", async () => {
  const [a, b] = [tenant("a"), tenant("b")];
  await claim(a.daemon);
  await target(a.daemon);
  const { id } = (await wake(a.daemon, 2)).body;
  const [beside, owner] = [a.add("daemon", ["relay:open", "push:wake", "push:target"]), a.add("owner", ["*"])];
  const none = await wake(b.daemon, 1, TWO);
  expect(none).toMatchObject({ status: 404, body: { error: { code: "not_found" } } });
  for (const token of [beside, owner, b.daemon]) {
    // The very same answer as for one that nobody has.
    expect(await wake(token, 9)).toEqual(none);
    expect(await target(token, { device: 9 })).toEqual(none as never);
    expect(await post("push.target.remove", token, { channel: ONE, device: 1 })).toEqual(none as never);
    expect(await post("push.target.list", token, { channel: ONE })).toEqual(none as never);
  }
  expect((await due(b.reactor)).items).toEqual([]);
  expect(await states(b.reactor)).toEqual([]);
  expect((await mark(b.reactor, id, "sent")).status).toBe(404);
  expect(await changes(b.reactor)).toEqual([]);
  expect((await due(a.reactor)).items).toMatchObject([{ wake: { id, count: 2 }, targets: [{ device: 1 }] }]);
});

test("a newer wake takes the place of one not sent; none is one too, and what is marked stays", async () => {
  const t = tenant();
  await claim(t.daemon);
  await claim(t.daemon, TWO);
  const first = (await wake(t.daemon, 1)).body;
  await wake(t.daemon, 5, TWO);
  const key = { "idempotency-key": "k-1" };
  const second = (await wake(t.daemon, 0, ONE, key)).body;
  expect(second).toMatchObject({ count: 0, state: "waiting" });
  // Sent again as no answer came, it is the same one.
  expect((await wake(t.daemon, 0, ONE, key)).body.id).toBe(second.id);
  expect((await wake(t.daemon, 3, ONE, key)).status).toBe(409);
  expect((await due(t.reactor)).items.map((d) => [d.wake.channel, d.wake.count])).toEqual([[TWO, 5], [ONE, 0]]);
  expect((await mark(t.reactor, first.id, "sent")).status).toBe(404);
  expect((await mark(t.reactor, second.id, "sent")).body.state).toBe("sent");
  expect((await mark(t.reactor, second.id, "sent")).status).toBe(200);
  expect((await mark(t.reactor, second.id, "failed")).status).toBe(409);
  // One that was sent is not replaced.
  const third = (await wake(t.daemon, 4)).body;
  expect(await states(t.reactor)).toEqual([[5, "waiting"], [0, "sent"], [4, "waiting"]]);
  const of = (id: string) => `push.wake/${id}`;
  expect((await changes(t.reactor)).filter((c) => c.uri !== of((store.wakes(t.id, 0, 1).items[0]!).id)).map((c) => [c.uri, c.op])).toEqual([[of(first.id), "create"], [of(first.id), "delete"], [of(second.id), "create"], [of(second.id), "update"], [of(third.id), "create"]]);
  // In pages, and those long done are let go of.
  const page = await due(t.reactor, { limit: 1 });
  expect(page.items.map((d) => d.wake.count)).toEqual([5]);
  expect((await due(t.reactor, { after: page.nextCursor })).items.map((d) => d.wake.count)).toEqual([4]);
  later = WAKE_MS + 1;
  await wake(t.daemon, 6);
  expect(await states(t.reactor)).toEqual([[5, "waiting"], [6, "waiting"]]);
});

test("a wake goes to every target with its number in the words, and nothing else with it", async () => {
  const t = tenant();
  await claim(t.daemon);
  await target(t.daemon, { ...local("phone"), text: "{count} 件事等你，{count}" });
  await target(t.daemon, { device: 2, ...local("tablet") });
  start(t.reactor);
  await wake(t.daemon, 3);
  await settled(t.reactor, 3, "sent");
  expect(got.sort()).toEqual(["phone: 3 件事等你，3", "tablet: 3 件事等你"]);
  const all = JSON.stringify(requests.map((r) => [r.url, [...r.headers]]));
  for (const secret of [ONE, ONE.slice(0, 6), t.reactor, t.id]) expect(all).not.toContain(secret);
  // That nothing waits any more makes no phone ring. It is done all the same.
  await wake(t.daemon, 0);
  await settled(t.reactor, 0, "sent");
  expect(got.length).toBe(2);
  // With nobody to wake it is done as well.
  await claim(t.daemon, TWO);
  await wake(t.daemon, 7, TWO);
  await settled(t.reactor, 7, "sent");
  expect(got.length).toBe(2);
});

test("a no is not asked twice; one that cannot just now is, and those that took it are left alone", async () => {
  const t = tenant();
  await claim(t.daemon);
  await target(t.daemon, local("well"));
  await target(t.daemon, { device: 2, ...local("gone") });
  answers = { gone: 403 };
  start(t.reactor);
  await wake(t.daemon, 1);
  await settled(t.reactor, 1, "failed");
  await Bun.sleep(50);
  expect(got.sort()).toEqual(["gone: 1 件事等你", "well: 1 件事等你"]);
  // Nor is it followed to another address.
  answers = { gone: 302 };
  await wake(t.daemon, 2);
  await settled(t.reactor, 2, "failed");
  expect(got.some((g) => g.startsWith("elsewhere"))).toBe(false);

  got.length = 0;
  answers = { gone: 503 };
  await wake(t.daemon, 3);
  await until(() => got.filter((g) => g.startsWith("gone")).length > 2);
  expect(await states(t.reactor)).toContainEqual([3, "waiting"]);
  answers = {};
  await settled(t.reactor, 3, "sent");
  expect(got.filter((g) => g.startsWith("well"))).toEqual(["well: 3 件事等你"]);
  // Who reads the log cannot read along.
  expect(lines.join("\n")).toContain("answers 503");
  expect(lines.join("\n")).not.toMatch(/gone|well/);
});

test("one that is asked too often is asked again, after as long as it says, and no longer than the longest", async () => {
  const t = tenant();
  await claim(t.daemon);
  await target(t.daemon, local("phone"));
  answers = { phone: 429 };
  // By itself it would be at once.
  retry = "1";
  start(t.reactor, { retry: [5, 60_000] });
  await wake(t.daemon, 1);
  await until(() => got.length === 1);
  answers = {};
  await Bun.sleep(300);
  expect([got.length, await states(t.reactor)]).toEqual([1, [[1, "waiting"]]]);
  await settled(t.reactor, 1, "sent");
  expect(got).toEqual(["phone: 1 件事等你", "phone: 1 件事等你"]);
  await push!.stop();

  // An hour is not waited for, and without a word it is as with a 5xx: in the end it failed.
  for (const [count, said] of [[2, "3600"], [3, null]] as const) {
    [answers, retry, got.length] = [{ phone: 429 }, said, 0];
    start(t.reactor, { tries: 3 });
    await wake(t.daemon, count);
    await settled(t.reactor, count, "failed");
    expect(got.length).toBe(3);
    await push!.stop();
  }
});

test("how long to wait is said in seconds or as a date", () => {
  const now = Date.parse("2026-01-01T00:00:00Z");
  expect([null, "", "soon", "0", " 7 ", "Thu, 01 Jan 2026 00:00:30 GMT", "Wed, 31 Dec 2025 23:00:00 GMT"].map((s) => retryAfter(s, now))).toEqual([undefined, undefined, undefined, 0, 7000, 30_000, 0]);
});

test("it is not tried for ever", async () => {
  const t = tenant();
  await claim(t.daemon);
  await target(t.daemon, local("ill"));
  answers = { ill: 500 };
  start(t.reactor, { tries: 3 });
  await wake(t.daemon, 1);
  await settled(t.reactor, 1, "failed");
  expect(got.length).toBe(3);
  // Nobody there at all is the same.
  const { port } = ntfy;
  await ntfy.stop(true);
  await target(t.daemon, { address: `http://127.0.0.1:${port}/ill` });
  await wake(t.daemon, 2);
  await settled(t.reactor, 2, "failed");
  expect(lines.filter((l) => l.includes("is not reached")).length).toBe(3);
});

test("of several while it could not be sent, only the newest goes out", async () => {
  const t = tenant();
  await claim(t.daemon);
  await target(t.daemon, local("phone"));
  answers = { phone: 500 };
  start(t.reactor);
  await wake(t.daemon, 1);
  await until(() => got.length > 1);
  await push!.stop();
  await wake(t.daemon, 2);
  await wake(t.daemon, 3);
  got.length = 0;
  answers = {};
  start(t.reactor);
  await settled(t.reactor, 3, "sent");
  expect(got).toEqual(["phone: 3 件事等你"]);
  expect(await states(t.reactor)).toEqual([[3, "sent"]]);
});

test("started again it sends nothing that is marked; without the center it waits, and says so once", async () => {
  const t = tenant();
  await claim(t.daemon);
  await target(t.daemon, local("phone"));
  start(t.reactor);
  await wake(t.daemon, 1);
  await settled(t.reactor, 1, "sent");
  await push!.stop();
  start(t.reactor);
  await Bun.sleep(50);
  expect(got.length).toBe(1);

  const port = Number(new URL(core.url).port);
  await core.stop();
  await until(() => lines.length > 0);
  await Bun.sleep(50);
  expect(lines.length).toBeLessThanOrEqual(2);
  core = serveCore({ store, port, hostname: "127.0.0.1" });
  await until(() => lines.at(-1) === "the center answers again");
  await wake(t.daemon, 2);
  await settled(t.reactor, 2, "sent");
  expect(got.length).toBe(2);
});

test("what was sent and could not be marked is only marked later", async () => {
  const t = tenant();
  await claim(t.daemon);
  await target(t.daemon, local("phone"));
  const { markWake } = store;
  let tried = 0;
  store.markWake = () => {
    tried++;
    throw new Error("the disk is full");
  };
  start(t.reactor);
  await wake(t.daemon, 1);
  await until(() => tried > 2);
  store.markWake = markWake;
  await settled(t.reactor, 1, "sent");
  expect(got).toEqual(["phone: 1 件事等你"]);
});

test("it is alive while it goes on asking, answered or not", async () => {
  let hang = false;
  const center = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => (hang ? new Promise<Response>(() => {}) : new Response("no", { status: 500 })) });
  const p = startPush({ url: `http://127.0.0.1:${center.port}`, token: "x", pollMs: 5, waitMs: 1000, lateMs: 200 });
  push = p;
  expect(p.alive()).toBe(false);
  await until(() => p.alive());
  hang = true;
  await until(() => !p.alive());
  await center.stop(true);
});

test("by itself it asks for what it needs, sends, and stops when told", async () => {
  const run = (env: Record<string, string>) => Bun.spawn(["bun", join(import.meta.dir, "../src/push.ts")], { env: { PATH: process.env.PATH!, ...env }, stdout: "pipe", stderr: "pipe" });
  const said = async (env: Record<string, string>) => {
    const p = run(env);
    return [await p.exited, await new Response(p.stderr).text()] as const;
  };
  const [none, half, odd] = await Promise.all([said({}), said({ CENTER_URL: core.url }), said({ CENTER_URL: core.url, CENTER_TOKEN: "x", POLL_MS: "soon" })]);
  expect([none[0], half[0], odd[0]]).toEqual([2, 2, 2]);
  expect([none[1], half[1], odd[1]]).toEqual([expect.stringContaining("CENTER_URL"), expect.stringContaining("CENTER_TOKEN"), expect.stringContaining("POLL_MS")]);
  const t = tenant();
  await claim(t.daemon);
  await target(t.daemon, local("phone"));
  await wake(t.daemon, 4);
  // A port that was free a moment ago.
  const free = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const { port } = free;
  await free.stop(true);
  const p = run({ CENTER_URL: core.url, CENTER_TOKEN: t.reactor, POLL_MS: "20", HEALTH_PORT: String(port) });
  await settled(t.reactor, 4, "sent");
  await until(() => fetch(`http://127.0.0.1:${port}/healthz`).then((r) => r.ok, () => false));
  p.kill("SIGTERM");
  expect(await p.exited).toBe(0);
  expect(await new Response(p.stdout).text()).not.toContain(t.reactor);
  expect(got).toEqual(["phone: 4 件事等你"]);
}, 20_000);
