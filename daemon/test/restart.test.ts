// Another daemon in the place of this one: nothing new is begun, what is under
// way is waited for, and what was cut off or came meanwhile goes on after.
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentView, Command, CommandResult, Snapshot } from "../../protocol/src/index.ts";
import { cli, underWay } from "../src/cli.ts";
import { demoRuntime, demoTools } from "../src/demo.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import type { Host } from "../src/host.ts";
import { holdHome, runApart, runningDaemon } from "../src/instance.ts";
import { createRuntimes } from "../src/runtimes.ts";
import type { Service } from "../src/service.ts";
import { openStore } from "../src/store.ts";
import { makePlace, type Place, until } from "./place.ts";

const later = () => Date.now() + 60_000;

describe("a daemon that is to be replaced", () => {
  let place: Place;
  let host: Host;
  let desk: Desk;
  const start = (stepMs: number, keepMs?: number) => {
    host = place.host({ runtime: (_id, agent) => ({ runtime: demoRuntime(agent, stepMs), extra: demoTools() }), ...(keepMs ? { keepMs } : {}) });
    desk = createDesk({ host, runtimes: createRuntimes({ list: [] }), settleMs: 5, tickMs: 50 });
  };
  const begin = (stepMs: number, keepMs?: number) => {
    place = makePlace();
    place.add({ id: "work", name: "Work" });
    place.add({ id: "life", name: "Life" });
    start(stepMs, keepMs);
    return host.idle();
  };
  const send = async (c: Command) => expect(await desk.command(c)).toEqual({ ok: true });
  /** Nothing while it is brought up. */
  const said = async (agent: string) => (await desk.history(agent, "chat").catch(() => [])).filter((m) => !m.person).map((m) => m.text);
  const view = async (id: string) => (await desk.snapshot()).agents.find((a) => a.id === id) as AgentView;
  const waits = async () => (await desk.snapshot()).host.restarting?.waits.agents;
  /** Its worker is in the middle of the task, and the turn that gave it is over. */
  const working = async (text: string) => {
    await send({ kind: "text", agent: "work", text });
    await until(async () => (await desk.snapshot()).tasks.some((t) => t.title === text && t.actions.some((a) => a.running)) && !(await view("work")).turn, "a worker works");
  };
  afterEach(async () => {
    await desk.close();
    place.gone();
  });

  test("lets a worker's turn come to its end, and begins nothing: not a message, not what the worker reports", async () => {
    await begin(200);
    expect((await desk.snapshot()).host.restarting).toBeUndefined();
    await working("整理三家报价");
    await send({ kind: "restart_prepare", by: later() });
    // Told at once: whoever asked looks at it next.
    expect(await waits()).toEqual(["work"]);
    await send({ kind: "text", agent: "life", text: "记住：周六去爬山" });
    await until(async () => (await view("life")).held.some((h) => h.by === "restart"), "the message is held");
    await until(async () => (await waits())?.length === 0, "nothing is under way");
    const s = await desk.snapshot();
    expect(s.tasks.map((t) => t.status)).toEqual(["done"]);
    expect(s.turns.filter((t) => t.agent === "life")).toEqual([]);
    expect(await said("work")).toEqual(["好，交给一个 worker 去做，做完告诉你"]);

    // The next one takes both up.
    await desk.close();
    start(30);
    await until(async () => (await said("life")).includes("记下了"), "the message is answered");
    await until(async () => (await said("work")).some((t) => t.startsWith("「整理三家报价」做完了")), "the report is told");
    expect((await desk.snapshot()).host.restarting).toBeUndefined();
  }, 20_000);

  test("what was cut off goes on with the next one", async () => {
    await begin(60_000);
    await working("整理三家报价");
    await send({ kind: "restart_prepare", by: 0 });
    expect(await waits()).toEqual(["work"]);
    await desk.close();
    start(30);
    await until(async () => (await desk.snapshot()).tasks[0]?.status === "done", "the task is done after all");
    await until(async () => (await said("work")).some((t) => t.startsWith("「整理三家报价」做完了")), "and told");
  }, 20_000);

  test("the earliest end holds; not asked again, it goes on as before", async () => {
    await begin(30, 300);
    const by = later();
    await send({ kind: "restart_prepare", by });
    await send({ kind: "restart_prepare", by: by - 1000 });
    await send({ kind: "restart_prepare", by });
    await until(async () => (await desk.snapshot()).host.restarting?.by === by - 1000, "the earliest");
    await send({ kind: "text", agent: "life", text: "记住：周六去爬山" });
    expect(await said("life")).toEqual([]);
    // Whoever asked is gone.
    await until(async () => (await said("life")).includes("记下了"), "it is answered here");
    expect((await desk.snapshot()).host.restarting).toBeUndefined();
    expect(await desk.command({ kind: "restart_prepare", by: Number.NaN })).toMatchObject({ ok: false, code: "invalid" });
    expect(await desk.actions()).toEqual([]);
  }, 20_000);
});

