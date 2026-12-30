// Codes and the devices they let in: over the API as a device uses it.
import { afterEach, describe, expect, test } from "bun:test";
import type { Command, Paired, Snapshot } from "../../protocol/src/index.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { CODE_MS, createDevices } from "../src/devices.ts";
import { createPush } from "../src/push.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { serveDesk } from "../src/server.ts";
import { makePlace, type Place, until } from "./place.ts";

const runtimes = createRuntimes({ list: [] });
let place: Place | null = null;
let desk: Desk | null = null;
let served: ReturnType<typeof serveDesk> | null = null;
let clock = 0;

async function open() {
  place ??= makePlace();
  const now = () => Date.now() + clock;
  desk = createDesk({ host: place.host(), runtimes, devices: createDevices({ store: place.store.devices, now }), push: createPush({ store: place.store.push, relay: { center: () => null, on: () => () => {} } }), settleMs: 10, tickMs: 60_000, now });
  served = serveDesk(desk, runtimes, { port: 0, token: "right" });
}
async function shut() {
  served?.stop();
  served = null;
  await desk?.close();
  desk = null;
}
afterEach(async () => {
  await shut();
  place?.gone();
  place = null;
  clock = 0;
});

const call = (path: string, token: string | null, init: RequestInit = {}) => fetch(`${served!.url}${path}`, { ...init, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.headers as Record<string, string>) } });
const send = async (c: Command, token = "right") => (await call("/command", token, { method: "POST", body: JSON.stringify(c) })).json();
const pair = async (code: string, name = "Laptop") => (await (await call("/pair", null, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name }) })).json()) as Paired;
const begin = async () => {
  await send({ kind: "pair_begin" });
  return (await desk!.snapshot()).pairing!.code;
};
const letIn = async (name?: string) => {
  const r = await pair(await begin(), name);
  if (!r.ok) throw new Error(r.code);
  return r.token;
};

test("a code lets one device in, with a token of its own that does what the app's does", async () => {
  await open();
  const code = await begin();
  expect(code).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  const r = await pair(` ${code.toLowerCase().replace("-", " ")} `, "  My\n laptop ");
  expect(r.ok).toBe(true);
  const token = (r as { token: string }).token;
  expect(token).not.toBe("right");
  expect((await call("/hello", token)).status).toBe(200);
  const s = (await (await call("/snapshot", token)).json()) as Snapshot;
  expect(s.devices).toMatchObject([{ name: "My laptop" }]);
  expect(s.pairing).toBeUndefined();
  expect(await send({ kind: "owner_update", name: "Sam" }, token)).toEqual({ ok: true });
  // Once.
  expect(await pair(code)).toEqual({ ok: false, code: "expired" });
  // What is kept does not hold the token.
  expect(JSON.stringify(s)).not.toContain(token);
  expect((await desk!.actions()).map((a) => a.did)).toContainEqual({ kind: "device_add", device: "My laptop" });
});

describe("a code is no longer good", () => {
  test("after ten minutes", async () => {
    await open();
    const code = await begin();
    clock = CODE_MS + 1000;
    expect(await pair(code)).toEqual({ ok: false, code: "expired" });
  });
  test("after five wrong ones", async () => {
    await open();
    const code = await begin();
    for (let i = 0; i < 4; i++) expect(await pair("AAAA-AAAA")).toEqual({ ok: false, code: "invalid" });
    expect(await pair("AAAA-AAAA")).toEqual({ ok: false, code: "expired" });
    expect(await pair(code)).toEqual({ ok: false, code: "expired" });
  });
  test("when there is a newer one, or it was taken back", async () => {
    await open();
    const first = await begin();
    const second = await begin();
    expect(await pair(first)).toEqual({ ok: false, code: "invalid" });
    await send({ kind: "pair_cancel" });
    expect(await pair(second)).toEqual({ ok: false, code: "expired" });
  });
});

test("a web page cannot try codes", async () => {
  await open();
  const code = await begin();
  const body = JSON.stringify({ code, name: "page" });
  for (const headers of [{ "content-type": "text/plain" }, { "content-type": "application/json", origin: "https://example.com" }] as Record<string, string>[]) expect((await call("/pair", null, { method: "POST", headers, body })).status).toBe(403);
  expect((await desk!.snapshot()).devices).toEqual([]);
  expect((await pair(code)).ok).toBe(true);
});

test("a device shut out is out at once, and the others are not", async () => {
  await open();
  const lost = await letIn("Lost");
  const kept = await letIn("Kept");
  const ws = new WebSocket(`${served!.url.replace("http", "ws")}/events`, { headers: { authorization: `Bearer ${lost}` } } as never);
  let closed = 0;
  let heard = 0;
  ws.onmessage = () => heard++;
  ws.onclose = (e) => (closed = e.code);
  await until(() => heard, "a snapshot");
  const id = (await desk!.snapshot()).devices.find((d) => d.name === "Lost")!.id;
  expect(await send({ kind: "device_remove", id })).toEqual({ ok: true });
  await until(() => closed, "the socket's end");
  expect(closed).toBe(1008);
  expect((await call("/snapshot", lost)).status).toBe(401);
  expect((await call("/snapshot", kept)).status).toBe(200);
  expect((await desk!.actions())[0]!.did).toEqual({ kind: "device_remove", device: "Lost" });
  expect(await send({ kind: "device_remove", id })).toMatchObject({ ok: false, code: "not_found" });
});

test("a device is known after a restart, a code is not", async () => {
  await open();
  const token = await letIn();
  const code = await begin();
  await shut();
  await open();
  expect((await call("/snapshot", token)).status).toBe(200);
  expect((await desk!.snapshot()).devices[0]!.lastAt).toBeGreaterThan(0);
  expect(await pair(code)).toEqual({ ok: false, code: "expired" });
});

test("where a device has the owner woken is known to be its own, and is kept when it is let in again", async () => {
  await open();
  const token = await letIn("Phone");
  const add = (topic: string, by?: string) => send({ kind: "push_target_add", address: `https://ntfy.example.com/${topic}`, text: "{count}" }, by);
  expect([await add("of-the-app"), await add("of-the-phone", token)]).toEqual([{ ok: true }, { ok: true }]);
  const targets = async () => (await desk!.snapshot()).pushTargets.map((t) => [t.address.split("/").at(-1), t.device]);
  const id = (await desk!.snapshot()).devices[0]!.id;
  expect(await targets()).toEqual([["of-the-app", undefined], ["of-the-phone", id]]);

  // One that comes through a relay is known by its key.
  const again = async () => {
    const r = await desk!.pair(await begin(), "Tablet", "synthetic-key");
    return desk!.who((r as { token: string }).token)!;
  };
  const first = await again();
  await desk!.command({ kind: "push_target_add", address: "https://ntfy.example.com/of-the-tablet", text: "{count}" }, first);
  const second = await again();
  expect(second).not.toBe(first);
  expect((await targets())[2]).toEqual(["of-the-tablet", second]);
  await send({ kind: "device_remove", id: second });
  await send({ kind: "device_remove", id });
  expect(await targets()).toEqual([["of-the-app", undefined]]);
});
