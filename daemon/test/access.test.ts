import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OLDEST_APP, PROTOCOL } from "../../protocol/src/index.ts";
import { createDesk } from "../src/desk.ts";
import { apiToken, homeDir, writeEndpoint } from "../src/home.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { serveDesk } from "../src/server.ts";
import { makePlace } from "./place.ts";

const runtimes = createRuntimes({ list: [] });
const homes: string[] = [];
const home = () => {
  const dir = mkdtempSync(join(tmpdir(), "pa-home-"));
  homes.push(dir);
  return dir;
};
afterEach(() => {
  for (const d of homes.splice(0)) rmSync(d, { recursive: true, force: true });
});

const mode = (path: string) => statSync(path).mode & 0o777;

describe("the token file", () => {
  test("is made once, for the owner alone", () => {
    const dir = homeDir(join(home(), "new"));
    expect(mode(dir)).toBe(0o700);
    const token = apiToken(dir);
    expect(token.length).toBeGreaterThan(40);
    expect(mode(join(dir, "token"))).toBe(0o600);
    expect(apiToken(dir)).toBe(token);
  });
  test("one others could read is closed; one that is no token is replaced", () => {
    const dir = home();
    const token = apiToken(dir);
    chmodSync(join(dir, "token"), 0o644);
    expect(apiToken(dir)).toBe(token);
    expect(mode(join(dir, "token"))).toBe(0o600);
    writeFileSync(join(dir, "token"), "short");
    chmodSync(join(dir, "token"), 0o644);
    expect(apiToken(dir)).not.toBe("short");
    expect(mode(join(dir, "token"))).toBe(0o600);
  });
});

test("the endpoint is there while the daemon is, and a newer daemon's is left alone", () => {
  const dir = home();
  const path = join(dir, "endpoint.json");
  const forget = writeEndpoint(dir, "http://127.0.0.1:1");
  expect(JSON.parse(readFileSync(path, "utf8")).url).toBe("http://127.0.0.1:1");
  forget();
  expect(existsSync(path)).toBe(false);
  const old = writeEndpoint(dir, "http://127.0.0.1:1");
  writeEndpoint(dir, "http://127.0.0.1:2");
  old();
  expect(JSON.parse(readFileSync(path, "utf8")).url).toBe("http://127.0.0.1:2");
});

describe("the local API", () => {
  const start = async () => {
    const place = makePlace();
    const desk = createDesk({ host: place.host(), runtimes, tickMs: 60_000 });
    const served = serveDesk(desk, runtimes, { port: 0, token: "right" });
    return { url: served.url, async stop() { served.stop(); await desk.close(); place.gone(); } };
  };

  test("refuses every call without the token, or with another", async () => {
    const api = await start();
    try {
      const calls: [string, RequestInit][] = [
        ["/hello", {}],
        ["/snapshot", {}],
        ["/history?agent=a&stream=chat", {}],
        ["/memory?project=home:a", {}],
        ["/nothing", {}],
        ["/command", { method: "POST", body: JSON.stringify({ kind: "text", agent: "a", text: "x" }) }],
      ];
      for (const [path, init] of calls)
        for (const headers of [{}, { authorization: "Bearer wrong" }, { authorization: "right" }] as Record<string, string>[]) {
          const res = await fetch(`${api.url}${path}`, { ...init, headers });
          expect([path, res.status]).toEqual([path, 401]);
          expect(await res.json()).toEqual({ error: "unauthorized" });
        }
      const closed = await new Promise<string>((resolve) => {
        const ws = new WebSocket(`${api.url.replace("http", "ws")}/events`);
        ws.onopen = () => resolve("open");
        ws.onerror = () => resolve("refused");
      });
      expect(closed).toBe("refused");
    } finally {
      await api.stop();
    }
  });

  test("says its protocol to who has it", async () => {
    const api = await start();
    try {
      const res = await fetch(`${api.url}/hello`, { headers: { authorization: "Bearer right" } });
      expect(await res.json()).toEqual({ protocol: PROTOCOL, oldest: OLDEST_APP });
    } finally {
      await api.stop();
    }
  });

  test("is never served without a token", async () => {
    const place = makePlace();
    const desk = createDesk({ host: place.host(), runtimes, tickMs: 60_000 });
    expect(() => serveDesk(desk, runtimes, { port: 0, token: "" })).toThrow("token");
    await desk.close();
    place.gone();
  });
});
