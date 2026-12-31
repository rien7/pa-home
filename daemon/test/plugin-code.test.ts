// A plugin with code of its own: it runs only once the owner approved its files,
// as they are; its tools are the agent's, asked about as the owner set; what it
// tells the agent later wakes it, and counts as from outside; and its settings
// are listed, by the code where it says so.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scriptedRuntime } from "@botiverse/oar/testing";
import { p, scriptedJudge } from "@rien7/agent/judge/testing";
import type { Command, PackageView, Snapshot } from "../../protocol/src/index.ts";
import type { HostedAgent } from "../src/agent.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { sealingKey } from "../src/home.ts";
import type { Host } from "../src/host.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { makePlace, type Place, until } from "./place.ts";

let place: Place;
let host: Host;
let desk: Desk;
/** What each turn was given, and what a turn that was told something did. */
let inputs: string[] = [];
let wrote: string[] = [];
type Result = Awaited<ReturnType<HostedAgent["kit"]["call"]>>["result"];
/** What the next turn the owner begins does. */
let jobs: ((call: (tool: string, input: unknown) => Promise<Result>) => Promise<void>)[] = [];
setDefaultTimeout(30_000);

const start = () => {
  host = place.host({
    runtime: (_id, agent) => ({
      runtime: scriptedRuntime({
        id: "demo",
        model: "quiet",
        turn: async (t) => {
          inputs.push(t.input);
          const job = t.input.includes("go on") ? jobs.shift() : undefined;
          if (job) await job(async (tool, input) => (await agent()!.kit.call(tool, input)).result);
          // Told by the plugin: it writes about the owner, which a turn with words from outside asks first.
          if (t.input.includes("later:")) {
            const r = (await agent()!.kit.call("todo_add", { project: "owner", text: "pay the room", by: "owner" })).result;
            wrote.push(r.ok ? "written" : r.error.code);
          }
          t.say("ok");
        },
      }),
    }),
    serve: async () => ({ server: { name: "agent", type: "http", url: "http://127.0.0.1:1/mcp" }, setTools: () => {}, close: async () => {} }),
    key: sealingKey(place.dir),
    tryMs: 2000,
    judge: () => scriptedJudge(() => ({ wake: p(0.1) })),
  });
  desk = createDesk({ host, runtimes: createRuntimes({ list: [] }), settleMs: 5, tickMs: 50 });
};
const send = (c: Command) => desk.command(c);
const see = <T>(f: (s: Snapshot) => T | false | null | undefined, what: string) => until(async () => f(await desk.snapshot()), what);
const hosted = () => host.agents()[0]!.hosted as HostedAgent;
const view = async (): Promise<PackageView> => (await desk.snapshot()).packages.find((p) => p.name === "tally")!;
const tools = (): string[] => host.agents()[0]?.hosted?.kit.tools().map((t) => t.tool.name) ?? [];
/** A call of the agent's, in a turn the owner begins. */
const call = async (tool: string, input: unknown): Promise<Result> => {
  let out: Result | undefined;
  jobs.push(async (c) => void (out = await c(tool, input)));
  await until(async () => (await desk.command({ kind: "text", agent: "work", text: "go on" })).ok, "it takes a message");
  return until(() => out, `${tool} was called`);
};

