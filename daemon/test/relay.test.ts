// Being reached through a relay: a real one, and an app's end of the sealed
// channel as the app has it.
import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Command, Paired, Snapshot } from "../../protocol/src/index.ts";
import { type Bytes, CODE } from "../../relay/src/frames.ts";
import { serveRelay } from "../../relay/src/relay.ts";
import { type Answered, bytesOf, call, type Caller, channelOf, type KeyPair, newKey, openKey, type Pipe } from "../../sealed/src/index.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { createDevices } from "../src/devices.ts";
import { createRelay, type Relay } from "../src/relay.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { serveDesk } from "../src/server.ts";
import { makePlace, type Place, until } from "./place.ts";

const KEY = "synthetic-relay-key-0123456789abcdef";
const runtimes = createRuntimes({ list: [] });
let place: Place | null = null;
let desk: Desk | null = null;
let relay: Relay | null = null;
let served: ReturnType<typeof serveDesk> | null = null;
let server: ReturnType<typeof serveRelay> | null = null;
const callers: Caller[] = [];
const lines: string[] = [];

const openServer = (port = 0) => (server = serveRelay({ port, hostname: "127.0.0.1", key: KEY }));
async function open(beatMs?: number) {
  place ??= makePlace();
  relay = createRelay({ home: place.dir, retry: [20, 60], log: (l) => lines.push(l), ...(beatMs ? { beatMs } : {}) });
  desk = createDesk({ host: place.host(), runtimes, devices: createDevices({ store: place.store.devices }), relay, settleMs: 5, tickMs: 60_000 });
  served = serveDesk(desk, runtimes, { port: 0, token: "right" });
  relay.start(desk, () => served!.url);
}
async function shut() {
  for (const c of callers.splice(0)) c.close();
  served?.stop();
  await desk?.close();
  [served, desk, relay] = [null, null, null];
}
afterEach(async () => {
  await shut();
  await server?.stop();
  server = null;
  place?.gone();
  place = null;
  lines.length = 0;
});

const view = async () => (await desk!.snapshot()).relay;
const stateIs = (s: string) => until(async () => relay!.view()?.state === s, `the relay is ${s}`);
const set = async (url = server!.url, key = KEY) => {
  expect(await desk!.command({ kind: "relay_set", url, key })).toEqual({ ok: true });
};
const codes: number[] = [];
/** An app's connection, as `app/data/relay.ts` makes it. */
async function dial(self: KeyPair, peer = bytesOf(relay!.view()!.key)!): Promise<Caller> {
  const channel = await channelOf(peer);
  const ws = new WebSocket(`${server!.url}/v1/app?channel=${channel}`);
  ws.binaryType = "arraybuffer";
  const got: (Bytes | null)[] = [];
  let wake = () => {};
  ws.onmessage = (e) => (got.push(new Uint8Array(e.data as unknown as ArrayBuffer)), wake());
  ws.onclose = (e) => (codes.push(e.code), got.push(null), wake());
  await new Promise((r) => (ws.onopen = r));
  const pipe: Pipe = {
    write: (m) => void (ws.readyState === 1 && ws.send(m)),
    async read() {
      while (!got.length) await new Promise<void>((r) => (wake = r));
      return got.shift()!;
    },
    close: () => ws.close(),
  };
  const c = await call(pipe, { self, peer, channel });
  callers.push(c);
  return c;
}
const body = <T>(r: Answered) => JSON.parse(new TextDecoder().decode(r.body)) as T;
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)) as Bytes;
const pair = async (c: Caller, code: string, name = "Laptop") => body<Paired>(await c.ask({ method: "POST", path: "/pair", headers: { "content-type": "application/json" }, body: bytes({ code, name }) }));
const begin = async () => {
  await desk!.command({ kind: "pair_begin" });
  return (await desk!.snapshot()).pairing!.code;
};
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const letIn = async (name?: string) => {
  const self = await openKey(await newKey());
  const code = await begin();
  const c = await dial(self);
  const r = await pair(c, code, name);
  if (!r.ok) throw new Error(r.code);
  return { self, c, token: r.token };
};

test("a device gets in with a code, and uses the API as it is", async () => {
  openServer();
  await open();
  await set();
  await stateIs("open");
  const { c, token } = await letIn(" My laptop ");
  expect((await c.ask({ method: "GET", path: "/hello", headers: bearer(token) })).status).toBe(200);
  const s = body<Snapshot>(await c.ask({ method: "GET", path: "/snapshot", headers: bearer(token) }));
  expect(s.devices).toMatchObject([{ name: "My laptop", relay: true }]);
  expect(s.relay).toEqual({ url: server!.url, key: relay!.view()!.key, by: "key", state: "open" });
  const r = await c.ask({ method: "POST", path: "/command", headers: bearer(token), body: bytes({ kind: "owner_update", name: "Sam" } satisfies Command) });
  expect(body<unknown>(r)).toEqual({ ok: true });
  const events = await c.follow({ method: "GET", path: "/events", headers: bearer(token) });
  expect((JSON.parse((await events.read())!) as { snapshot: Snapshot }).snapshot.owner.name).toBe("Sam");
  await desk!.command({ kind: "owner_update", name: "Kim" });
  expect((JSON.parse((await events.read())!) as { snapshot: Snapshot }).snapshot.owner.name).toBe("Kim");
  // The relay's key is in what the daemon keeps, and in nothing it says.
  expect(JSON.stringify(s) + lines.join() + JSON.stringify(await desk!.actions())).not.toContain(KEY);
  expect((await desk!.actions()).map((a) => a.did)).toContainEqual({ kind: "relay_set", relay: new URL(server!.url).host });
});

