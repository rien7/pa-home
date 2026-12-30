import { afterEach, describe, expect, test } from "bun:test";
import type { PluginCode, PluginStore, ToolOutcome } from "../../../protocol/src/plugin.ts";
import { makePlugin } from "../daemon/index.ts";
import { fakeApi, fakeLody, memoryStore, until, where } from "./fake.ts";

const stops: (() => void)[] = [];
afterEach(() => {
  for (const s of stops.splice(0)) s();
});

async function setup(o: { values?: Record<string, string>; store?: PluginStore; fake?: ReturnType<typeof fakeLody> } = {}) {
  const fake = o.fake ?? fakeLody();
  const a = fakeApi(o);
  stops.push(a.stop);
  const code = (await makePlugin({ lody: fake.lody, backoff: [10] })(a.api)) as PluginCode;
  const call = (name: string, input: Record<string, unknown>, at = "chat-1"): Promise<ToolOutcome> =>
    code.tools.find((t) => t.name === name)!.run(input, { where: where(at), signal: new AbortController().signal });
  return { fake, ...a, code, call };
}

const ok = (r: ToolOutcome) => {
  if (!r.ok) throw new Error(r.error);
  return r as { ok: true; text: string; data?: any };
};

describe("lody plugin", () => {
  test("its tools, and what each may change", async () => {
    const { code } = await setup();
    expect(code.tools.map((t) => [t.name, t.effect])).toEqual([
      ["start", "write"],
      ["send", "write"],
      ["status", "read"],
      ["read", "read"],
      ["cancel", "write"],
      ["list", "read"],
    ]);
  });

  test("start answers at once; the end is told where it was asked, with the reply", async () => {
    const { fake, call, told } = await setup({ values: { LODY_WORKSPACE: "ws-b", LODY_MACHINE: "m-1" } });
    const r = ok(await call("start", { prompt: "Fix the build", title: "Build", local_project: "home" }, "chat-7"));
    const { session, turn } = r.data;
    expect(r.text).toContain(`lody://session/${session}?workspace=ws-b`);
    const create = fake.calls.find((c) => c[1] === "create")!;
    expect(create).toEqual(["session", "create", "--workspace", "ws-b", "--standalone", "--json", "--prompt-file", "-", "--title", "Build", "--machine", "m-1", "--local-project", "home"]);
    expect(fake.inputs[fake.calls.indexOf(create)]).toBe("Fix the build");
    await until(() => fake.following === 1);
    expect(fake.calls.at(-1)).toEqual(["session", "observe", "--workspace", "ws-b", "--all", "--follow", "--jsonl"]);
    expect(told).toEqual([]);

    fake.end(session, turn, "completed", "Fixed: the lockfile was stale.");
    fake.push({ type: "turn.finished", sessionId: session, userTurnId: turn, outcome: "completed", durationMs: 4200 });
    await until(() => told.length === 1);
    expect(told[0]!.where).toBe("chat-7");
    expect(told[0]!.text).toContain('Lody session "Build" is done after 4.2 s.');
    expect(told[0]!.text).toContain("Fixed: the lockfile was stale.");
    // Nothing left: following stops.
    await until(() => fake.following === 0);
    expect(ok(await call("list", {})).text).toBe("Nothing handed to Lody waits.");
  });

  test("no input has a field called project: pa-home calls a plugin's tools for a project by one of that name", async () => {
    const { code } = await setup();
    for (const t of code.tools) expect(Object.keys(t.input.properties ?? {})).not.toContain("project");
  });

  test("the agent of the owner's computer goes with it; one named for a call wins, and none goes to another computer", async () => {
    const { fake, call } = await setup({ values: { LODY_WORKSPACE: "ws-b", LODY_MACHINE: "m-1", LODY_AGENT: "ac-codex" } });
    ok(await call("start", { prompt: "a" }));
    ok(await call("start", { prompt: "b", agent: "Claude Code" }));
    ok(await call("start", { prompt: "c", machine: "m-2" }));
    ok(await call("start", { prompt: "d", role: "reviewer" }));
    const tail = (c: string[]) => c.slice(c.indexOf("-") + 1);
    expect(fake.calls.filter((c) => c[1] === "create").map(tail)).toEqual([
      ["--machine", "m-1", "--agent-config", "ac-codex"],
      ["--machine", "m-1", "--agent-config", "Claude Code"],
      ["--machine", "m-2"],
      ["--agent-role", "reviewer"],
    ]);
  });

  test("failed and cancelled are told so, without a reason it cannot read", async () => {
    const { fake, call, told } = await setup();
    const a = ok(await call("start", { prompt: "one" })).data;
    const b = ok(await call("start", { prompt: "two" })).data;
    await until(() => fake.following === 1);
    fake.end(a.session, a.turn, "failed");
    fake.push({ type: "turn.finished", sessionId: a.session, userTurnId: a.turn, outcome: "failed" });
    fake.end(b.session, b.turn, "canceled", "half");
    fake.push({ type: "turn.finished", sessionId: b.session, userTurnId: b.turn, outcome: "canceled", durationMs: 125_000 });
    await until(() => told.length === 2);
    expect(told[0]!.text).toStartWith(`Lody session ${a.session} failed.`);
    expect(told[0]!.text).toContain("Lody does not say why");
    expect(told[1]!.text).toStartWith(`Lody session ${b.session} was cancelled after 2 min.`);
    expect(told[1]!.text).toContain("half");
  });

  test("a turn that ended before it was followed: from the snapshot, with no turn.finished", async () => {
    const { fake, call, told } = await setup();
    const { session, turn } = ok(await call("start", { prompt: "quick" })).data;
    await until(() => fake.following === 1);
    // Ended between reads: no start, no finish, only the room's first snapshot.
    const seen = fake.end(session, turn, "completed", "done quickly");
    fake.push({ type: "snapshot", sessionId: session, session: { ...seen, source: "metadata", state: "unknown", latestTurn: undefined } });
    await Bun.sleep(30);
    expect(told).toEqual([]);
    fake.push({ type: "snapshot", sessionId: session, session: seen });
    await until(() => told.length === 1);
    expect(told[0]!.text).toContain("done quickly");
  });

  test("nothing is judged while Lody cannot read the session", async () => {
    const { fake, call, told } = await setup();
    const { session, turn } = ok(await call("start", { prompt: "x" })).data;
    await until(() => fake.following === 1);
    const seen = fake.end(session, turn, "completed", "r");
    fake.push({ type: "session.changed", sessionId: session, session: { ...seen, freshness: "unavailable" } });
    await Bun.sleep(30);
    expect(told).toEqual([]);
    fake.push({ type: "session.changed", sessionId: session, session: seen });
    await until(() => told.length === 1);
  });

  test("a message queued after another is told when its own turn ends", async () => {
    const { fake, call, told } = await setup();
    const first = ok(await call("start", { prompt: "first" })).data;
    fake.deliver("queued");
    const r = ok(await call("send", { session: first.session, prompt: "then this" }, "chat-2"));
    expect(r.text).toContain("queued");
    const second = r.data.turn;
    await until(() => fake.following === 1);
    fake.end(first.session, first.turn, "completed", "first done");
    fake.push({ type: "turn.finished", sessionId: first.session, userTurnId: first.turn, outcome: "completed" });
    await until(() => told.length === 1);
    expect(told[0]!.where).toBe("chat-1");
    fake.end(first.session, second, "completed", "second done");
    fake.push({ type: "turn.finished", sessionId: first.session, userTurnId: second, outcome: "completed" });
    await until(() => told.length === 2);
    expect(told[1]!.where).toBe("chat-2");
    expect(told[1]!.text).toContain("second done");
  });

  test("a steer: the turn it took over is told as cut short", async () => {
    const { fake, call, told } = await setup();
    const first = ok(await call("start", { prompt: "long" })).data;
    fake.deliver("steered");
    const r = ok(await call("send", { session: first.session, prompt: "also this", steer: true }));
    expect(fake.calls.find((c) => c[1] === "chat")).toContain("--steer");
    const by = r.data.turn;
    fake.end(first.session, first.turn, "completed", "partial");
    fake.push({ type: "turn.finished", sessionId: first.session, userTurnId: first.turn, outcome: "completed" });
    await until(() => told.length === 1);
    expect(told[0]!.text).toContain(`Another message (${by}) took over its turn`);
    fake.end(first.session, by, "completed", "whole");
    fake.push({ type: "turn.finished", sessionId: first.session, userTurnId: by, outcome: "completed" });
    await until(() => told.length === 2);
    expect(told[1]!.text).not.toContain("took over");
  });

  test("a session waiting for a permission is told once", async () => {
    const { fake, call, told } = await setup();
    const { session, turn } = ok(await call("start", { prompt: "x" })).data;
    await until(() => fake.following === 1);
    const s = fake.sessions.get(session)!;
    const seen = { sessionId: session, state: "waiting", freshness: "synced", source: "persisted", latestTurn: { userTurnId: turn, state: "running" }, activeTurns: [{ userTurnId: turn, state: "running" }] };
    s.state = "waiting";
    fake.push({ type: "session.changed", sessionId: session, session: seen });
    fake.push({ type: "session.changed", sessionId: session, session: seen });
    await until(() => told.length === 1);
    await Bun.sleep(30);
    expect(told.length).toBe(1);
    expect(told[0]!.text).toContain("waits for someone to allow");
    expect(ok(await call("list", {})).text).toContain("waiting for a permission");
  });

  test("following that ends is begun again, and each job looked at first", async () => {
    const { fake, call, told, logged } = await setup();
    const { session, turn } = ok(await call("start", { prompt: "x" })).data;
    await until(() => fake.following === 1);
    const looks = () => fake.calls.filter((c) => c[1] === "observe" && c[2] === session).length;
    expect(looks()).toBe(1);
    // It ended while nobody followed.
    fake.end(session, turn, "completed", "while away");
    fake.endFollowing();
    await until(() => told.length === 1);
    expect(looks()).toBe(2);
    expect(fake.follows).toBe(1);
    expect(logged.some((l) => l.includes("connection lost"))).toBe(true);
  });

  test("after a restart, what was kept is watched again", async () => {
    const store = memoryStore();
    const fake = fakeLody();
    const one = await setup({ store, fake });
    const a = ok(await one.call("start", { prompt: "a" }, "chat-a")).data;
    const b = ok(await one.call("start", { prompt: "b" }, "chat-b")).data;
    one.stop();
    await until(() => fake.following === 0);
    // Meanwhile: a is done; b gave way to a later turn that has a reply.
    fake.end(a.session, a.turn, "completed", "a done");
    const s = fake.sessions.get(b.session)!;
    s.entries.push({ id: "turn-later", role: "user", text: "later", timestamp: new Date().toISOString() });
    fake.end(b.session, "turn-later", "completed", "later done");
    s.activeTurns = [];
    const two = await setup({ store, fake });
    await until(() => two.told.length === 2);
    expect(two.told.map((t) => t.where).sort()).toEqual(["chat-a", "chat-b"]);
    expect(two.told.find((t) => t.where === "chat-b")!.text).toContain("ended before its reply was whole");
    expect(store.data.get("jobs/ws-b")).toEqual([]);
  });

  test("a session deleted in Lody is told so", async () => {
    const { fake, call, told } = await setup();
    const { session } = ok(await call("start", { prompt: "x" })).data;
    await until(() => fake.following === 1);
    fake.push({ type: "session.removed", sessionId: session });
    await until(() => told.length === 1);
    expect(told[0]!.text).toContain("was deleted in Lody");
  });

  test("jobs of another workspace wait for it", async () => {
    const store = memoryStore();
    const fake = fakeLody();
    const one = await setup({ store, fake });
    await one.call("start", { prompt: "x" });
    one.stop();
    const two = await setup({ store, fake, values: { LODY_WORKSPACE: "ws-a" } });
    expect(ok(await two.call("list", {})).text).toBe("Nothing handed to Lody waits.");
    expect((store.data.get("jobs/ws-b") as unknown[]).length).toBe(1);
  });

  test("without a workspace chosen, the tools say so and nothing is run", async () => {
    const { fake, call } = await setup({ values: {} });
    const r = await call("start", { prompt: "x" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("No Lody workspace is chosen");
    expect(fake.calls).toEqual([]);
  });

  test("Lody's errors come back as they are, to try again", async () => {
    const { fake, call } = await setup();
    fake.fail("session create", "Machine is offline");
    expect(await call("start", { prompt: "x" })).toEqual({ ok: false, error: "Lody: Machine is offline", retry: true });
  });

  test("status, read and cancel", async () => {
    const { fake, call } = await setup();
    const { session, turn } = ok(await call("start", { prompt: "do it" })).data;
    expect(ok(await call("status", { session })).text).toContain(`: running.\nLatest turn ${turn}: running.`);
    ok(await call("cancel", { session }));
    expect(fake.calls.find((c) => c[1] === "cancel")).toEqual(["session", "cancel", session, "--workspace", "ws-b", "--turn-id", `assistant:${turn}`, "--json"]);
    fake.end(session, turn, "canceled", "partly");
    expect(ok(await call("cancel", { session })).text).toContain("runs nothing now");
    const read = ok(await call("read", { session })).text;
    expect(read).toContain("do it");
    expect(read).toContain("[reply (not finished)");
  });

  test("the workspaces, computers and agents to choose from", async () => {
    const { code, fake } = await setup();
    const signal = new AbortController().signal;
    expect(await code.options!("LODY_WORKSPACE", {}, signal)).toEqual([
      { value: "ws-a", label: "Alpha" },
      { value: "ws-b", label: "Beta", default: true },
      { value: "ws-c", label: "gamma", default: true },
    ]);
    expect(await code.options!("LODY_MACHINE", { LODY_WORKSPACE: "ws-a" }, signal)).toEqual([
      { value: "m-1", label: "desk" },
      { value: "m-2", label: "laptop (offline)" },
      { value: "m-4", label: "far" },
    ]);
    await expect(code.options!("LODY_MACHINE", {}, signal)).rejects.toThrow("Choose LODY_WORKSPACE first.");
    expect(await code.options!("LODY_AGENT", { LODY_WORKSPACE: "ws-a", LODY_MACHINE: "m-1" }, signal)).toEqual([
      { value: "ac-claude", label: "Claude Code" },
      { value: "ac-codex", label: "Codex" },
    ]);
    expect(fake.calls.at(-1)).toEqual(["agent-config", "list", "--workspace", "ws-a", "--machine", "m-1", "--json", "--all-pages"]);
    await expect(code.options!("LODY_AGENT", { LODY_WORKSPACE: "ws-a" }, signal)).rejects.toThrow("Choose LODY_MACHINE first");
    expect(await code.options!("OTHER", {}, signal)).toEqual([]);
  });
});
