import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Command, PluginSpec, PluginState, PluginView, Snapshot } from "../../protocol/src/index.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { sealingKey } from "../src/home.ts";
import type { HostedAgent } from "../src/agent.ts";
import type { Host } from "../src/host.ts";
import { commandWords } from "../src/plugins.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { serveDesk, SIGNED_IN } from "../src/server.ts";
import { commandServer, fakeMcp } from "./mcp.ts";
import { scriptedRuntime } from "@botiverse/oar/testing";
import { makePlace, type Place, until } from "./place.ts";

let place: Place;
let host: Host;
let desk: Desk;
let mcp: ReturnType<typeof fakeMcp>;
let served: ReturnType<typeof serveDesk>;

/** The tools each session was given. */
let given: string[][] = [];
/** What the agent's calls came to, by the message that asked for each. */
const results = new Map<number, boolean | "none">();
/** Calls the tool a message of the owner's names. */
const caller = (agent: () => HostedAgent | null) =>
  scriptedRuntime({
    id: "demo",
    model: "caller",
    turn: async (t) => {
      const a = agent();
      for (const m of a ? await a.inbox.history("chat", { limit: 20 }) : []) {
        if (m.author.id !== a!.owner || m.kind !== "message" || m.replyTo !== undefined || results.has(m.seq)) continue;
        const [, tool = "", input = "{}"] = m.text.match(/^(\S+) (.*)$/) ?? [];
        results.set(m.seq, await a!.kit.call(tool, JSON.parse(input)).then((r) => r.result.ok, () => "none" as const));
      }
      t.say("ok");
    },
  });

const start = () => {
  host = place.host({
    runtime: (_id, agent) => ({ runtime: caller(agent) }),
    serve: async ({ tools }) => {
      given.push(tools.map((t) => t.name));
      return { server: { name: "agent", type: "http", url: "http://127.0.0.1:1/mcp" }, setTools: (t) => void given.push(t.map((x) => x.name)), close: async () => {} };
    }, key: sealingKey(place.dir), tryMs: 600 });
  const runtimes = createRuntimes({ list: [] });
  desk = createDesk({ host, runtimes, settleMs: 5, tickMs: 50, callback: () => `${served.url}${SIGNED_IN}` });
  served = serveDesk(desk, runtimes, { port: 0, token: "t".repeat(32) });
};
const stop = async () => {
  served.stop();
  await desk.close();
};
const send = (c: Command) => desk.command(c);
const see = <T>(f: (s: Snapshot) => T | false | null | undefined, what: string) => until(async () => f(await desk.snapshot()), what);
const one = (s: Snapshot, name: string): PluginView | undefined => s.plugins.find((p) => p.name === name);
const is = (name: string, state: PluginState) => see((s) => s.agents[0]?.state !== "starting" && one(s, name)?.state === state && one(s, name), `${name} is ${state}`);
const spec = (over: Partial<PluginSpec> = {}): PluginSpec => ({ name: "notes", at: mcp.url, values: [], ask: "writes", ...over });
const add = (over: Partial<PluginSpec> = {}) => send({ kind: "plugin_add", agent: "work", plugin: spec(over) });
/** Whether a call in a turn of the agent's went through; "none": it has no such tool. */
const call = async (tool: string, input: unknown = {}) => {
  await until(async () => (await send({ kind: "text", agent: "work", text: `${tool} ${JSON.stringify(input)}` })).ok, "it takes a message");
  const seq = Math.max(...(await desk.history("work", "chat")).map((m) => m.seq));
  return until(() => results.has(seq) && { was: results.get(seq)! }, `${tool} was called`).then((r) => r.was);
};

beforeEach(async () => {
  results.clear();
  given = [];
  place = makePlace();
  mcp = fakeMcp();
  place.add({ id: "work", name: "Work" });
  start();
  await see((s) => s.agents[0]?.state === "running", "it runs");
});
afterEach(async () => {
  await stop();
  mcp.close();
  place.gone();
});

test("a command line is split as a shell would, and nothing else of one happens", () => {
  expect(commandWords(`npx -y "@x/server a" 'b "c"' d\\ e  "" $HOME`)).toEqual(["npx", "-y", "@x/server a", 'b "c"', "d e", "", "$HOME"]);
  expect(commandWords("run ~/notes a~b ~x")).toEqual(["run", `${process.env.HOME}/notes`, "a~b", "~x"]);
  expect(() => commandWords('run "a')).toThrow("quote");
});

