import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Failure, Grant, Limits } from "../../center/src/contract.ts";
import { byCenter } from "../src/center.ts";
import { CODE, frame, KIND } from "../src/frames.ts";
import { type RelayOptions, serveRelay } from "../src/relay.ts";

const [ONE, TWO, THREE] = ["a".repeat(22), "b".repeat(22), "c".repeat(22)];
const LIMITS: Limits = { daemons: 10, apps: 10, waiting: 1024 * 1024, perMinute: 100 };
const failure = (status: number, error: Failure["error"]) => Response.json({ error } satisfies Failure, { status });

/** A center in name only: who holds which channel, by `<token> <channel>`. */
let grants: Map<string, Grant>;
let asked: string[];
/** What it answers instead, when it is not well. */
let ill: (() => Response) | null;
let center: ReturnType<typeof Bun.serve>;
let relay: ReturnType<typeof serveRelay> | null = null;
let clock: number;
const lines: string[] = [];

beforeEach(() => {
  [grants, asked, ill, clock] = [new Map(), [], null, 1_000_000];
  lines.length = 0;
  center = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const op = new URL(req.url).pathname.replace("/v1/ops/", "");
      const { channel, token } = (await req.json()) as { channel: string; token?: string };
      asked.push(`${op} ${channel.slice(0, 1)}`);
      if (ill) return ill();
      if (req.headers.get("authorization") !== "Bearer the-relay") return failure(401, { code: "unauthorized", message: "no" });
      if (op === "relay.channel.seen") return Response.json({});
      const grant = grants.get(`${token} ${channel}`);
      return grant ? Response.json(grant) : failure(403, { code: "forbidden", message: "not this one" });
    },
  });
});
afterEach(async () => {
  await relay?.stop();
  relay = null;
  await center.stop(true);
});

const start = (o: Partial<RelayOptions> = {}, token = "the-relay") => {
  const log = (l: string) => void lines.push(l);
  const now = () => clock;
  return (relay = serveRelay({ port: 0, hostname: "127.0.0.1", log, now, ...byCenter({ url: `http://127.0.0.1:${center.port}/`, token, log, now, waitMs: 1000 }), ...o }));
};
const grant = (token: string, channel: string, tenant = "one", limits: Partial<Limits> = {}) => grants.set(`${token} ${channel}`, { principal: `p-${token}`, tenant, limits: { ...LIMITS, ...limits } });

async function dial(role: "daemon" | "app", channel: string, token?: string, url = relay!.url) {
  const ws = new WebSocket(`${url}/v1/${role}?channel=${channel}`, { headers: token ? { authorization: `Bearer ${token}` } : {} } as never);
  const code = new Promise<number>((r) => (ws.onclose = (e) => r(e.code)));
  const got: unknown[] = [];
  ws.onmessage = (e) => got.push(e.data);
  await Promise.race([new Promise<void>((r) => (ws.onopen = () => r())), code]);
  return { ws, got, code: () => code };
}
const until = async (f: () => unknown) => {
  for (let i = 0; i < 300 && !f(); i++) await Bun.sleep(5);
  if (!f()) throw new Error("timed out");
};
/** It is in, and was not turned away right after. */
const works = async (d: Awaited<ReturnType<typeof dial>>) => {
  const before = d.got.length;
  d.ws.send(frame(KIND.beat, 0));
  await until(() => d.got.length > before);
};
const http = (role: string, channel: string, headers: Record<string, string> = {}) => fetch(`${relay!.url.replace("ws", "http")}/v1/${role}?channel=${channel}`, { headers }).then((r) => r.status);

test("the center says who opens a channel; who may not does not push off who is there", async () => {
  start();
  grant("home", ONE);
  grant("work", TWO);
  const d = await dial("daemon", ONE, "home");
  await works(d);
  const a = await dial("app", ONE);
  await until(() => d.got.length === 2);
  // It has a channel of its own, not this one.
  expect(await (await dial("daemon", ONE, "work")).code()).toBe(CODE.key);
  expect(await (await dial("daemon", ONE, "nobody")).code()).toBe(CODE.key);
  expect(await (await dial("daemon", ONE)).code()).toBe(CODE.key);
  expect([d.ws.readyState, a.ws.readyState]).toEqual([WebSocket.OPEN, WebSocket.OPEN]);
  await works(await dial("daemon", TWO, "work"));
  // The same daemon a second time still takes the first one's place.
  await works(await dial("daemon", ONE, "home"));
  expect(await d.code()).toBe(CODE.replaced);
  expect(lines.join("\n")).not.toContain(ONE);
});

