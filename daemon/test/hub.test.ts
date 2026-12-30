// A daemon let in by a hub: a real one, and a real relay that asks it, both
// behind one address as a proxy has them.
import { afterEach, beforeEach, expect, test } from "bun:test";
import type { ServerWebSocket } from "bun";
import type { Scope } from "../../hub/src/contract.ts";
import { serveCore } from "../../hub/src/core.ts";
import { openStore } from "../../hub/src/store.ts";
import { byHub } from "../../relay/src/hub.ts";
import { serveRelay } from "../../relay/src/relay.ts";
import { bytesOf, channelOf } from "../../sealed/src/index.ts";
import { claim } from "../src/hub.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { createDevices } from "../src/devices.ts";
import { createPush, type Push } from "../src/push.ts";
import { createRelay, type Relay } from "../src/relay.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { makePlace, type Place, until } from "./place.ts";

type Joined = ServerWebSocket<{ to: WebSocket; early: (string | Uint8Array<ArrayBuffer>)[] }>;
let store: ReturnType<typeof openStore>;
let core: ReturnType<typeof serveCore>;
let server: ReturnType<typeof serveRelay>;
let proxy: ReturnType<typeof Bun.serve>;
let tenant: string;
/** What the proxy answers for the hub when it is not well. */
let ill: (() => Response | Promise<Response>) | null;
/** The keys claims came with. */
let claims: string[];
let dials: number;
/** Moves the hub's and the relay's clocks. */
let later: number;
let place: Place;
let desk: Desk | null = null;
let relay: Relay | null = null;
let push: Push | null = null;
/** What the proxy answers for `/v1/hello` in the hub's place. */
let hello: (() => Response) | null;
/** What the hub was asked for. */
let ops: string[];
const lines: string[] = [];

beforeEach(() => {
  [ill, hello, claims, dials, later, ops] = [null, null, [], 0, 0, []];
  lines.length = 0;
  const now = () => Date.now() + later;
  store = openStore(":memory:");
  tenant = store.addTenant("one", {}, 0).id;
  core = serveCore({ store, port: 0, hostname: "127.0.0.1", now });
  const { token } = store.addPrincipal({ tenant, name: "relay", kind: "service", scopes: ["relay:check"] }, 0);
  server = serveRelay({ port: 0, hostname: "127.0.0.1", now, ...byHub({ url: core.url, token, now }) });
  proxy = Bun.serve<Joined["data"]>({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req, srv) {
      const { pathname, search } = new URL(req.url);
      if (pathname === "/v1/hello") return hello ? hello() : fetch(`${core.url}${pathname}`);
      if (pathname.startsWith("/v1/ops/")) {
        ops.push(pathname.slice(8));
        if (pathname.endsWith(".claim")) claims.push(req.headers.get("idempotency-key") ?? "");
        return ill ? ill() : fetch(`${core.url}${pathname}`, { method: req.method, headers: req.headers, body: await req.text() });
      }
      dials++;
      const to = new WebSocket(`${server.url}${pathname}${search}`, { headers: { authorization: req.headers.get("authorization") ?? "" } } as never);
      to.binaryType = "arraybuffer";
      return srv.upgrade(req, { data: { to, early: [] } }) ? undefined : new Response("", { status: 400 });
    },
    websocket: {
      open(ws: Joined) {
        const { to, early } = ws.data;
        to.onopen = () => early.splice(0).forEach((m) => to.send(m));
        to.onmessage = (e) => ws.send(new Uint8Array(e.data as unknown as ArrayBuffer));
        to.onclose = (e) => ws.close(e.code >= 3000 ? e.code : 1000);
      },
      message({ data: { to, early } }: Joined, m) {
        const said = typeof m === "string" ? m : new Uint8Array(m);
        if (to.readyState === WebSocket.OPEN) to.send(said);
        else early.push(said);
      },
      close: (ws: Joined) => ws.data.to.close(),
    },
  });
  place = makePlace();
});
afterEach(async () => {
  push?.close();
  await desk?.close();
  relay?.close();
  [desk, relay, push] = [null, null, null];
  await proxy.stop(true);
  await server.stop();
  await core.stop();
  store.close();
  place.gone();
});

