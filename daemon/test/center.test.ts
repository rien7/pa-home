// A daemon let in by a center: a real one, and a real relay that asks it, both
// behind one address as a proxy has them.
import { afterEach, beforeEach, expect, test } from "bun:test";
import type { ServerWebSocket } from "bun";
import { serveCore } from "../../center/src/core.ts";
import { openStore } from "../../center/src/store.ts";
import { byCenter } from "../../relay/src/center.ts";
import { serveRelay } from "../../relay/src/relay.ts";
import { bytesOf, channelOf } from "../../sealed/src/index.ts";
import { claim } from "../src/center.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { createDevices } from "../src/devices.ts";
import { createRelay, type Relay } from "../src/relay.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { makePlace, type Place, until } from "./place.ts";

type Joined = ServerWebSocket<{ to: WebSocket; early: (string | Uint8Array<ArrayBuffer>)[] }>;
let store: ReturnType<typeof openStore>;
let core: ReturnType<typeof serveCore>;
let hub: ReturnType<typeof serveRelay>;
let proxy: ReturnType<typeof Bun.serve>;
let tenant: string;
/** What the proxy answers for the center when it is not well. */
let ill: (() => Response | Promise<Response>) | null;
/** The keys claims came with. */
let claims: string[];
let dials: number;
/** Moves the center's and the relay's clocks. */
let later: number;
let place: Place;
let desk: Desk | null = null;
let relay: Relay | null = null;
const lines: string[] = [];

beforeEach(() => {
  [ill, claims, dials, later] = [null, [], 0, 0];
  lines.length = 0;
  const now = () => Date.now() + later;
  store = openStore(":memory:");
  tenant = store.addTenant("one", {}, 0).id;
  core = serveCore({ store, port: 0, hostname: "127.0.0.1", now });
  const { token } = store.addPrincipal({ tenant, name: "relay", kind: "service", scopes: ["relay:check"] }, 0);
  hub = serveRelay({ port: 0, hostname: "127.0.0.1", now, ...byCenter({ url: core.url, token, now }) });
  proxy = Bun.serve<Joined["data"]>({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req, srv) {
      const { pathname, search } = new URL(req.url);
      if (pathname.startsWith("/v1/ops/")) {
        claims.push(req.headers.get("idempotency-key") ?? "");
        return ill ? ill() : fetch(`${core.url}${pathname}`, { method: req.method, headers: req.headers, body: await req.text() });
      }
      dials++;
      const to = new WebSocket(`${hub.url}${pathname}${search}`, { headers: { authorization: req.headers.get("authorization") ?? "" } } as never);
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
  await desk?.close();
  relay?.close();
  [desk, relay] = [null, null];
  await proxy.stop(true);
  await hub.stop();
  await core.stop();
  store.close();
  place.gone();
});

const principal = (name: string) => store.addPrincipal({ tenant, name, kind: "daemon", scopes: ["relay:open"] }, 0);
const url = () => `ws://127.0.0.1:${proxy.port}`;
function open() {
  relay = createRelay({ home: place.dir, retry: [20, 60], beatMs: 20, log: (l) => lines.push(l) });
  desk = createDesk({ host: place.host(), runtimes: createRuntimes({ list: [] }), devices: createDevices({ store: place.store.devices }), relay, settleMs: 5, tickMs: 60_000 });
  relay.start(desk, () => "http://127.0.0.1:1");
}
const set = async (key: string) => expect(await desk!.command({ kind: "relay_set", url: url(), key })).toEqual({ ok: true });
const stateIs = (s: string) => until(async () => relay!.view()?.state === s, `the relay is ${s}`);
const channel = () => channelOf(bytesOf(relay!.view()!.key)!);

test("with a center's token it claims its channel, and dials the relay with the same token", async () => {
  const home = principal("home");
  open();
  await set(home.token);
  await stateIs("open");
  expect((await desk!.snapshot()).relay).toEqual({ url: url(), key: relay!.view()!.key, by: "center", state: "open" });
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
  expect(lines.join("\n")).toContain("its channel is another's at the center (conflict");
  expect(store.channel(tenant, await channel())?.principal).toBe(home.principal.id);
  store.release(tenant, await channel());
  await set(other.token);
  await stateIs("open");
  expect(store.channel(tenant, await channel())?.principal).toBe(other.principal.id);
});

test("without the center it is not reached and tries again, with the same claim, until it is there", async () => {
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

test("a center that takes its time holds nobody up, and one given up on meanwhile is not dialled for", async () => {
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

test("a token the center does not take is told, also when it is revoked while the daemon is there", async () => {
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

test("what is not a center's answer is no yes, and a slow one is not waited for", async () => {
  const ask = () => claim({ relay: url(), token: "pac_x", waitMs: 50 }, "a".repeat(22), "once");
  for (const answer of [() => new Response("not found\n", { status: 404 }), () => new Response("<html>"), () => Response.json({ channel: "b".repeat(22) }), () => Response.redirect(core.url), () => Bun.sleep(200).then(() => new Response())]) {
    ill = answer;
    expect(await ask()).toMatchObject({ got: "unreachable" });
  }
});