test("a yes holds for a minute; a no is asked again", async () => {
  start();
  const checks = () => asked.filter((x) => x === "relay.channel.check a").length;
  expect(await (await dial("daemon", ONE, "home")).code()).toBe(CODE.key);
  grant("home", ONE);
  await works(await dial("daemon", ONE, "home"));
  expect(checks()).toBe(2);
  clock += 59_000;
  await works(await dial("daemon", ONE, "home"));
  expect(checks()).toBe(2);
  // What holds is this token's for this channel.
  expect(await (await dial("daemon", ONE, "work")).code()).toBe(CODE.key);
  grants.clear();
  clock += 1000;
  expect(await (await dial("daemon", ONE, "home")).code()).toBe(CODE.key);
  expect(checks()).toBe(4);
});

test("without the center nobody new gets in, and who is in stays", async () => {
  start();
  grant("home", ONE);
  grant("work", TWO);
  const d = await dial("daemon", ONE, "home");
  await works(d);
  for (const answer of [() => failure(500, { code: "internal", message: "broken" }), () => new Response("a proxy's page", { status: 502 }), () => Response.json({ tenant: "one" })]) {
    ill = answer;
    expect(await (await dial("daemon", TWO, "work")).code()).toBe(CODE.away);
  }
  await center.stop(true);
  clock += 120_000;
  expect(await (await dial("daemon", TWO, "work")).code()).toBe(CODE.away);
  await works(d);
  const a = await dial("app", ONE);
  await until(() => d.got.length >= 3);
  expect(a.ws.readyState).toBe(WebSocket.OPEN);
  expect(lines.filter((l) => l.startsWith("bbbbbb: not asked for")).length).toBe(4);
});

test("one that is there is asked about again: it leaves once it may no more, and its limits are those of now", async () => {
  start();
  grant("home", ONE);
  grant("work", TWO);
  const [d, w] = [await dial("daemon", ONE, "home"), await dial("daemon", TWO, "work")];
  await works(d);
  await works(w);
  const a = await dial("app", ONE);
  grants.delete(`home ${ONE}`);
  grant("work", TWO, "one", { apps: 1 });
  // A yes still holds.
  clock += 59_000;
  await works(d);
  expect(d.ws.readyState).toBe(WebSocket.OPEN);
  // While the center is not there, nothing changes; and the log says so once.
  clock += 10_000;
  ill = () => new Response("", { status: 502 });
  const staying = () => lines.filter((l) => l.startsWith("aaaaaa: stays"));
  await works(d);
  await until(() => staying().length === 1);
  clock += 10_000;
  await works(d);
  const checks = () => asked.filter((x) => x === "relay.channel.check a").length;
  await until(() => checks() === 3);
  await works(d);
  expect(staying().length).toBe(1);
  ill = null;
  clock += 10_000;
  await works(w);
  // Whatever it says will do, not only a beat.
  d.ws.send(frame(KIND.data, 77, new Uint8Array(1)));
  expect(await d.code()).toBe(CODE.key);
  expect(await a.code()).toBe(CODE.away);
  await until(() => asked.filter((x) => x === "relay.channel.check b").length === 2);
  await works(w);
  const got = w.got.length;
  await dial("app", TWO);
  await until(() => w.got.length > got);
  expect(await (await dial("app", TWO)).code()).toBe(CODE.busy);
});

test("a relay the center does not take, or that may not ask, says so in its log and does not blame the daemon", async () => {
  start({}, "wrong");
  grant("home", ONE);
  expect(await (await dial("daemon", ONE, "home")).code()).toBe(CODE.away);
  expect(lines.join("\n")).toContain("401 unauthorized");
  ill = () => failure(403, { code: "forbidden", message: "it takes the scope relay:check", details: { scope: "relay:check" } });
  expect(await (await dial("daemon", ONE, "home")).code()).toBe(CODE.away);
  expect(lines.join("\n")).toContain("the scope relay:check");
});

test("each tenant has limits of its own", async () => {
  start();
  grant("a1", ONE, "a", { daemons: 1, apps: 1 });
  grant("a2", TWO, "a", { daemons: 1, apps: 1 });
  grant("b1", THREE, "b", { apps: 2 });
  await works(await dial("daemon", ONE, "a1"));
  expect(await (await dial("daemon", TWO, "a2")).code()).toBe(CODE.busy);
  // Another's are not counted with them, and one that comes back is not one more.
  const b = await dial("daemon", THREE, "b1");
  await works(b);
  await works(await dial("daemon", ONE, "a1"));
  await dial("app", ONE);
  expect(await (await dial("app", ONE)).code()).toBe(CODE.busy);
  await dial("app", THREE);
  await dial("app", THREE);
  await until(() => b.got.length === 3);
  expect(await (await dial("app", THREE)).code()).toBe(CODE.busy);
});