const principal = (name: string, scopes: Scope[] = ["relay:open"]) => store.addPrincipal({ tenant, name, kind: "daemon", scopes }, 0);
const url = () => `ws://127.0.0.1:${proxy.port}`;
function open(needs?: number) {
  relay = createRelay({ ...(needs === undefined ? {} : { needs }), home: place.dir, retry: [20, 60], beatMs: 20, log: (l) => lines.push(l) });
  push = createPush({ store: place.store.push, relay, settleMs: 10, retry: [20, 60], log: (l) => lines.push(l) });
  desk = createDesk({ host: place.host(), runtimes: createRuntimes({ list: [] }), devices: createDevices({ store: place.store.devices }), relay, push, settleMs: 5, tickMs: 60_000 });
  push.start(desk);
  relay.start(desk, () => "http://127.0.0.1:1");
}
const set = async (key: string) => expect(await desk!.command({ kind: "relay_set", url: url(), key })).toEqual({ ok: true });
const stateIs = (s: string) => until(async () => relay!.view()?.state === s, `the relay is ${s}`);
const channel = () => channelOf(bytesOf(relay!.view()!.key)!);

test("with a hub's token it claims its channel, and dials the relay with the same token", async () => {
  const home = principal("home");
  open();
  await set(home.token);
  await stateIs("open");
  // The desk tells it a moment later.
  await until(async () => (await desk!.snapshot()).relay?.state === "open", "the snapshot has it");
  expect((await desk!.snapshot()).relay).toEqual({ url: url(), key: relay!.view()!.key, by: "hub", state: "open" });
  expect(store.channel(tenant, await channel())?.principal).toBe(home.principal.id);
  // The token is in what the daemon keeps, and in nothing it says.
  expect(JSON.stringify(await desk!.snapshot()) + lines.join() + JSON.stringify(await desk!.actions())).not.toContain(home.token);
  // After a restart it is the same one's, and a claim of its own.
  await desk!.close();
  open();
  await stateIs("open");
  expect(new Set(claims.filter((k) => k)).size).toBe(2);
});

test("a channel that is another's is not dialled for, nor asked for over and over; released, it is there to be claimed", async () => {
  const [home, other] = [principal("home"), principal("other")];
  open();
  await set(home.token);
  await stateIs("open");
  await set(other.token);
  await stateIs("taken");
  const before = [claims.filter((k) => k).length, dials];
  await Bun.sleep(300);
  expect([claims.filter((k) => k).length, dials]).toEqual(before);
  expect(lines.join("\n")).toContain("its channel is another's at the hub (conflict");
  expect(store.channel(tenant, await channel())?.principal).toBe(home.principal.id);
  store.release(tenant, await channel());
  await set(other.token);
  await stateIs("open");
  expect(store.channel(tenant, await channel())?.principal).toBe(other.principal.id);
});

test("without the hub it is not reached and tries again, with the same claim, until it is there", async () => {
  ill = () => new Response("a proxy's page", { status: 502 });
  open();
  await set(principal("home").token);
  await stateIs("unreachable");
  await until(() => claims.length > 2, "it tries again");
  expect(dials).toBe(0);
  // Its agents do not mind.
  expect((await desk!.command({ kind: "owner_update", name: "Sam" })).ok).toBe(true);
  ill = null;
  await stateIs("open");
  expect(new Set(claims).size).toBe(1);
});

test("a hub that takes its time holds nobody up, and one given up on meanwhile is not dialled for", async () => {
  let answer = () => {};
  ill = () => new Promise((r) => (answer = () => r(Response.json({ channel: "late" }))));
  open();
  await set(principal("home").token);
  expect(relay!.view()!.state).toBe("connecting");
  await until(() => claims.length === 1, "it asks");
  expect(await desk!.command({ kind: "relay_off" })).toEqual({ ok: true });
  answer();
  await Bun.sleep(100);
  expect([claims.length, dials, relay!.view()]).toEqual([1, 0, undefined]);
});