describe("a server", () => {
  test("is tried, then the agent has its tools; what it writes is asked about, what it reads is not", async () => {
    expect(await add({ values: [{ name: "X-Key", value: "synthetic-secret" }] })).toEqual({ ok: true });
    expect(await is("notes", "idle")).toMatchObject({ kind: "url", at: mcp.url, values: ["X-Key"], ask: "writes", on: true, tools: 2 });
    expect(await call("notes-look")).toBe(true);
    expect(mcp.state.calls).toEqual([{ tool: "look", auth: null, key: "synthetic-secret" }]);
    expect(await call("notes-add", { line: "a" })).toBe(false);
    expect(mcp.state.calls.length).toBe(1);
    const ask = await see((s) => s.asks[0], "it is asked");
    expect(ask).toMatchObject({ kind: "tool", tool: "notes-add", title: "Work 想用 Add a line「a」" });
    // Nowhere on disk as it is, nor told to the app.
    expect(JSON.stringify(await desk.snapshot())).not.toContain("synthetic-secret");
    for (const f of ["agent.db", "agent.db-wal"]) {
      const path = join(place.dir, "agents", "work", f);
      if (existsSync(path)) expect(readFileSync(path).includes("synthetic-secret")).toBe(false);
    }
  });

  test("asks as often as it is set to, is turned off, and is there after a restart", async () => {
    await add();
    await is("notes", "idle");
    await send({ kind: "plugin_set", agent: "work", name: "notes", ask: "never" });
    await see((s) => s.agents[0]?.state === "running" && one(s, "notes")?.ask === "never" && one(s, "notes")?.state === "idle", "set");
    expect(await call("notes-add", { line: "a" })).toBe(true);
    await send({ kind: "plugin_set", agent: "work", name: "notes", ask: "always" });
    await see((s) => s.agents[0]?.state === "running" && one(s, "notes")?.ask === "always" && one(s, "notes")?.state === "idle", "set");
    expect(await call("notes-look")).toBe(false);
    await stop();
    const starts = mcp.state.starts;
    start();
    expect(await is("notes", "idle")).toMatchObject({ ask: "always", tools: 2 });
    // Its tools were known: it is not connected to before it is used.
    expect(mcp.state.starts).toBe(starts);
    await send({ kind: "plugin_set", agent: "work", name: "notes", on: false });
    await is("notes", "off");
    expect(await call("notes-look")).toBe("none");
  });

  test("a worker has it too", async () => {
    await add();
    await is("notes", "idle");
    expect(await call("task_start", { title: "a", brief: "b" })).toBe(true);
    await until(() => given.some((t) => t.includes("task_report") && t.includes("notes-look")), "a worker's tools");
  });

  test("a command gets its values, and only the names of them are shown", async () => {
    const path = commandServer(place.dir);
    expect(await add({ name: "ledger", at: `${process.execPath} '${path}'`, values: [{ name: "KEY", value: "synthetic-key" }] })).toEqual({ ok: true });
    expect(await is("ledger", "idle")).toMatchObject({ kind: "command", values: ["KEY"], tools: 2 });
    expect(await call("ledger-look")).toBe(true);
    await is("ledger", "ready");
  });

  test("one that does not start says why, without its secrets, and holds nothing up; put right, it works", async () => {
    const path = commandServer(place.dir);
    const values = [{ name: "KEY", value: "synthetic-key" }];
    await add({ name: "ledger", at: `${process.execPath} '${path}' broken`, values });
    const bad = await is("ledger", "failed");
    expect(bad.detail).toContain("cannot open the ledger with key •••");
    expect((await desk.snapshot()).agents[0]!.state).toBe("running");
    await add({ name: "nowhere", at: "no-such-program-here" });
    await is("nowhere", "failed");
    // The value is kept without being given again.
    expect(await send({ kind: "plugin_update", agent: "work", plugin: { name: "ledger", at: `${process.execPath} '${path}'`, values: [{ name: "KEY" }], ask: "never" } })).toEqual({ ok: true });
    await is("ledger", "idle");
    expect(await call("ledger-add", { line: "a" })).toBe(true);
  });

  test("one that is slow is left out until it answers", async () => {
    const path = commandServer(place.dir);
    await add({ name: "ledger", at: `${process.execPath} '${path}' slow`, values: [{ name: "KEY", value: "synthetic-key" }] });
    expect(await is("ledger", "failed")).toMatchObject({ late: true });
    await is("ledger", "idle");
  });

  test("one that went away fails and is tried again when asked", async () => {
    mcp.state.down = true;
    await add();
    await is("notes", "failed");
    mcp.state.down = false;
    expect(await send({ kind: "plugin_retry", agent: "work", name: "notes" })).toEqual({ ok: true });
    await is("notes", "idle");
  });

  test("what cannot be one is refused, with what is wrong", async () => {
    const no = async (over: Partial<PluginSpec>) => {
      const r = await add(over);
      return r.ok ? "taken" : [r.code, r.field];
    };
    expect(await no({ name: "Notes!" })).toEqual(["invalid", "name"]);
    expect(await no({ at: "" })).toEqual(["invalid", "at"]);
    expect(await no({ at: 'run "a' })).toEqual(["invalid", "at"]);
    expect(await no({ values: [{ name: "a b", value: "c" }] })).toEqual(["invalid", "values"]);
    expect(await no({ values: [{ name: "KEY" }] })).toEqual(["invalid", "values"]);
    await add({ values: [{ name: "X-Key", value: "synthetic-secret" }] });
    expect(await no({})).toEqual(["taken", "name"]);
    // A value kept for one place is not sent to another.
    expect(await send({ kind: "plugin_update", agent: "work", plugin: spec({ at: "https://example.com/mcp", values: [{ name: "X-Key" }] }) })).toMatchObject({ ok: false, field: "values" });
    expect(await send({ kind: "plugin_remove", agent: "work", name: "none" })).toMatchObject({ ok: false, code: "not_found" });
  });

  test("taken away it is gone, with what it was given", async () => {
    await add({ values: [{ name: "X-Key", value: "synthetic-secret" }] });
    await is("notes", "idle");
    expect(await send({ kind: "plugin_remove", agent: "work", name: "notes" })).toEqual({ ok: true });
    await see((s) => !s.plugins.length, "gone");
    expect(await add({ values: [{ name: "X-Key" }] })).toMatchObject({ ok: false, field: "values" });
  });

  test("a paused agent keeps its servers and connects to none", async () => {
    await add();
    await is("notes", "idle");
    await send({ kind: "agent_pause", agent: "work" });
    await is("notes", "stopped");
    await send({ kind: "agent_resume", agent: "work" });
    await is("notes", "idle");
  });
});