const CODE = `
export default function plugin(api) {
  return {
    tools: [
      { name: "echo", description: "Says back what it is given.", input: { type: "object", properties: { text: { type: "string" } }, required: ["text"] }, effect: "read",
        run: async (i) => ({ ok: true, text: "echo " + i.text + " in " + (api.values.ROOM ?? "-") }) },
      { name: "later", description: "Answers later, where it was called.", input: { type: "object", properties: { text: { type: "string" } }, required: ["text"] }, effect: "write",
        run: async (i, c) => { setTimeout(() => api.tell(c.where, "later: " + i.text).catch((e) => api.log(String(e))), 30); return { ok: true, text: "started" }; } },
      { name: "emit", description: "Tells of something that happened.", input: { type: "object", properties: { event: { type: "object" } }, required: ["event"] }, effect: "read",
        run: async (i) => { try { await api.emit(i.event); return { ok: true, text: "told" }; } catch (e) { return { ok: false, error: e.message }; } } },
      { name: "boom", description: "Always fails.", input: { type: "object" }, effect: "read", run: async () => { throw new Error("it broke"); } },
      { name: "tell", description: "Tells the agent, as it is asked to.", input: { type: "object", properties: { text: { type: "string" } }, required: ["text"] }, effect: "read",
        run: async (i, c) => {
          const go = () => api.tell(i.owner ? api.owner : c.where, i.text, { ...(i.wake ? { wake: i.wake } : {}), ...(i.key ? { key: i.key } : {}), ...(i.aboutIt && c.project ? { project: c.project } : {}) });
          if (i.delay) { setTimeout(() => go().catch((e) => api.log(String(e))), i.delay); return { ok: true, text: "soon" }; }
          try { await go(); return { ok: true, text: "told in " + (c.project ?? "none") }; } catch (e) { return { ok: false, error: e.message }; }
        } },
    ],
    async options(setting, values) {
      if (values.NOTE === "fail") throw new Error("no rooms today");
      if (values.KEY === "picked") throw new Error("a secret came from the app");
      return setting === "ROOM" ? [{ value: "r1", label: "Room one" }, { value: "r2", label: "Room two", default: true }] : [];
    },
    async situation() {
      if (api.values.NOTE === "fail") throw new Error("the bell is down");
      return api.values.NOTE === "quiet" ? null : "  2 rings today  ";
    },
  };
}
`;
const MANIFEST = {
  name: "tally",
  version: "0.1.0",
  daemon: "daemon/index.ts",
  events: [{ kind: "ping", description: "Someone rang." }, { kind: "Bad kind" }, { kind: "ping" }, { kind: "visit", at: "starts" }, { kind: "chore", at: "soon" }],
  settings: [
    { name: "ROOM", label: "Room", kind: "choice", options: "code", required: true },
    { name: "NOTE", label: "Note", kind: "text" },
    { name: "SIZE", kind: "choice", options: [{ value: "s", label: "Small" }, { value: "l", label: "Large" }] },
    { name: "KEY", kind: "secret" },
    { name: "bad name", kind: "text" },
    { name: "ODD", kind: "nope" },
  ],
};
/** A plugin directory with code. */
const plugin = (code = CODE, over: Record<string, unknown> = {}): string => {
  const dir = join(place.dir, "tally-src");
  mkdirSync(join(dir, "daemon"), { recursive: true });
  writeFileSync(join(dir, "plugin.json"), JSON.stringify({ ...MANIFEST, ...over }));
  writeFileSync(join(dir, "daemon", "index.ts"), code);
  return dir;
};
const install = async (dir = plugin()) => expect(await send({ kind: "package_install", path: dir })).toEqual({ ok: true, package: "tally" });
const give = (more: Partial<Extract<Command, { kind: "package_set" }>> = {}) => send({ kind: "package_set", agent: "work", package: "tally", ...more });
const approve = async () => expect(await send({ kind: "package_code_trust", package: "tally", hash: (await view()).code!.hash })).toEqual({ ok: true });
const has = (name: string) => until(async () => hosted()?.kit && tools().includes(name) && (await desk.snapshot()).agents[0]?.state === "running", `it has ${name}`);

beforeEach(async () => {
  inputs = [];
  wrote = [];
  jobs = [];
  place = makePlace();
  place.add({ id: "work", name: "Work" });
  start();
  await see((s) => s.agents[0]?.state === "running", "it runs");
});
afterEach(async () => {
  await desk.close();
  place.gone();
});

