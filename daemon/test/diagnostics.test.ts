import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DiagnosticsView, Snapshot } from "../../protocol/src/index.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { cleaner, logTail } from "../src/diagnostics.ts";
import { logPath, openLog } from "../src/log.ts";
import { thisMachine } from "../src/machine.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { serveDesk } from "../src/server.ts";
import { makePlace, type Place, until } from "./place.ts";

const dirs: string[] = [];
let desk: Desk | null = null;
let place: Place | null = null;
let stop: (() => void) | null = null;
afterEach(async () => {
  stop?.();
  stop = null;
  await desk?.close();
  desk = null;
  place?.gone();
  place = null;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const home = () => {
  const d = mkdtempSync(join(tmpdir(), "pa-home-test-"));
  dirs.push(d);
  return d;
};

test("the log's end, over its last turn, with the agent each line is about", () => {
  const h = home();
  expect(logTail(h)).toEqual([]);
  let at = Date.UTC(2026, 11, 29, 6);
  const log = openLog(h, { max: 100, now: () => new Date((at += 1000)), echo: () => {} });
  log("pa-home daemon on http://127.0.0.1:4319: work");
  log("[work] does not run: failed (no such file)");
  log("not handled: Error: x\n    at f (a.ts:1:2)");
  const all = logTail(h);
  expect(all.map((l) => l.agent)).toEqual([undefined, "work", undefined]);
  expect(all[1]).toEqual({ at: Date.UTC(2026, 11, 29, 6, 0, 2), text: "does not run: failed (no such file)", agent: "work" });
  expect(all[2]!.text).toBe("not handled: Error: x\n    at f (a.ts:1:2)");
  expect(logTail(h, 1)).toEqual([all[2]!]);
});

describe("what is taken out", () => {
  const s = {
    owner: { id: "owner", name: "Lin Example" },
    agents: [{ id: "work", name: "工作 PA", host: "Lin's laptop", cwd: "/srv/secret-project" }],
    removed: [],
    templates: [{ name: "做研究的" }],
    projects: [{ kind: "project", name: "老房翻新", cwd: "/srv/reno" }],
    devices: [{ name: "阳台平板" }],
    contacts: [{ name: "Ann" }],
    strangers: [{ name: "周予" }],
    bridges: [{ account: { username: "lin_example_bot" } }],
    plugins: [{ name: "notes", kind: "url", at: "https://mcp.example.com/lin?key=abc" }],
    packages: [{ name: "field-notes", from: "/srv/plugins/field-notes", servers: [{ name: "web", kind: "url", at: "https://field.example.com/mcp" }] }],
    uses: [],
    parts: [],
  } as unknown as Snapshot;
  const clean = cleaner(s, { userHome: "/home/lin", user: "lin" });
  test.each([
    ["mail to lin.example+x@example.com", "mail to someone@…"],
    ["cannot open /home/lin/.pa-home/agents/work/agent.db", "cannot open ~/.pa-home/agents/agent-1/agent.db"],
    ["Ann wrote to 工作 PA, 周予 did not; an answer", "contact-1 wrote to agent-1, a-stranger did not; an answer"],
    ["mcp notes: https://mcp.example.com/lin?key=abc said 500", "mcp plugin-1: https://host-1/… said 500"],
    ["GET https://user:pw@api.telegram.org/bot123456789:AAExampleExampleExampleExample012/getMe", "GET https://api.telegram.org/…"],
    ["token 123456789:AAExampleExampleExampleExample012 refused", "token ••• refused"],
    ["Bearer abcdefghijklmnop.qrstuv", "•••"],
    ["key=Zm9vYmFyYmF6cXV4Zm9vYmFyYmF6cXV4MTIz done", "key=••• done"],
    ["chat 100200300 at lin_example_bot in /srv/secret-project and /srv/reno", "chat … at a-bot in a-directory and a-directory"],
    ["阳台平板 was shut out", "a-device was shut out"],
    ["no 做研究的 any more", "no a-template any more"],
    ["exit code 137 after 15000 ms at 127.0.0.1:4319", "exit code 137 after 15000 ms at 127.0.0.1:4319"],
    ["Lin Example's laptop, LIN", "the-owner's laptop, user"],
  ])("%s", (raw, said) => expect(clean(raw)).toBe(said));
});

test("the report has states and errors, no words of anyone, and is written for the owner alone", async () => {
  place = makePlace();
  place.add({ id: "work", name: "Workhorse" });
  const h = home();
  writeFileSync(logPath(h), "2026-12-29T06:00:00.000Z [work] mcp files: Workhorse said no\n2026-12-29T06:00:01.000Z [work] refused Bearer abcdefghijklmnop.qrstuv\n");
  const host = place.host();
  desk = createDesk({ host, runtimes: createRuntimes({ list: [] }), machine: thisMachine({ home: h, service: null }), settleMs: 10, tickMs: 200 });
  await host.idle();
  await desk.command({ kind: "text", agent: "work", text: "记住我的体检在周四" });
  await until(async () => (await desk!.snapshot()).turns.some((t) => t.outcome), "a turn is journaled");
  const served = serveDesk(desk, createRuntimes({ list: [] }), { port: 0, token: "t" });
  stop = served.stop;
  const got = (await (await fetch(`${served.url}/diagnostics`, { headers: { authorization: "Bearer t" } })).json()) as DiagnosticsView;
  expect((await fetch(`${served.url}/diagnostics`)).status).toBe(401);
  expect(got).toMatchObject({ path: logPath(h), log: [{ agent: "work", text: "mcp files: Workhorse said no" }, { agent: "work", text: "refused •••" }] });
  const report = JSON.parse(got.report);
  expect(report.agents[0]).toMatchObject({ agent: "agent-1", runtime: "demo", state: "running", failed: [] });
  expect(report.agents[0].turns).toBeGreaterThan(0);
  expect(report.log).toEqual(["2026-12-29T06:00:00.000Z [agent-1] mcp files: agent-1 said no", "2026-12-29T06:00:01.000Z [agent-1] refused •••"]);
  for (const x of ["体检", "Workhorse", "Owner", h]) expect(got.report).not.toContain(x);

  const saved = await desk.command({ kind: "diagnostics_save" });
  const path = saved.ok ? saved.path! : "";
  expect(path).toStartWith(join(h, "exports", "diagnostics-"));
  expect(statSync(path).mode & 0o777).toBe(0o600);
  expect(JSON.parse(readFileSync(path, "utf8")).agents[0].agent).toBe("agent-1");
});