test("a token the hub does not take is told, also when it is revoked while the daemon is there", async () => {
  const home = principal("home");
  open();
  await set(`pac_${"x".repeat(43)}`);
  await stateIs("key");
  expect(dials).toBe(0);
  await set(home.token);
  await stateIs("open");
  store.revoke(tenant, home.principal.id);
  later = 61_000;
  await stateIs("key");
});

test("what is not a hub's answer is no yes, and a slow one is not waited for", async () => {
  const ask = () => claim({ url: url().replace(/^ws/, "http"), token: "pac_x", waitMs: 50 }, "a".repeat(22), "once");
  for (const answer of [() => new Response("not found\n", { status: 404 }), () => new Response("<html>"), () => Response.json({ channel: "b".repeat(22) }), () => Response.redirect(core.url), () => Bun.sleep(200).then(() => new Response())]) {
    ill = answer;
    expect(await ask()).toMatchObject({ got: "unreachable" });
  }
});

test("a hub is asked first what it speaks: one too old is told, and claimed at once it is not; one from before that question is taken", async () => {
  open(3);
  hello = () => Response.json({ contract: 2 });
  await set(principal("home").token);
  await stateIs("hub_old");
  await Bun.sleep(100);
  expect([claims.length, dials]).toEqual([0, 0]);
  expect(lines.join("\n")).toContain("the hub is too old for this daemon (its contract is 2, and this daemon needs 3)");
  // Updated, it is found by itself.
  hello = () => Response.json({ contract: 4 });
  await stateIs("open");
  await desk!.close();
  // 404 is contract 1: also what a proxy says that does not know the path.
  hello = () => new Response("not found\n", { status: 404 });
  open(2);
  await stateIs("hub_old");
  await desk!.close();
  open();
  await stateIs("open");
});

test("a hub that no longer has what the daemon asks is another matter than one that is not there", async () => {
  open();
  ill = () => Response.json({ error: { code: "not_found", message: "no such operation" } }, { status: 404 });
  await set(principal("home").token);
  await stateIs("hub_new");
  expect(lines.join("\n")).toContain("this daemon is too old for the hub (not_found");
  expect(dials).toBe(0);
  ill = null;
  await stateIs("open");
  await desk!.close();
  // What is no answer of a hub's says nothing of its age.
  for (const answer of [() => new Response("<html>"), () => new Response("", { status: 502 }), () => Response.json({ contract: "2" })]) {
    hello = answer;
    open();
    await stateIs("unreachable");
    await desk!.close();
  }
});

test("a hub may have an address of its own, and is asked there and nowhere else", async () => {
  // The proxy stands for the relay alone.
  ill = () => new Response("not here", { status: 404 });
  hello = () => new Response("not here", { status: 404 });
  open();
  const home = principal("home", ["relay:open", "push:wake", "push:target"]);
  const give = (hub: string, key = home.token) => desk!.command({ kind: "relay_set", url: url(), key, hub });
  for (const wrong of ["http://hub.example.com", "hub", "ftp://hub.example.com"]) expect(await give(wrong)).toMatchObject({ ok: false, code: "invalid", field: "hub" });
  // With a relay's key there is no hub to ask.
  expect(await give(core.url, "k".repeat(40))).toMatchObject({ ok: false, code: "invalid", field: "hub" });
  expect(relay!.view()).toBeUndefined();
  expect(await give(`${core.url}/`)).toEqual({ ok: true });
  await stateIs("open");
  expect(relay!.view()).toMatchObject({ url: url(), by: "hub", hub: core.url });
  expect(store.channel(tenant, await channel())?.principal).toBe(home.principal.id);
  // Where a phone is woken goes there too.
  await desk!.command({ kind: "push_target_add", address: TOPIC, text: TEXT });
  await until(async () => (await there()).length === 1, "the target is there");
  expect(ops).toEqual([]);
  // Kept over a restart, and gone when it is set without.
  await desk!.close();
  open();
  await stateIs("open");
  expect(relay!.view()!.hub).toBe(core.url);
  await set(home.token);
  await stateIs("unreachable");
  expect(relay!.view()).not.toHaveProperty("hub");
});