test("connections a minute are counted for each tenant, and before it is known for all", async () => {
  start({ limits: { perMinute: 4 } });
  grant("a1", ONE, "a", { perMinute: 2 });
  grant("b1", TWO, "b", { perMinute: 6 });
  await works(await dial("daemon", ONE, "a1"));
  await works(await dial("daemon", TWO, "b1"));
  expect([await http("app", ONE), await http("app", ONE)]).toEqual([426, 429]);
  // More than the relay's own, as this tenant may.
  for (let i = 0; i < 5; i++) expect(await http("app", TWO)).toBe(426);
  expect(await http("app", TWO)).toBe(429);
  // Tokens are not tried without end, and the center is not asked for those.
  expect([await http("app", THREE), await http("app", THREE), await http("daemon", THREE, { authorization: "Bearer x" })]).toEqual([426, 426, 429]);
  expect(asked).not.toContain("relay.channel.check c");
  clock += 60_000;
  expect(await http("app", ONE)).toBe(426);
});

test("the center hears that a daemon is there, once a minute at most", async () => {
  start();
  grant("home", ONE);
  const seen = () => asked.filter((x) => x === "relay.channel.seen a").length;
  const d = await dial("daemon", ONE, "home");
  await works(d);
  await works(d);
  await until(() => seen() === 1);
  clock += 60_000;
  await works(d);
  await until(() => seen() === 2);
});

test("by itself, with a real center: a daemon claims its channel and opens it, another does not", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pa-relay-center-"));
  const running: Bun.Subprocess[] = [];
  const root = join(import.meta.dir, "../..");
  const spawn = (file: string, env: Record<string, string>, words: string[] = []) => Bun.spawn(["bun", join(root, file), ...words], { env: { PATH: process.env.PATH!, PORT: "0", HOST: "127.0.0.1", ...env }, stdout: "pipe", stderr: "pipe" });
  const up = async (file: string, env: Record<string, string>) => {
    const p = spawn(file, env);
    running.push(p);
    const { value } = await p.stdout.getReader().read();
    return `127.0.0.1:${/on port (\d+)/.exec(new TextDecoder().decode(value))![1]}`;
  };
  try {
    const db = { DATABASE_PATH: join(dir, "center.db") };
    const make = async (...words: string[]) => /pac_\S+/.exec(await new Response(spawn("center/src/cli.ts", db, words).stdout).text())![0];
    await make("init", "--name", "me");
    const principal = (kind: string, name: string, scopes: string) => make("principal:create", "--kind", kind, "--name", name, "--scopes", scopes);
    const [relays, home, work] = [await principal("service", "relay", "relay:check"), await principal("daemon", "home", "relay:open"), await principal("daemon", "work", "relay:open")];
    const at = await up("center/src/main.ts", db);
    const url = `ws://${await up("relay/src/main.ts", { CENTER_URL: `http://${at}`, CENTER_TOKEN: relays })}`;
    const claim = (token: string) => fetch(`http://${at}/v1/ops/relay.channel.claim`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ channel: ONE }) });
    expect(await (await dial("daemon", ONE, home, url)).code()).toBe(CODE.key);
    expect((await claim(home)).status).toBe(200);
    const d = await dial("daemon", ONE, home, url);
    await works(d);
    expect((await claim(work)).status).toBe(409);
    expect(await (await dial("daemon", ONE, work, url)).code()).toBe(CODE.key);
    await works(d);
    let seenAt: number | null = null;
    for (let i = 0; i < 100 && seenAt === null; i++) {
      ({ seenAt } = (await (await claim(home)).json()) as { seenAt: number | null });
      await Bun.sleep(10);
    }
    expect(seenAt).toBeGreaterThan(0);
    // Half of what it takes is a mistake, not a relay with a key.
    const half = spawn("relay/src/main.ts", { CENTER_URL: `http://${at}`, RELAY_KEY: "k".repeat(32) });
    expect(await half.exited).toBe(2);
    expect(await new Response(half.stderr).text()).toContain("CENTER_TOKEN is missing");
  } finally {
    for (const p of running) p.kill();
    await Promise.all(running.map((p) => p.exited));
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);