test("who is no device gets nothing: not with no code open, not past the code, not with another's token", async () => {
  openServer();
  await open();
  await set();
  await stateIs("open");
  const stranger = await openKey(await newKey());
  await expect(dial(stranger)).rejects.toThrow("nobody answered");
  expect(codes.at(-1)).toBe(CODE.refused);
  const { token, c } = await letIn();
  const code = await begin();
  const s = await dial(stranger);
  for (const headers of [{}, bearer("right"), bearer(token)]) {
    expect((await s.ask({ method: "GET", path: "/snapshot", headers })).status).toBe(401);
    await expect(s.follow({ method: "GET", path: "/events", headers })).rejects.toMatchObject({ status: 401 });
  }
  expect(await pair(s, "AAAA-AAAA")).toEqual({ ok: false, code: "invalid" });
  // The token of the app on this machine is for this machine, whoever brings it.
  expect((await c.ask({ method: "GET", path: "/snapshot", headers: bearer("right") })).status).toBe(401);
  for (const path of ["http://example.com/", "//example.com/snapshot", "/signed-in?state=x", "/\\example.com"]) expect((await c.ask({ method: "GET", path, headers: bearer(token) })).status).toBe(401);
  expect((await pair(s, code)).ok).toBe(true);
  // More than a code is not taken from one that has not been let in.
  await begin();
  const other = await dial(await openKey(await newKey()));
  await expect(other.ask({ method: "POST", path: "/pair", body: new Uint8Array(5000) as Bytes })).rejects.toThrow();
});

test("a device shut out is cut off at once and not met again; the others stay", async () => {
  openServer();
  await open();
  await set();
  await stateIs("open");
  const lost = await letIn("Lost");
  const kept = await letIn("Kept");
  const id = (await desk!.snapshot()).devices.find((d) => d.name === "Lost")!.id;
  expect(await desk!.command({ kind: "device_remove", id })).toEqual({ ok: true });
  await until(() => lost.c.over(), "it is cut off");
  await expect(dial(lost.self)).rejects.toThrow("nobody answered");
  expect((await kept.c.ask({ method: "GET", path: "/hello", headers: bearer(kept.token) })).status).toBe(200);
});

test("let in again it is one device, and its older token is no longer good", async () => {
  openServer();
  await open();
  await set();
  await stateIs("open");
  const { self, token } = await letIn("One");
  const code = await begin();
  const c = await dial(self);
  const r = await pair(c, code, "Again");
  expect(r.ok).toBe(true);
  expect((await desk!.snapshot()).devices.map((d) => d.name)).toEqual(["Again"]);
  expect((await c.ask({ method: "GET", path: "/hello", headers: bearer((r as { token: string }).token) })).status).toBe(200);
  expect((await c.ask({ method: "GET", path: "/hello", headers: bearer(token) })).status).toBe(401);
});

test("the same daemon after a restart, also when the relay was gone for a while", async () => {
  const { url } = openServer();
  const port = Number(new URL(url).port);
  await open();
  await set();
  await stateIs("open");
  const { self, token } = await letIn();
  const { key } = relay!.view()!;
  await shut();
  expect(statSync(join(place!.dir, "relay.json")).mode & 0o777).toBe(0o600);
  await server!.stop();
  await open();
  await stateIs("unreachable");
  openServer(port);
  await stateIs("open");
  expect(relay!.view()!.key).toBe(key);
  expect((await (await dial(self)).ask({ method: "GET", path: "/hello", headers: bearer(token) })).status).toBe(200);
});

test("a relay that is silent is left and dialled again", async () => {
  const seen: number[] = [];
  const mute = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req, s) => (s.upgrade(req) ? undefined : new Response()), websocket: { open: () => void seen.push(1), message() {} } });
  try {
    await open(20);
    await set(`ws://127.0.0.1:${mute.port}`);
    await until(() => seen.length > 1, "a second try");
    expect(relay!.view()!.state).toBe("unreachable");
  } finally {
    await mute.stop(true);
  }
});

test("a wrong key, a wrong address and no relay are told apart; taken off, nobody is there", async () => {
  openServer();
  await open();
  expect(await view()).toBeUndefined();
  expect(await desk!.command({ kind: "relay_set", url: "ws://relay.example.com", key: KEY })).toMatchObject({ ok: false, code: "invalid", field: "url" });
  expect(await desk!.command({ kind: "relay_set", url: server!.url, key: "short" })).toMatchObject({ ok: false, code: "invalid", field: "key" });
  expect(await desk!.command({ kind: "relay_off" })).toMatchObject({ ok: false, code: "not_found" });
  expect(existsSync(join(place!.dir, "relay.json"))).toBe(false);
  await set(server!.url, "another-synthetic-key-0123456789");
  await stateIs("key");
  await set();
  await stateIs("open");
  const { self, c } = await letIn();
  const peer = bytesOf(relay!.view()!.key)!;
  expect(await desk!.command({ kind: "relay_off" })).toEqual({ ok: true });
  await until(() => c.over(), "its channel is over");
  expect(await view()).toBeUndefined();
  await expect(dial(self, peer)).rejects.toThrow("nobody answered");
  expect(codes.at(-1)).toBe(CODE.away);
  expect(readFileSync(join(place!.dir, "relay.json"), "utf8")).not.toContain(KEY);
});