describe("the restart", () => {
  const homes: string[] = [];
  const ends: (() => unknown)[] = [];
  const newHome = () => {
    const home = mkdtempSync(join(tmpdir(), "pa-home-again-"));
    homes.push(home);
    return home;
  };
  afterEach(async () => {
    for (const end of ends.splice(0)) await end();
    for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true });
  });
  const main = resolve(import.meta.dir, "../src/main.ts");
  /** A daemon on its own process, with an agent on the scripted runtime. */
  const real = async (port: number) => {
    const home = newHome();
    const store = openStore(join(home, "host.db"));
    store.set("port", String(port));
    store.close();
    const run = (words: string[], o: Partial<Parameters<typeof cli>[1]> = {}) => cli(words, { home, say: () => {}, command: [process.execPath, main], service: null, ...o });
    ends.push(() => run(["stop"]));
    expect(await run(["start"])).toBe(0);
    const ask = async <T>(path: string, c?: Command) => {
      const on = (await runningDaemon(home))!;
      const headers = { authorization: `Bearer ${readFileSync(join(home, "token"), "utf8").trim()}`, "content-type": "application/json" };
      return (await (await fetch(`${on.url}${path}`, c ? { method: "POST", headers, body: JSON.stringify(c) } : { headers })).json()) as T;
    };
    const look = () => ask<Snapshot>("/snapshot");
    const made = await ask<CommandResult>("/command", { kind: "agent_create", spec: { name: "Work", tone: "blue", host: "", runtime: "demo" } });
    if (!made.ok) throw new Error(made.error);
    await until(async () => (await look()).agents[0]?.state === "running", "it runs");
    await ask("/command", { kind: "text", agent: made.agent!, text: "整理三家报价" });
    await until(async () => (await look()).tasks[0]?.actions.some((a) => a.running), "a worker works");
    const on = (await runningDaemon(home))!;
    return { home, run, look, pid: on.pid, url: on.url };
  };

  test("waits for the work, or cuts it off when the time is up and it is taken up again", async () => {
    // Ports of their own: at the usual one, which of them gets it back would be a matter of who is first. That of the second is another program's all along.
    const [free, taken] = [0, 0].map(() => Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") }));
    const [own, held] = [free!.port!, taken!.port!];
    await free!.stop(true);
    ends.push(() => taken!.stop(true));
    // Side by side: the scripted worker takes its time.
    const [a, b] = await Promise.all([real(own), real(held)]);
    expect([new URL(a.url).port, new URL(b.url).port]).toEqual([String(own), expect.not.stringMatching(`^${held}$`)]);
    const told: string[] = [];
    const [one, two] = await Promise.all([a.run(["restart"], { waiting: (l) => told.push(l) }), b.run(["restart"], { settleMs: 300 }).then(async (code) => [code, (await b.look()).tasks.filter((t) => t.status === "done")])]);
    // The second was not over when it was cut off.
    expect([one, two]).toEqual([0, [0, []]]);
    expect(told).toEqual([`waiting for ${(await a.look()).agents[0]!.id}`]);
    for (const x of [a, b]) {
      const on = (await runningDaemon(x.home))!;
      expect(on.pid).not.toBe(x.pid);
      // Also the one that did not get the port it is set to: other computers' tunnels end there.
      expect(on.url).toBe(x.url);
    }
    // The first was let finish by the daemon it began on, and is not done again.
    expect((await a.look()).tasks.filter((t) => t.status === "done").map((t) => t.lines.map((l) => l.kind))).toEqual([["brief", "progress", "done"]]);
    await until(async () => (await b.look()).tasks.some((t) => t.status === "done"), "taken up again", 20_000);
  }, 60_000);

  /** One from before `restart_prepare`: at work for `busy` looks. Its process is another's, which takes the signal. */
  const older = (busy: number) => {
    const home = newHome();
    const sleeper = Bun.spawn(["sleep", "60"]);
    let looks = 0;
    let up = true;
    const release = holdHome(home)!;
    void sleeper.exited.then(() => ((up = false), release()));
    const seen: string[] = [];
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        const { pathname } = new URL(req.url);
        if (pathname === "/hello") return up || seen.includes("next") ? Response.json({ protocol: 1 }) : new Response("", { status: 503 });
        if (pathname === "/command") return seen.push(((await req.json()) as Command).kind), Response.json({ ok: false, error: "unknown command restart_prepare" });
        // Once it does not say.
        if (++looks === 1 && busy) return new Response("", { status: 500 });
        const turn = looks <= busy ? { id: "t", reason: "person", focus: [], startedAt: 0, ending: false } : null;
        return Response.json({ host: {}, agents: [{ id: "work", turn, calls: [] }], tasks: [], runtimes: [], backup: { making: false } });
      },
    });
    ends.push(() => (sleeper.kill(9), server.stop(true)));
    writeFileSync(join(home, "token"), "x".repeat(43), { mode: 0o600 });
    writeFileSync(join(home, "endpoint.json"), JSON.stringify({ url: `http://127.0.0.1:${server.port}`, pid: sleeper.pid }));
    return { home, sleeper, seen, looks: () => looks };
  };

  test("an older one is waited for too; a service is started again by its manager, one that is none by itself", async () => {
    const did: string[] = [];
    const manager = (d: ReturnType<typeof older>, current: boolean): Service => {
      const begin = (how: string) => async () => (did.push(`${how}, after ${d.sleeper.signalCode}`), void d.seen.push("next"));
      return { kind: "systemd", path: "/unit", installed: () => true, current: () => current, atLogin: async () => {}, start: begin("start"), install: begin("install"), uninstall: async () => true };
    };
    const [a, b, c] = [older(3), older(0), older(0)];
    const base = { say: () => {}, command: ["pa-homed"], waitMs: 1000 };
    const spawn = (d: ReturnType<typeof older>) => () => (did.push(`spawn, after ${d.sleeper.signalCode}`), void d.seen.push("next"));
    expect(await cli(["restart"], { ...base, home: a.home, service: manager(a, false), spawn: spawn(a) })).toBe(0);
    // One that failed, two at it at work, and two that find nothing.
    expect(a.looks()).toBe(5);
    expect(await cli(["restart"], { ...base, home: b.home, service: manager(b, true), spawn: spawn(b) })).toBe(0);
    expect(await cli(["restart"], { ...base, home: c.home, service: null, spawn: spawn(c) })).toBe(0);
    expect(did).toEqual(["install, after SIGTERM", "start, after SIGTERM", "spawn, after SIGTERM"]);
  }, 20_000);

  test("it is seen through in a process of its own, and what went wrong is said", async () => {
    const home = newHome();
    // What the machine's owner has as a service is not this test's.
    const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, ".config") };
    const run = (...words: string[]) => Bun.spawn([process.execPath, main, ...words, "--home", home], { env, stdout: "pipe", stderr: "pipe" });
    ends.push(() => run("stop").exited);
    const first = run("restart");
    expect([await first.exited, await new Response(first.stdout).text()]).toEqual([0, expect.stringMatching(/^running at http:\/\/127\.0\.0\.1:\d+ \(\d+\)\n$/)]);
    const { pid } = (await runningDaemon(home))!;
    const second = run("restart");
    expect(await second.exited).toBe(0);
    expect((await runningDaemon(home))!.pid).not.toBe(pid);
    expect(() => process.kill(pid, 0)).toThrow();
    expect(await runApart(home, ["restart", "now"], ["sh", "-c", 'echo "$1 $2: no"; exit 3', "sh"])).toEqual({ code: 3, said: "restart now: no" });
    expect(existsSync(join(home, "restart.log"))).toBe(false);
  }, 40_000);
});

test("what an older daemon is at is read off its snapshot", () => {
  const agent = (id: string, over: object = {}) => ({ id, turn: null, calls: [], ...over }) as unknown as AgentView;
  const s = { agents: [agent("a"), agent("b", { calls: [{}] }), agent("c")], tasks: [{ agent: "c", actions: [{ running: true }] }], runtimes: [{ id: "codex", job: { state: "running" } }, { id: "claude", job: { state: "done" } }], backup: { making: true } };
  expect(underWay(s as unknown as Snapshot)).toEqual({ agents: ["b", "c"], runtimes: ["codex"], backup: true });
});