describe("what it is", () => {
  test("its code and its settings are shown before anything of it runs", async () => {
    await install();
    const p = await view();
    expect(p.code).toMatchObject({ entry: "daemon/index.ts", files: ["daemon/index.ts", "plugin.json"] });
    expect(p.code!.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(p.code!.trusted).toBeUndefined();
    expect(p.settings).toEqual([
      { name: "ROOM", label: "Room", kind: "choice", required: true, options: "code" },
      { name: "NOTE", label: "Note", kind: "text" },
      { name: "SIZE", kind: "choice", options: [{ value: "s", label: "Small" }, { value: "l", label: "Large" }] },
      { name: "KEY", kind: "secret" },
    ]);
    await give();
    await until(() => hosted()?.packages.has("tally"), "it has the plugin");
    // Not approved: nothing of its code is in the agent.
    await new Promise((r) => setTimeout(r, 200));
    expect(tools().some((t) => t.startsWith("tally-"))).toBe(false);
  });

  test("a module it names outside of it, or that is not there, is no code of its", async () => {
    await install(plugin(CODE, { daemon: "../elsewhere.ts" }));
    expect((await view()).code).toBeUndefined();
    expect((await view()).problems).toMatchObject([{ id: "daemon", kind: "code", state: "failed", reason: "code_invalid" }]);
    await install(plugin(CODE, { daemon: "daemon/missing.ts" }));
    expect((await view()).problems).toMatchObject([{ id: "daemon", detail: "there is no daemon/missing.ts" }]);
  });
});

describe("approving it", () => {
  test("its tools are the agent's once approved, and no longer once that is taken back; both are in the log", async () => {
    await install();
    await give({ ask: "never", values: [{ name: "ROOM", value: "r2" }] });
    await approve();
    expect((await view()).code!.trusted).toMatchObject({ by: "owner" });
    await has("tally-echo");
    expect(await call("tally-echo", { text: "hi" })).toMatchObject({ ok: true, text: "echo hi in r2" });
    expect(await call("tally-echo", {})).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(await call("tally-boom", {})).toMatchObject({ ok: false, error: { code: "internal", message: "it broke" } });
    expect(await send({ kind: "package_code_untrust", package: "tally" })).toEqual({ ok: true });
    await until(() => hosted()?.kit && !tools().includes("tally-echo"), "it is gone");
    expect((await view()).code!.trusted).toBeUndefined();
    expect((await desk.actions()).map((a) => a.did).slice(0, 2)).toEqual([{ kind: "package_code_untrust", package: "tally" }, { kind: "package_code_trust", package: "tally" }]);
  });

  test("is of the files as they were shown: another hash, or files changed since, are refused, and a new version is not approved", async () => {
    await install();
    expect(await send({ kind: "package_code_trust", package: "tally", hash: "0".repeat(64) })).toMatchObject({ ok: false, code: "changed" });
    writeFileSync(join(place.dir, "plugins", "tally", "daemon", "index.ts"), `${CODE}\n// more`);
    expect(await send({ kind: "package_code_trust", package: "tally", hash: (await view()).code!.hash })).toMatchObject({ ok: false, code: "changed" });
    await install();
    await approve();
    const was = (await view()).code!.hash;
    await install(plugin(`${CODE}\n// version two`));
    expect((await view()).code!.hash).not.toBe(was);
    expect((await view()).code!.trusted).toBeUndefined();
  });

  test("what runs is the copy that was approved, whatever becomes of the plugin's directory after", async () => {
    await install();
    await give({ ask: "never" });
    await approve();
    await has("tally-echo");
    writeFileSync(join(place.dir, "plugins", "tally", "daemon", "index.ts"), "export default () => { throw new Error('changed under it'); }");
    // It starts again: the approved copy is what it imports.
    await give({ ask: "never", values: [{ name: "ROOM", value: "r1" }] });
    await until(async () => (await desk.snapshot()).uses.find((u) => u.shown?.ROOM === "r1") && tools().includes("tally-echo"), "it starts again");
    expect(await call("tally-echo", { text: "x" })).toMatchObject({ ok: true, text: "echo x in r1" });
    // Without that copy, the changed files are not run.
    rmSync(join(place.dir, "plugins", ".code"), { recursive: true, force: true });
    await give({ ask: "never", values: [] });
    await see((s) => s.uses.find((u) => u.package === "tally")?.problem === "failed", "it says so");
    expect(tools().includes("tally-echo")).toBe(false);
  });

  test("code that throws as it starts leaves the agent running, without it, and says why", async () => {
    await install(plugin("export default () => { throw new Error('cannot start'); }"));
    await give();
    await approve();
    const u = await see((s) => s.uses.find((x) => x.package === "tally" && x.problem === "failed"), "it failed");
    expect(u.detail).toContain("cannot start");
    expect((await desk.snapshot()).agents[0]?.state).toBe("running");
  });
});

describe("in the agent", () => {
  test("the owner's ask holds for its tools: with `writes`, a call that writes is asked about, one that reads is not", async () => {
    await install();
    await give({ ask: "writes" });
    await approve();
    await has("tally-later");
    expect(await call("tally-echo", { text: "a" })).toMatchObject({ ok: true });
    expect(await call("tally-later", { text: "a" })).toMatchObject({ ok: false, error: { code: "held" } });
  });

  test("what it tells later wakes the agent, is not said to anyone, and counts as from outside", async () => {
    await install();
    await give({ ask: "never" });
    await approve();
    await has("tally-later");
    expect(await call("tally-later", { text: "the room is ready" })).toMatchObject({ ok: true, text: "started" });
    await until(() => inputs.some((i) => i.includes("later: the room is ready")), "it is told");
    await until(() => wrote.length, "it tried to write");
    expect(wrote).toEqual(["held"]);
    const ask = await see((s) => s.asks.find((a) => a.decision.state === "open"), "the owner is asked");
    expect(ask.title).toContain("tally");
    // An event, not a message: the chat shows no line by the plugin.
    expect((await desk.history("work", "chat")).some((m) => m.author.startsWith("plugin:"))).toBe(false);
  });
});

describe("how what it tells wakes the agent", () => {
  const ready = async () => {
    await install();
    await give({ ask: "never" });
    await approve();
    await has("tally-tell");
  };
  const told = async (text: string) => (await hosted().inbox.history("chat", { limit: 200 })).filter((e) => e.author.id === "plugin:tally" && e.text.startsWith(text));

  test("later: it wakes nobody, and is there at the next turn", async () => {
    await ready();
    expect(await call("tally-tell", { text: "note: the door", wake: "later", delay: 300 })).toMatchObject({ ok: true });
    await until(async () => (await told("note: the door")).length, "it is written");
    const n = inputs.length;
    await new Promise((r) => setTimeout(r, 800));
    expect(inputs.length).toBe(n);
    expect((await told("note: the door"))[0]?.wake).toBe("never");
    expect(await send({ kind: "text", agent: "work", text: "hello" })).toMatchObject({ ok: true });
    await until(() => inputs.slice(n).some((i) => i.includes("note: the door")), "the next turn has it");
  });

  test("auto: it wakes the agent, as something that happened", async () => {
    await ready();
    expect(await call("tally-tell", { text: "note: it rang", wake: "auto", delay: 300 })).toMatchObject({ ok: true });
    await until(() => inputs.some((i) => i.includes("note: it rang")), "it is woken");
    expect((await told("note: it rang"))[0]?.wake).toBe("auto");
  });

  test("a key tells once: again with the same text is nothing new, with another it is refused", async () => {
    await ready();
    const once = { text: "note: once", key: "k1", wake: "later" };
    expect(await call("tally-tell", once)).toMatchObject({ ok: true });
    expect(await call("tally-tell", once)).toMatchObject({ ok: true });
    expect(await told("note: once")).toHaveLength(1);
    expect(await call("tally-tell", { ...once, text: "note: other" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("k1") } });
    expect(await call("tally-tell", { text: "note: x", wake: "soon" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("now, auto or later") } });
  });

  test("to the owner, about the project the call was for: the agent is told which", async () => {
    await ready();
    const r = await call("tally-tell", { text: "note: here", wake: "later", owner: true, aboutIt: true });
    expect(r).toMatchObject({ ok: true });
    const project = (r as { text: string }).text.replace("told in ", "");
    expect(project).not.toBe("none");
    const [e] = await told("note: here");
    expect(e?.text).toContain("（属于");
    expect(e?.data).toEqual({ mount: project });
  });
});

describe("what it tells of, for the agent's rules", () => {
  test("a rule of it fires as from the plugin; the owner sees it, pauses it, removes it, and can undo each", async () => {
    await install();
    expect((await view()).events).toEqual([{ kind: "ping", description: "Someone rang." }, { kind: "visit", at: "starts" }, { kind: "chore" }]);
    await give({ ask: "never" });
    await approve();
    await has("tally-emit");
    const made = await call("rule_create", { title: "Door", do: "Say who it is.", when: { kind: "event", plugin: "tally", event: "ping" }, match: [{ path: "who", op: "ne", value: "cat" }] });
    expect(made).toMatchObject({ ok: true });
    const id = (made as { value: { id: string } }).value.id;
    const rule = await see((s) => s.rules.find((r) => r.id === id), "it is shown");
    expect(rule).toMatchObject({ agent: "work", title: "Door", do: "Say who it is.", state: "on", fired: 0, when: { kind: "event", plugin: "tally", event: "ping" } });
    expect(rule.missing).toBeUndefined();
    expect(await call("tally-emit", { event: { kind: "pong", key: "x", text: "?" } })).toMatchObject({ ok: false, error: { message: expect.stringContaining("kind is one of ping") } });
    expect(await call("tally-emit", { event: { kind: "ping", key: "r1", text: "the cat again", record: { who: "cat" } } })).toMatchObject({ ok: true });
    expect(await call("tally-emit", { event: { kind: "ping", key: "r2", text: "the postman", record: { who: "postman" } } })).toMatchObject({ ok: true });
    await until(() => inputs.some((i) => i.includes("Say who it is.") && i.includes("the postman")), "it is woken");
    const fired = (await hosted().inbox.history("chat", { limit: 200 })).filter((e) => (e.data as { rule?: string } | undefined)?.rule === id);
    expect(fired).toHaveLength(1);
    expect(fired[0]).toMatchObject({ author: { id: "plugin:tally" }, wake: "auto" });
    await see((s) => s.rules.find((r) => r.id === id && r.fired === 1), "it fired");
    // What no rule took is the rules' alone, until the plugin is on the list of what is judged, and there is a judge.
    const screened = async () => (await hosted().inbox.history("chat", { limit: 200 })).filter((e) => e.wake === "screen");
    expect(await screened()).toEqual([]);
    expect(await send({ kind: "attention_set", agent: "work", sources: [{ kind: "plugin", plugin: "tally" }] })).toEqual({ ok: true });
    expect(await call("tally-emit", { event: { kind: "ping", key: "r3", text: "the cat once more", record: { who: "cat" } } })).toMatchObject({ ok: true });
    expect(await screened()).toEqual([]);
    expect(await send({ kind: "judge_set", judge: { provider: "typesafe", key: "synthetic-key" } })).toEqual({ ok: true });
    expect(await call("tally-emit", { event: { kind: "ping", key: "r4", text: "the cat yet again", record: { who: "cat" } } })).toMatchObject({ ok: true });
    // One a rule took is not judged too.
    expect(await call("tally-emit", { event: { kind: "ping", key: "r5", text: "the milkman", record: { who: "milkman" } } })).toMatchObject({ ok: true });
    expect((await screened()).map((e) => [e.author.id, e.kind, e.text])).toEqual([["plugin:tally", "event", "tally 说（ping）：the cat yet again"]]);
    expect(await send({ kind: "attention_set", agent: "work", sources: [] })).toEqual({ ok: true });
    // Only the agent is told it: the conversation's last line is not it.
    expect((await desk.snapshot()).streams.find((x) => x.agent === "work" && x.id === "chat")?.latest?.text ?? "").not.toContain("规则「Door」");

    expect(await send({ kind: "rule_set", agent: "work", rule: id, on: false })).toEqual({ ok: true });
    await see((s) => s.rules.find((r) => r.id === id && r.state === "off"), "paused");
    const paused = (await desk.actions())[0]!;
    expect(paused).toMatchObject({ agent: { id: "work" }, did: { kind: "rule_set", title: "Door", on: false }, undo: true });
    expect(await send({ kind: "action_undo", id: paused.id })).toEqual({ ok: true });
    await see((s) => s.rules.find((r) => r.id === id && r.state === "on"), "on again");

    expect(await send({ kind: "rule_remove", agent: "work", rule: id })).toEqual({ ok: true });
    await see((s) => !s.rules.some((r) => r.id === id), "removed");
    const removed = (await desk.actions())[0]!;
    expect(removed).toMatchObject({ did: { kind: "rule_remove", title: "Door" }, undo: true });
    expect(await send({ kind: "rule_remove", agent: "work", rule: id })).toMatchObject({ ok: false, code: "not_found" });
    expect(await send({ kind: "action_undo", id: removed.id })).toEqual({ ok: true });
    await see((s) => s.rules.find((r) => r.id === id && r.fired === 2 && r.state === "on"), "back as it was");

    // Without the plugin, it waits for it.
    expect(await give({ on: false })).toMatchObject({ ok: true });
    await see((s) => s.rules.find((r) => r.id === id && r.missing), "it waits");
  });
});

describe("its settings", () => {
  test("what is no secret is shown as it is; a secret only by its name", async () => {
    await install();
    await give({ values: [{ name: "ROOM", value: "r1" }, { name: "NOTE", value: "by the window" }, { name: "KEY", value: "synthetic-secret" }] });
    const u = await see((s) => s.uses.find((x) => x.package === "tally" && x.values.length === 3), "kept");
    expect(u.shown).toEqual({ ROOM: "r1", NOTE: "by the window" });
    expect(JSON.stringify(await desk.snapshot())).not.toContain("synthetic-secret");
  });

  test("its code says how things stand; what it says begins is looked at a while before, once it is on the list and there is a judge", async () => {
    await install();
    await give({ ask: "never" });
    await approve();
    await has("tally-emit");
    expect(await hosted().packages.situation(() => true, AbortSignal.timeout(5000))).toEqual([{ plugin: "tally", text: "2 rings today" }]);
    expect(await hosted().packages.situation((p) => p !== "tally", AbortSignal.timeout(5000))).toEqual([]);
    const looks = async () => (await hosted().inbox.history("chat", { limit: 200 })).filter((e) => e.author.id === "watch");
    const visit = { kind: "visit", key: "v1", text: "The plumber comes", at: Date.now() + 10 * 60_000 };
    expect(await call("tally-emit", { event: visit })).toMatchObject({ ok: true });
    expect(await send({ kind: "attention_set", agent: "work", sources: [{ kind: "plugin", plugin: "tally" }] })).toEqual({ ok: true });
    expect(await send({ kind: "judge_set", judge: { provider: "typesafe", key: "synthetic-key" } })).toEqual({ ok: true });
    // What was told of before is looked at once the setup changes.
    expect(await send({ kind: "attention_set", agent: "work", level: "eager" })).toEqual({ ok: true });
    const [look] = await until(async () => {
      const l = await looks();
      return l.length > 0 && l;
    }, "it is looked at");
    expect(look!.text).toStartWith("A look at what tally told of (visit). It begins in ");
    expect(look!.text).toEndWith("\nThe plumber comes");
    // Looked at, it goes; the round stays.
    await see((x) => x.attention.find((v) => v.agent === "work")?.next.map((n) => n.look).join() === "round", "only the round is to come");
    await give({ values: [{ name: "NOTE", value: "fail" }] });
    await has("tally-emit");
    expect(await hosted().packages.situation(() => true, AbortSignal.timeout(5000))).toEqual([]);
  });

  test("its code lists the options of one that says so, as the agent runs it", async () => {
    await install();
    await give();
    await until(async () => hosted()?.packages.has("tally") && (await desk.snapshot()).agents[0]?.state === "running", "it has it");
    const options = () => desk.options("work", "tally", "ROOM", AbortSignal.timeout(5000));
    expect(await options()).toEqual({ problem: "untrusted" });
    await approve();
    await has("tally-echo");
    expect(await options()).toEqual({ options: [{ value: "r1", label: "Room one" }, { value: "r2", label: "Room two", default: true }] });
    expect(await desk.options("work", "tally", "SIZE", AbortSignal.timeout(5000))).toMatchObject({ problem: "not_found" });
    expect(await desk.options("work", "other", "ROOM", AbortSignal.timeout(5000))).toMatchObject({ problem: "not_found" });
    await give({ values: [{ name: "NOTE", value: "fail" }] });
    await has("tally-echo");
    expect(await options()).toEqual({ problem: "failed", detail: "no rooms today" });
    // What the owner picked and has not saved, of those that are no secret.
    expect(await desk.options("work", "tally", "ROOM", AbortSignal.timeout(5000), { NOTE: "fine", KEY: "picked" })).toMatchObject({ options: [{ value: "r1" }, { value: "r2" }] });
    expect(await send({ kind: "agent_pause", agent: "work" })).toMatchObject({ ok: true });
    await see((s) => s.agents[0]?.state === "paused", "it is paused");
    expect(await options()).toMatchObject({ problem: "not_running" });
  });
});

describe("the repository's own", () => {
  test("Lody's, approved, gives the agent every tool it has, and none of it fails", async () => {
    expect(await send({ kind: "package_install", path: join(import.meta.dir, "..", "..", "plugins", "lody") })).toEqual({ ok: true, package: "lody" });
    const p = (await desk.snapshot()).packages.find((x) => x.name === "lody")!;
    expect(p.problems).toEqual([]);
    expect(await send({ kind: "package_code_trust", package: "lody", hash: p.code!.hash })).toEqual({ ok: true });
    expect(await send({ kind: "package_set", agent: "work", package: "lody", on: true, values: [{ name: "LODY_WORKSPACE", value: "ws-synthetic" }] })).toMatchObject({ ok: true });
    await has("lody-start");
    expect(tools().filter((t) => t.startsWith("lody-")).sort()).toEqual(["lody-cancel", "lody-list", "lody-read", "lody-send", "lody-start", "lody-status", "lody-unwatch", "lody-watch"]);
    // A tool the kit left out (a field called as the parameter for projects is) would be a failed part.
    expect((await desk.snapshot()).parts.filter((x) => x.plugin === "lody" && x.state === "failed")).toEqual([]);
  });
});
