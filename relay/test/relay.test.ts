import { afterEach, expect, test } from "bun:test";
import { connect } from "node:net";
import { CODE, codeOf, frame, KIND, unframe } from "../src/frames.ts";
import { type RelayOptions, serveRelay } from "../src/relay.ts";

const KEY = "k".repeat(32);
const [ONE, TWO] = ["a".repeat(22), "b".repeat(22)];
let relay: ReturnType<typeof serveRelay> | null = null;
const lines: string[] = [];
const start = (o: Partial<RelayOptions> = {}) => (relay = serveRelay({ port: 0, hostname: "127.0.0.1", key: KEY, log: (l) => lines.push(l), ...o }));
afterEach(async () => {
  await relay?.stop();
  relay = null;
  lines.length = 0;
});

interface Dialed {
  ws: WebSocket;
  got: Uint8Array[];
  code(): Promise<number>;
  opened: Promise<void>;
}
function dial(path: string, headers: Record<string, string> = {}): Dialed {
  const ws = new WebSocket(`${relay!.url}${path}`, { headers } as never);
  ws.binaryType = "arraybuffer";
  const got: Uint8Array[] = [];
  let closed: (code: number) => void;
  const code = new Promise<number>((r) => (closed = r));
  ws.onmessage = (e) => got.push(new Uint8Array(e.data as ArrayBuffer));
  ws.onclose = (e) => closed(e.code);
  return { ws, got, code: () => code, opened: new Promise((r) => (ws.onopen = () => r())) };
}
const daemon = async (channel = ONE, key = KEY) => {
  const d = dial(`/v1/daemon?channel=${channel}`, { authorization: `Bearer ${key}` });
  await d.opened;
  return d;
};
const app = async (channel = ONE) => {
  const a = dial(`/v1/app?channel=${channel}`);
  await a.opened;
  return a;
};
const until = async (f: () => unknown) => {
  for (let i = 0; i < 300 && !f(); i++) await Bun.sleep(5);
  if (!f()) throw new Error("timed out");
};
const text = (b: Uint8Array) => new TextDecoder().decode(b);
const bytes = (t: string) => new TextEncoder().encode(t);

test("what an app says comes to its daemon with its number, and back to it alone", async () => {
  start();
  const d = await daemon();
  const [a, b] = [await app(), await app()];
  await until(() => d.got.length === 2);
  expect(d.got.map((m) => unframe(m))).toMatchObject([{ kind: KIND.open, conn: 1 }, { kind: KIND.open, conn: 2 }]);
  b.ws.send(bytes("from b"));
  await until(() => d.got.length === 3);
  const f = unframe(d.got[2]!)!;
  expect([f.kind, f.conn, text(f.body)]).toEqual([KIND.data, 2, "from b"]);
  d.ws.send(frame(KIND.data, 2, bytes("to b")));
  await until(() => b.got.length);
  expect(text(b.got[0]!)).toBe("to b");
  expect(a.got).toEqual([]);
  // It leaves, and is let go of.
  a.ws.close();
  await until(() => d.got.length === 4);
  expect(unframe(d.got[3]!)).toMatchObject({ kind: KIND.close, conn: 1 });
  d.ws.send(frame(KIND.close, 2, new Uint8Array([CODE.refused >> 8, CODE.refused & 255])));
  expect(await b.code()).toBe(CODE.refused);
  d.ws.send(frame(KIND.beat, 0));
  await until(() => unframe(d.got.at(-1)!)!.kind === KIND.beat);
});

test("channels do not hear each other, and a daemon cannot speak to another's app", async () => {
  start();
  const [one, two] = [await daemon(ONE), await daemon(TWO)];
  const a = await app(ONE);
  await until(() => one.got.length);
  two.ws.send(frame(KIND.data, 1, bytes("x")));
  two.ws.send(frame(KIND.beat, 0));
  await until(() => two.got.length);
  expect(a.got).toEqual([]);
  expect(two.got.length).toBe(1);
});

