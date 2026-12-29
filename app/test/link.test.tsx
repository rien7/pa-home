// The real App.tsx against a daemon the test plays: what it reads from the
// daemon's directory, what it sends, and what it says when they do not match.
import { expect, open, test } from "nsh/test";

import { PROTOCOL } from "../../protocol/src/index.ts";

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
  const app = await start({ body: { protocol: PROTOCOL - 1 } });
  await app.waitFor("text:daemon 该升级了");
  const ancient = await start({ status: 404, body: { error: "not found" } });
  await ancient.waitFor("text:daemon 该升级了");
  expect(ancient.texts().some((t) => t.includes("协议 1"))).toBe(true);
});

test("a newer daemon: the app is the one to upgrade", async () => {
  const app = await start({ body: { protocol: PROTOCOL + 1 } });
  await app.waitFor("text:应用该升级了");
});

test("not reachable: says so, and keeps trying", async () => {
  const app = await start({ error: "connection refused" }, {});
  await app.waitFor("text:连不上 daemon");
  expect(app.requests()[0]?.headers.authorization).toBe(undefined);
  const before = app.requests().length;
  await app.wait(3200);
  expect(app.requests().length).toBeGreaterThan(before);
});