describe("a sign-in", () => {
  const login = () => send({ kind: "plugin_login", agent: "work", name: "notes", say: { done: "好了 <b>", failed: "没成" } });
  const back = (open: string, query: Record<string, string>) => {
    const u = new URL(open);
    const to = new URL(u.searchParams.get("redirect_uri")!);
    for (const [k, v] of Object.entries({ state: u.searchParams.get("state")!, ...query })) to.searchParams.set(k, v);
    return to.href;
  };
  beforeEach(() => {
    mcp.state.wantsLogin = true;
  });

  test("leads through the browser and back, and is kept; signing out ends it", async () => {
    await add();
    expect(await is("notes", "needs_login")).toMatchObject({ login: "none" });
    const r = await login();
    expect(r.ok && r.open).toStartWith(new URL(mcp.url).origin);
    const page = await fetch(back((r as { open: string }).open, { code: "good" }));
    expect(page.status).toBe(200);
    // The words are the app's, and are only words.
    expect(await page.text()).toContain("好了 &#60;b&#62;");
    const done = await see((s) => one(s, "notes")?.login === "done" && one(s, "notes")?.tools === 2 && one(s, "notes"), "signed in");
    expect(done.signIn).toBeUndefined();
    expect(await call("notes-look")).toBe(true);
    await stop();
    start();
    expect(await is("notes", "idle")).toMatchObject({ login: "done" });
    expect(await send({ kind: "plugin_logout", agent: "work", name: "notes" })).toEqual({ ok: true });
    await see((s) => one(s, "notes")?.login === "none", "signed out");
  });

  test("can be finished by pasting the address; one refused says so", async () => {
    await add();
    await is("notes", "needs_login");
    const first = await login();
    const page = await fetch(back((first as { open: string }).open, { error: "access_denied" }));
    expect([page.status, await page.text()]).toEqual([400, expect.stringContaining("没成")]);
    expect((await see((s) => one(s, "notes")?.signIn?.problem && one(s, "notes"), "refused")).signIn!.problem).toBe("refused");
    const again = await login();
    expect(await send({ kind: "plugin_login_finish", agent: "work", name: "notes", given: back((again as { open: string }).open, { code: "good" }) })).toEqual({ ok: true });
    await see((s) => one(s, "notes")?.login === "done", "signed in");
  });

  test("a server that registers no clients wants one given", async () => {
    mcp.state.registers = false;
    await add();
    await is("notes", "needs_login");
    expect(await login()).toMatchObject({ ok: false, code: "no_client" });
    expect(await send({ kind: "plugin_update", agent: "work", plugin: spec({ client: { id: "mine" } }) })).toEqual({ ok: true });
    await see((s) => one(s, "notes")?.client === "mine" && one(s, "notes")?.state === "needs_login", "changed");
    const r = await until(async () => { const x = await login(); return x.ok && x; }, "a page to open");
    expect(new URL((r as { open: string }).open).searchParams.get("client_id")).toBe("mine");
  });

  test("the way back answers nobody who names no sign-in", async () => {
    expect((await fetch(`${served.url}${SIGNED_IN}?state=x&code=good`)).status).toBe(404);
    expect((await fetch(`${served.url}/snapshot`)).status).toBe(401);
  });
});