test("only who has the key opens a channel; with nobody there an app is told so", async () => {
  start();
  expect(await (await daemon(ONE, "w".repeat(32))).code()).toBe(CODE.key);
  const none = dial(`/v1/daemon?channel=${ONE}`);
  expect(await none.code()).toBe(CODE.key);
  expect(await (await app()).code()).toBe(CODE.away);
  expect(() => serveRelay({ port: 0, key: "short" })).toThrow("32 characters");
});

test("when the daemon goes its apps go, and the one that comes back takes its place", async () => {
  start();
  const first = await daemon();
  const a = await app();
  const again = await daemon();
  expect(await first.code()).toBe(CODE.replaced);
  expect(await a.code()).toBe(CODE.away);
  const b = await app();
  await until(() => again.got.length);
  again.ws.close();
  expect(await b.code()).toBe(CODE.away);
  // Whole numbers are not in the log: they let one knock.
  expect(lines.join("\n")).toContain("aaaaaa: open");
  expect(lines.join("\n")).not.toContain(ONE);
});

test("too many apps, too much at once and too often are turned away", async () => {
  start({ limits: { apps: 1, perMinute: 6 } });
  const d = await daemon();
  const a = await app();
  expect(await (await app()).code()).toBe(CODE.busy);
  a.ws.send(new Uint8Array(70_000));
  await a.code();
  const b = await app();
  await until(() => d.got.length >= 3);
  b.ws.close();
  await app();
  const res = () => fetch(`${relay!.url.replace("ws", "http")}/v1/app?channel=${ONE}`);
  expect((await res()).status).toBe(426);
  expect((await res()).status).toBe(429);
});

test("behind a proxy it is the caller who calls too often, not the proxy", async () => {
  start({ proxied: true, limits: { perMinute: 1 } });
  const res = (from: string) => fetch(`${relay!.url.replace("ws", "http")}/v1/app?channel=${ONE}`, { headers: { "x-forwarded-for": from } }).then((r) => r.status);
  // What a caller writes itself stands before what the proxy adds.
  expect([await res("192.0.2.1"), await res("192.0.2.2"), await res("192.0.2.9, 192.0.2.1")]).toEqual([426, 426, 429]);
});

test("a web page, a bad channel and other paths get nothing", async () => {
  start();
  const get = (path: string, headers = {}) => fetch(`${relay!.url.replace("ws", "http")}${path}`, { headers }).then((r) => r.status);
  expect([await get("/health"), await get("/v1/app?channel=x"), await get("/v1/other"), await get(`/v1/app?channel=${ONE}`, { origin: "https://example.com" })]).toEqual([200, 400, 404, 403]);
});

test("one that does not take what it is sent is cut off, and its daemon told", async () => {
  start({ limits: { waiting: 1024 * 1024 } });
  const d = await daemon();
  const a = connect(Number(new URL(relay!.url).port), "127.0.0.1");
  a.on("error", () => {});
  a.write(`GET /v1/app?channel=${ONE} HTTP/1.1\r\nHost: relay\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${btoa("0123456789abcdef")}\r\n\r\n`);
  // It is in, and reads no more: what the system holds for it is soon full.
  a.pause();
  await until(() => d.got.length);
  for (let i = 0; i < 400; i++) d.ws.send(frame(KIND.data, 1, new Uint8Array(65_000)));
  await until(() => d.got.length === 2);
  expect(unframe(d.got[1]!)).toMatchObject({ kind: KIND.close, conn: 1 });
  a.destroy();
  expect(codeOf(new Uint8Array())).toBe(1000);
});

test("by itself it asks for a key, and stops when told", async () => {
  const run = (env: Record<string, string>) => Bun.spawn(["bun", `${import.meta.dir}/../src/main.ts`], { env: { PATH: process.env.PATH!, ...env }, stdout: "pipe", stderr: "pipe" });
  const none = run({});
  expect(await none.exited).toBe(2);
  expect(await new Response(none.stderr).text()).toMatch(/RELAY_KEY is missing.*One to use: [\w-]{43}/);
  const p = run({ RELAY_KEY: KEY, PORT: "0", HOST: "127.0.0.1" });
  const { value } = await p.stdout.getReader().read();
  const port = /on port (\d+)/.exec(new TextDecoder().decode(value))![1];
  expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
  p.kill("SIGTERM");
  expect(await p.exited).toBe(0);
});