const TOPIC = "https://ntfy.example.com/synthetic-topic";
const TEXT = "{count} 件事等你";
const there = async () => store.targets(tenant, await channel()).map((t) => [t.device, t.address, t.text]);

test("where the owner is woken is at the hub once it is connected, and goes with the device it was added from", async () => {
  open();
  // Without a hub it is kept, and that is all.
  expect(await desk!.command({ kind: "push_target_add", address: TOPIC, text: TEXT })).toEqual({ ok: true });
  await desk!.command({ kind: "pair_begin" });
  const paired = await desk!.pair((await desk!.snapshot()).pairing!.code, "Phone", "synthetic-key");
  const phone = desk!.who((paired as { token: string }).token)!;
  expect(await desk!.command({ kind: "push_target_add", address: `${TOPIC}-2`, text: TEXT }, phone)).toEqual({ ok: true });
  expect((await desk!.snapshot()).pushTargets).toMatchObject([{ id: 1, address: TOPIC }, { id: 2, address: `${TOPIC}-2`, device: phone }]);
  expect(ops).toEqual([]);

  await set(principal("home", ["relay:open", "push:wake", "push:target"]).token);
  await stateIs("open");
  await until(async () => (await there()).length === 2, "both are there");
  expect(await there()).toEqual([[1, TOPIC, TEXT], [2, `${TOPIC}-2`, TEXT]]);
  await until(() => ops.includes("push.wake.send"), "how many wait");

  expect(await desk!.command({ kind: "device_remove", id: phone })).toEqual({ ok: true });
  expect((await desk!.snapshot()).pushTargets.map((t) => t.id)).toEqual([1]);
  await until(async () => (await there()).length === 1, "its own is gone there too");
  // Shut out, it leaves nothing behind that nobody could tell whose it is.
  expect(await desk!.command({ kind: "push_target_add", address: `${TOPIC}-3`, text: TEXT }, phone)).toMatchObject({ ok: false, code: "not_found" });
  // The log says where, not the topic: that is what lets one read along.
  const said = (await desk!.actions()).map((a) => a.did);
  expect(said).toContainEqual({ kind: "push_target_add", server: "ntfy.example.com" });
  expect(JSON.stringify(said) + lines.join()).not.toContain("synthetic-topic");
});

test("with a relay's key no hub is asked for anything", async () => {
  const KEY = "k".repeat(40);
  const plain = serveRelay({ port: 0, hostname: "127.0.0.1", key: KEY });
  try {
    open();
    await desk!.command({ kind: "push_target_add", address: TOPIC, text: TEXT });
    expect(await desk!.command({ kind: "relay_set", url: plain.url.replace(/^http/, "ws"), key: KEY })).toEqual({ ok: true });
    await stateIs("open");
    expect(relay!.hub()).toBeNull();
    // Nor is the proxy, in a hub's place, by a key that is none of its tokens.
    await set(KEY);
    await desk!.command({ kind: "push_target_remove", id: 1 });
    await Bun.sleep(150);
    expect(ops).toEqual([]);
  } finally {
    await desk!.command({ kind: "relay_off" });
    await plain.stop();
  }
});

test("a token that may not wake anybody holds up neither the relay nor the agents", async () => {
  open();
  await desk!.command({ kind: "push_target_add", address: TOPIC, text: TEXT });
  await set(principal("home").token);
  await stateIs("open");
  await until(() => ops.filter((o) => o === "push.target.list").length > 2, "it tries again");
  expect((await desk!.command({ kind: "owner_update", name: "Sam" })).ok).toBe(true);
  expect(relay!.view()!.state).toBe("open");
  expect(lines.filter((l) => l.includes("the hub did not take it (forbidden"))).toHaveLength(1);
  await until(async () => (await desk!.snapshot()).pushRefused, "the app is told");
  // Another token, that may; the channel was the one before's.
  store.release(tenant, await channel());
  await set(principal("again", ["relay:open", "push:wake", "push:target"]).token);
  await until(async () => (await there()).length === 1, "the target is there");
  await until(async () => !("pushRefused" in (await desk!.snapshot())), "it is no longer refused");
});
