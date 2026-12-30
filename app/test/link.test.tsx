// The real App.tsx against a daemon the test plays: what it reads from the
// daemon's directory, what it sends, and what it says when they do not match.
import { expect, open, test } from "nsh/test";

import { behind } from "../data/desk.ts";
import { OLDEST_DAEMON, PROTOCOL } from "../../protocol/src/index.ts";

const files = (all: Record<string, string>) => ({
  "fs/promises": {
    readFile: async (path: string) => {
      const name = path.split("/").pop() ?? "";
      if (!(name in all)) throw new Error("ENOENT");
      return all[name];
    },
  },
});
const start = (hello: { status?: number; body?: unknown; error?: string }, dir: Record<string, string> = { token: "t-1\n" }) =>
  open("../App.tsx", { clock: {}, width: 1280, height: 900, platform: "macos", network: { "GET http://127.0.0.1:*/hello": hello }, modules: files(dir) });

test("asks with the token from the daemon's directory, where the daemon says it is", async () => {
  const app = await start({ status: 401, body: { error: "unauthorized" } }, { token: "t-1\n", "endpoint.json": JSON.stringify({ url: "http://127.0.0.1:5000" }) });
  await app.waitFor("text:daemon 不认这个应用");
  const first = app.requests()[0]!;
  expect(first.url).toBe("http://127.0.0.1:5000/hello");
  expect(first.headers.authorization).toBe("Bearer t-1");
});

test("an older daemon is the one to upgrade; one from before the question too", async () => {
  const app = await start({ body: { protocol: OLDEST_DAEMON - 1 } });
  await app.waitFor("text:daemon 该升级了");
  const ancient = await start({ status: 404, body: { error: "not found" } });
  await ancient.waitFor("text:daemon 该升级了");
  expect(ancient.texts().some((t) => t.includes("协议 1"))).toBe(true);
});

test("an older daemon is replaced by the app's own, by itself once and then on a press", async () => {
  const ran: string[] = [];
  const app = await open("../App.tsx", {
    clock: {}, width: 1280, height: 900, platform: "macos",
    network: { "GET http://127.0.0.1:*/hello": { body: { protocol: OLDEST_DAEMON - 1 } } },
    modules: { ...files({ token: "t-1\n" }), process: { platform: "macos", run: async (command: string, args: string[]) => (ran.push([command, ...args].join(" ")), { code: 1, signal: null, stdout: "it did not come up; see daemon.log\n", stderr: "" }) } },
  });
  await app.waitFor("text:没换成。它是这么说的：");
  expect(ran).toEqual(["asset:/bin/macos/pa-homed restart"]);
  await app.press("换成新的");
  await app.waitFor("text:没换成。它是这么说的：");
  expect(ran).toEqual(Array(2).fill("asset:/bin/macos/pa-homed restart"));
  expect(app.texts()).toContain("it did not come up; see daemon.log");
});

test("a newer daemon that no longer serves this app: the app is the one to upgrade", async () => {
  const app = await start({ body: { protocol: PROTOCOL + 2, oldest: PROTOCOL + 1 } });
  await app.waitFor("text:应用该升级了");
  // One from before it said the oldest it serves serves its own alone.
  const before = await start({ body: { protocol: PROTOCOL + 1 } });
  await before.waitFor("text:应用该升级了");
});

test("they work together across the protocols each still takes", () => {
  expect(behind(PROTOCOL)).toBe(null);
  expect(behind(OLDEST_DAEMON)).toBe(null);
  expect(behind(OLDEST_DAEMON - 1)).toBe("daemon_old");
  expect(behind(PROTOCOL + 3, PROTOCOL)).toBe(null);
  expect(behind(PROTOCOL + 3, PROTOCOL + 1)).toBe("app_old");
  // A daemon from before `oldest` (37) and an app after it.
  expect(behind(37, undefined, 38)).toBe(null);
  expect(behind(38, 37, 37)).toBe(null);
});

test("a daemon that does not come up: its log is read from its file", async () => {
  const { app } = await alone({ "asset:/bin/macos/pa-homed": { code: 1, stdout: "it did not come up; see daemon.log" } }, { token: "t-1\n", "daemon.log": "2026-12-29T06:00:00.000Z stopped by an error: Error: disk I/O error\n    at open (a.ts:1:2)\n" });
  await app.waitFor("text:没能启动 daemon");
  await app.press("看它的日志");
  expect(app.texts().some((t) => /^\d\d:\d\d stopped by an error: Error: disk I\/O error\n    at open/.test(t))).toBe(true);
});

type Run = { command: string; args: string[] };
/** No daemon to reach; `programs` says what running one gives, by command. */
const alone = async (programs: Record<string, { code: number; stdout?: string }>, dir: Record<string, string> = {}) => {
  const ran: Run[] = [];
  const app = await open("../App.tsx", {
    clock: {},
    width: 1280,
    height: 900,
    platform: "macos",
    network: { "GET http://127.0.0.1:*/hello": { error: "connection refused" } },
    modules: {
      ...files(dir),
      process: {
        platform: "macos",
        run: async (command: string, args: string[]) => {
          ran.push({ command, args });
          const p = programs[command];
          if (!p) throw new Error("ENOENT");
          return { code: p.code, signal: null, stdout: p.stdout ?? "", stderr: "" };
        },
      },
    },
  });
  return { app, ran };
};

test("no daemon: the app starts the one it knows, once by itself, and keeps trying to reach it", async () => {
  const { app, ran } = await alone({ bun: { code: 0 } }, { token: "t-1", "launch.json": JSON.stringify({ script: "/src/main.ts" }) });
  await app.waitFor("text:连不上 daemon");
  expect(ran).toEqual([
    { command: "asset:/bin/macos/pa-homed", args: ["start"] },
    { command: "bun", args: ["/src/main.ts", "start"] },
  ]);
  // How many tries fit in a second depends on the machine; that they go on does not.
  const before = app.requests().length;
  for (let i = 0; i < 20 && app.requests().length === before; i++) await app.wait(1600);
  expect(app.requests().length).toBeGreaterThan(before);
  expect(ran.length).toBe(2);
});

test("one that will not start says why, and can be tried again", async () => {
  const { app, ran } = await alone({ "asset:/bin/macos/pa-homed": { code: 1, stdout: "it did not come up; see the log" } });
  await app.waitFor("text:没能启动 daemon");
  expect(app.texts()).toContain("it did not come up; see the log");
  await app.press("启动 daemon");
  expect(ran.length).toBe(2);
});

test("with no daemon on this machine it says so", async () => {
  const { app } = await alone({});
  await app.waitFor("text:这台电脑上没找到 daemon");
  // Without a token none ever ran here, so whatever has the port is not asked.
  expect(app.requests().length).toBe(0);
});
