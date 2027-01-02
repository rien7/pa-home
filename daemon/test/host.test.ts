import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sqlTransaction } from "@rien7/agent/index";
import type { AgentSpec, AgentView, Command } from "../../protocol/src/index.ts";
import { importConfig } from "../src/config.ts";
import { demoRuntime, demoTools } from "../src/demo.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { type Host, newId } from "../src/host.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { openStore } from "../src/store.ts";
import { makePlace, type Place, until } from "./place.ts";

let place: Place;
let host: Host;
const GRACE_MS = 7 * 24 * 3_600_000;
let desk: Desk;

const start = (o: Parameters<Place["host"]>[0] = {}) => {
  host = place.host(o);
  desk = createDesk({ host, runtimes: createRuntimes({ list: [] }), settleMs: 5, tickMs: 100 });
};
const view = async (id: string): Promise<AgentView | undefined> => (await desk.snapshot()).agents.find((a) => a.id === id);
const inState = (id: string, state: AgentView["state"]) => until(async () => ((await view(id))?.state === state ? view(id) : null), `${id} is ${state}`);
const send = (c: Command) => desk.command(c);
const spec = (over: Partial<AgentSpec> = {}): AgentSpec => ({ name: "Work", tone: "blue", runtime: "demo", ...over });

beforeEach(() => {
  place = makePlace();
});
afterEach(async () => {
  await desk?.close();
  place.gone();
});

describe("making and changing an agent", () => {
  test("a new one starts at once, beside the others, and answers", async () => {
    place.add({ id: "life", name: "Life" });
    start();
    await inState("life", "running");
    const first = host.agents()[0]!.hosted;
    const made = await send({ kind: "agent_create", spec: spec({ name: "  Work PA " }) });
    expect(made).toEqual({ ok: true, agent: "work-pa-2" });
    expect(await inState("work-pa-2", "running")).toMatchObject({ name: "Work PA", version: 1, runtime: "demo" });
    expect(await view("work-pa-2")).not.toHaveProperty("host");
    // The one that was there was not touched.
    expect(host.agents()[0]!.hosted).toBe(first);
    expect(await send({ kind: "text", agent: "work-pa-2", text: "周六去吗？" })).toEqual({ ok: true });
    await until(async () => (await desk.snapshot()).asks.some((a) => a.agent === "work-pa-2"), "it asks");
  });

  test("settings it cannot take are refused by name", async () => {
    start();
    const refused = async (over: Record<string, unknown>) => {
      const r = await send({ kind: "agent_create", spec: { ...spec(), ...over } as AgentSpec });
      return r.ok ? "taken" : [r.code, r.field];
    };
    expect(await refused({ name: "  " })).toEqual(["invalid", "name"]);
    expect(await refused({ tone: "red" })).toEqual(["invalid", "tone"]);
    expect(await refused({ runtime: "" })).toEqual(["invalid", "runtime"]);
    expect(await refused({ cwd: "work" })).toEqual(["invalid", "cwd"]);
    expect(await refused({ cwd: join(place.dir, "nowhere") })).toEqual(["invalid", "cwd"]);
    expect(await refused({ maxWorkers: 0 })).toEqual(["invalid", "maxWorkers"]);
    expect(await refused({ look: { hat: "tall" } })).toEqual(["invalid", "look"]);
    expect(await refused({ look: { top: "crown" } })).toEqual(["invalid", "look"]);
    expect(await refused({ look: "ears" })).toEqual(["invalid", "look"]);
    expect((await desk.snapshot()).agents).toEqual([]);
  });

  test("an edit restarts only its agent, keeps its data, and names the version it was made on", async () => {
    place.add({ id: "work", name: "Work" });
    place.add({ id: "life", name: "Life" });
    start();
    await inState("work", "running");
    await inState("life", "running");
    await send({ kind: "text", agent: "work", text: "记住：用公司邮箱" });
    await until(async () => (await desk.snapshot()).memory.find((m) => m.agent === "work")?.lines === 1, "noted");
    const life = host.agents()[1]!.hosted;
    const work = host.agents()[0]!.hosted;

    expect(await send({ kind: "agent_update", agent: "work", version: 1, spec: spec({ name: "Office", maxWorkers: 2 }) })).toEqual({ ok: true });
    await host.idle();
    expect(await inState("work", "running")).toMatchObject({ name: "Office", version: 2, maxWorkers: 2 });
    expect(host.agents()[0]!.hosted).not.toBe(work);
    expect(host.agents()[1]!.hosted).toBe(life);
    expect((await desk.memory("home:work")).notes[0]?.lines.some((l) => l.text === "- 用公司邮箱")).toBe(true);
    // The chat knows it by its new name.
    expect((await host.agents()[0]!.hosted!.inbox.stream("chat"))?.members.map((m) => m.name)).toEqual(["Owner", "Office"]);

    // A second edit made on what is no longer the latest.
    expect(await send({ kind: "agent_update", agent: "work", version: 1, spec: spec({ name: "Other" }) })).toMatchObject({ ok: false, code: "changed" });
    expect((await view("work"))?.name).toBe("Office");
  });

  test("how hard it thinks and its service tier open its sessions; a change of them starts it again", async () => {
    const opened: { effort?: string; serviceTier?: string }[] = [];
    start({
      runtime: (_id, agent) => {
        const r = demoRuntime(agent, 30);
        // What the daemon asks of oar is kept; the scripted runtime takes no effort, so it opens without.
        const session: typeof r.session = (i, { effort, ...options }, c) => (opened.push({ effort, serviceTier: options.serviceTier }), r.session(i, options, c));
        return { runtime: { ...r, session }, extra: demoTools() };
      },
    });
    const made = await send({ kind: "agent_create", spec: spec({ model: "m-1", effort: " high ", serviceTier: "fast" }) });
    const id = made.ok ? made.agent! : "";
    expect(await inState(id, "running")).toMatchObject({ model: "m-1", effort: "high", serviceTier: "fast" });
    await send({ kind: "text", agent: id, text: "在吗" });
    const done = async () => (await desk.snapshot()).turns.filter((t) => t.agent === id && t.outcome === "completed").length;
    await until(async () => (await done()) > 0, "it answers");
    expect(opened.at(-1)).toEqual({ effort: "high", serviceTier: "fast" });

    const was = host.agents()[0]!.hosted;
    expect(await send({ kind: "agent_update", agent: id, version: 1, spec: spec({ model: "m-1", effort: "low" }) })).toEqual({ ok: true });
    await host.idle();
    const now = await inState(id, "running");
    expect(now?.effort).toBe("low");
    expect(now?.serviceTier).toBeUndefined();
    expect(host.agents()[0]!.hosted).not.toBe(was);
    const before = opened.length;
    const answered = await done();
    await send({ kind: "text", agent: id, text: "还在吗" });
    await until(async () => opened.length > before && (await done()) > answered, "it answers again");
    expect(opened.at(-1)).toEqual({ effort: "low", serviceTier: undefined });

    // `default` is the standard tier, which is no tier to ask for.
    const r = await send({ kind: "agent_update", agent: id, version: 2, spec: spec({ serviceTier: "default" }) });
    expect(r.ok ? null : [r.code, r.field]).toEqual(["invalid", "serviceTier"]);
  });

  test("a new face is only shown: no restart", async () => {
    place.add({ id: "work", name: "Work" });
    start();
    await inState("work", "running");
    const was = host.agents()[0]!.hosted;
    await send({ kind: "agent_update", agent: "work", version: 1, spec: spec({ tone: "violet" }) });
    await until(async () => (await view("work"))?.tone === "violet", "the new tone shows");
    expect(host.agents()[0]!.hosted).toBe(was);
  });

  test("the parts of a face are kept, those at their first left out, and shown without a restart", async () => {
    place.add({ id: "work", name: "Work" });
    start();
    await inState("work", "running");
    const was = host.agents()[0]!.hosted;
    await send({ kind: "agent_update", agent: "work", version: 1, spec: spec({ tone: "teal", look: { top: "ears", side: "none", shape: "ghost", eyes: "bar", move: "own" } }) });
    await until(async () => (await view("work"))?.tone === "teal", "the new face shows");
    expect((await view("work"))?.look).toEqual({ top: "ears", shape: "ghost", move: "own" });
    expect(place.store.agent("work")?.look).toEqual({ top: "ears", shape: "ghost", move: "own" });
    expect(host.agents()[0]!.hosted).toBe(was);
    await send({ kind: "agent_update", agent: "work", version: 2, spec: spec({ tone: "teal", look: { top: "none" } }) });
    await until(async () => (await view("work"))?.look === undefined, "no parts is none");
  });

  test("the owner's name reaches the chats", async () => {
    place.add({ id: "work", name: "Work" });
    start();
    await inState("work", "running");
    expect(await send({ kind: "owner_update", name: " Ann " })).toEqual({ ok: true });
    await until(async () => (await desk.snapshot()).owner.name === "Ann", "the name shows");
    expect((await host.agents()[0]!.hosted!.inbox.stream("chat"))?.members[0]).toMatchObject({ id: "owner", name: "Ann" });
    expect(await send({ kind: "owner_update", name: " " })).toMatchObject({ ok: false, code: "invalid", field: "name" });
  });
});

describe("pausing", () => {
  test("a paused agent stops, stays readable, takes edits to its notes but no messages, and stays paused over a restart", async () => {
    place.add({ id: "work", name: "Work" });
    start();
    await inState("work", "running");
    await send({ kind: "text", agent: "work", text: "记住：周会改到周三" });
    await until(async () => (await desk.snapshot()).memory[0]?.lines === 1, "noted");
    expect(await send({ kind: "agent_pause", agent: "work" })).toEqual({ ok: true });
    await inState("work", "paused");
    const s = await desk.snapshot();
    expect(s.memory[0]?.lines).toBe(1);
    expect(s.turns.length).toBeGreaterThan(0);
    expect((await desk.history("work", "chat"))[0]?.text).toBe("记住：周会改到周三");
    expect(await send({ kind: "text", agent: "work", text: "在吗" })).toMatchObject({ ok: false, code: "not_running" });
    const line = (await desk.memory("home:work")).notes[0]!.lines.find((l) => l.kind === "text")!;
    expect(await send({ kind: "memory_edit", project: "home:work", edits: [{ key: "MEMORY.md", index: line.index, was: line.text, text: "- 周会改到周四" }] })).toEqual({ ok: true });

    await desk.close();
    start();
    await host.idle();
    expect(await view("work")).toMatchObject({ state: "paused", up: false });
    expect((await desk.memory("home:work")).notes[0]!.lines.some((l) => l.text === "- 周会改到周四")).toBe(true);
    expect(await send({ kind: "agent_resume", agent: "work" })).toEqual({ ok: true });
    await inState("work", "running");
    expect(await send({ kind: "text", agent: "work", text: "发：好了" })).toEqual({ ok: true });
  });
});

describe("a runtime that cannot run it", () => {
  const broken = (installation: unknown, auth?: unknown) => {
    const now = { installation, auth };
    return {
      fix: now,
      runtime: (_: string, agent: Parameters<NonNullable<Parameters<Place["host"]>[0]>["runtime"] & {}>[1]) => {
        const r = demoRuntime(agent, 30);
        return { runtime: { ...r, installation: async () => now.installation, authStatus: async () => now.auth ?? { kind: "unknown" } } as never, extra: demoTools() };
      },
    };
  };
  const ok = { kind: "available", via: "bundled" };

  test("each reason is its own; what it has is readable; trying again after the fix runs it", async () => {
    place.add({ id: "work", name: "Work" });
    const b = broken({ kind: "not_found" });
    start({ runtime: b.runtime });
    expect((await inState("work", "error")).problem).toEqual({ kind: "runtime_missing" });
    expect((await desk.snapshot()).streams.map((x) => x.id)).toEqual(["chat"]);

    b.fix.installation = { kind: "unsupported", code: "version_unsupported", via: "executable", command: "x", reason: "needs 2.0" };
    await send({ kind: "agent_resume", agent: "work" });
    const old = await until(async () => { const v = await view("work"); return v?.problem?.kind === "runtime_unsupported" && v.problem; }, "this copy cannot be used");
    expect(old.detail).toBe("needs 2.0");

    b.fix.installation = ok;
    b.fix.auth = { kind: "logged_out", source: "x" };
    await send({ kind: "agent_resume", agent: "work" });
    await host.idle();
    await until(async () => (await view("work"))?.problem?.kind === "not_logged_in", "signed out");

    b.fix.auth = { kind: "logged_in", source: "x" };
    await send({ kind: "agent_resume", agent: "work" });
    const v = await inState("work", "running");
    expect(v.problem).toBeUndefined();
  });

  test("a runtime nobody knows is missing; the others run", async () => {
    place.add({ id: "work", name: "Work", runtime: "nope" });
    place.add({ id: "life", name: "Life" });
    start({ runtime: (id, agent) => (id === "demo" ? { runtime: demoRuntime(agent, 30) } : { runtime: undefined }) });
    expect((await inState("work", "error")).problem?.kind).toBe("runtime_missing");
    await inState("life", "running");
  });

  test("a turn that fails on a limit or a refused login shows as an error until one works", async () => {
    place.add({ id: "work", name: "Work" });
    let failure: string | null = "quota";
    start({
      runtime: (_, agent) => {
        const r = demoRuntime(agent, 30);
        // The scripted session, with turns that end as the provider would end them.
        return { runtime: r, extra: { ...demoTools(), plugins: [...demoTools().plugins] } };
      },
    });
    await inState("work", "running");
    const hosted = host.agents()[0]!.hosted!;
    const real = hosted.journal.list;
    hosted.journal.list = async (q) => {
      const turns = await real(q);
      const at = new Date(Date.now()).toISOString();
      return failure ? [{ turn: "t1", conversation: "lead", reason: "person", focus: ["chat"], startedAt: at, endedAt: at, outcome: "failed", failure, steps: [] } as never, ...turns] : turns;
    };
    expect((await inState("work", "error")).problem).toEqual({ kind: "quota" });
    failure = "auth";
    await until(async () => (await view("work"))?.problem?.kind === "not_logged_in", "its login was refused");
    expect((await view("work"))?.up).toBe(true);
    // It is up all the same: it takes what is said, and a turn may work.
    expect(await send({ kind: "text", agent: "work", text: "发：好了" })).toEqual({ ok: true });
    failure = null;
    await inState("work", "running");
  });
});

describe("removing", () => {
  test("exports first, keeps the data for the grace period, and can be taken back", async () => {
    place.add({ id: "work", name: "Work" });
    start();
    await inState("work", "running");
    await send({ kind: "text", agent: "work", text: "记住：用公司邮箱" });
    await until(async () => (await desk.snapshot()).memory[0]?.lines === 1, "noted");
    writeFileSync(join(place.dir, "agents/work/work/draft.txt"), "a draft");

    expect(await send({ kind: "agent_remove", agent: "work" })).toMatchObject({ ok: true, path: expect.stringContaining("/exports/work-") });
    const s = await until(async () => ((await desk.snapshot()).removed.length ? desk.snapshot() : null), "it is among the removed");
    expect(s.agents).toEqual([]);
    const gone = s.removed[0]!;
    expect(gone).toMatchObject({ id: "work", name: "Work" });
    expect(gone.purgeAt - gone.removedAt).toBe(GRACE_MS);
    expect(statSync(gone.export).mode & 0o777).toBe(0o600);

    // The export holds its settings, its data as of then, and its own work directory.
    const out = join(place.dir, "out");
    mkdirSync(out);
    expect(Bun.spawnSync(["tar", "-xzf", gone.export, "-C", out]).exitCode).toBe(0);
    expect(readdirSync(out).sort()).toEqual(["agent.db", "agent.json", "work"]);
    expect(await Bun.file(join(out, "work/draft.txt")).text()).toBe("a draft");
    expect((await Bun.file(join(out, "agent.json")).json()).agent).toMatchObject({ id: "work", name: "Work", runtime: "demo" });
    const db = new Database(join(out, "agent.db"), { readonly: true });
    expect((db.query("pragma integrity_check").get() as Record<string, string>).integrity_check).toBe("ok");
    db.close();

    expect(await send({ kind: "text", agent: "work", text: "在吗" })).toMatchObject({ ok: false, code: "not_found" });
    expect(await send({ kind: "agent_restore", agent: "work" })).toEqual({ ok: true });
    await inState("work", "running");
    expect((await desk.memory("home:work")).notes[0]!.lines.some((l) => l.text === "- 用公司邮箱")).toBe(true);
    expect((await desk.snapshot()).removed).toEqual([]);
  });

  test("after the grace period its data goes; the export, and a directory the owner chose, stay", async () => {
    const mine = join(place.dir, "mine");
    mkdirSync(mine);
    writeFileSync(join(mine, "keep.txt"), "mine");
    place.add({ id: "work", name: "Work", cwd: mine });
    let clock = Date.now();
    start({ now: () => clock });
    await inState("work", "running");
    await send({ kind: "agent_remove", agent: "work" });
    host.purge();
    expect(existsSync(join(place.dir, "agents/work/agent.db"))).toBe(true);
    const path = host.removed()[0]!.export;
    clock += GRACE_MS + 1;
    host.purge();
    expect(host.removed()).toEqual([]);
    expect(existsSync(join(place.dir, "agents/work"))).toBe(false);
    expect(existsSync(path)).toBe(true);
    expect(existsSync(join(mine, "keep.txt"))).toBe(true);
    expect(await send({ kind: "agent_restore", agent: "work" })).toMatchObject({ ok: false, code: "not_found" });
  });

  test("an agent that cannot be exported is not removed", async () => {
    place.add({ id: "work", name: "Work" });
    start();
    await inState("work", "running");
    // A file where the exports go.
    writeFileSync(join(place.dir, "exports"), "");
    expect((await send({ kind: "agent_remove", agent: "work" })).ok).toBe(false);
    await inState("work", "running");
    expect(host.removed()).toEqual([]);
  });
});

test("an agent that is stopped in the middle of a write of its is let finish it, and starts again on the same data", async () => {
  place.add({ id: "work", name: "Work" });
  start();
  await inState("work", "running");
  const { db, hosted } = host.agents()[0] as unknown as { db: Database; hosted: { close(): Promise<void> } };
  let over = false;
  // It comes as the agent has closed, which waits for the ones before.
  const close = hosted.close.bind(hosted);
  hosted.close = async () => {
    await close();
    void sqlTransaction(db, async () => {
      await Bun.sleep(50);
      over = true;
    });
  };
  expect(await send({ kind: "agent_pause", agent: "work" })).toEqual({ ok: true });
  expect(over).toBe(true);
  expect(await send({ kind: "agent_resume", agent: "work" })).toEqual({ ok: true });
  await inState("work", "running");
});

test("a write that never ends is given up when an agent is stopped, and it starts again on the same data", async () => {
  place.add({ id: "work", name: "Work" });
  start({ drainMs: 100 });
  await inState("work", "running");
  const { db, hosted } = host.agents()[0] as unknown as { db: Database; hosted: { close(): Promise<void> } };
  const close = hosted.close.bind(hosted);
  hosted.close = async () => {
    await close();
    void sqlTransaction(db, () => new Promise(() => undefined));
  };
  expect(await send({ kind: "agent_pause", agent: "work" })).toEqual({ ok: true });
  expect(() => db.query("select 1").get()).toThrow();
  expect(await send({ kind: "agent_resume", agent: "work" })).toEqual({ ok: true });
  await inState("work", "running");
});

test("ids come from the name's Latin letters, and are nobody else's, here or on another machine", () => {
  let n = 0;
  const tail = () => `x${++n}`;
  const none = () => false;
  expect(newId("Work PA", none, tail)).toBe("work-pa-x1");
  expect(newId("工作", none, tail)).toBe("agent-x2");
  expect(newId("2026 计划 B", none, tail)).toBe("b-x3");
  expect(newId("Work", (x) => x === "work-x4", tail)).toBe("work-x5");
  expect(newId("工作", none)).toMatch(/^agent-[a-z0-9]{4}$/);
  expect(newId("工作", none)).not.toBe(newId("工作", none));
});

describe("a config file", () => {
  test("is taken once; its agents keep their data where it was", async () => {
    const path = join(place.dir, "pa.config.json");
    const data = join(place.dir, "old");
    writeFileSync(path, JSON.stringify({ owner: { id: "me", name: "Ann" }, port: 4400, dataDir: data, agents: [{ id: "work", name: "Work", runtime: "demo", maxWorkers: 2 }, { id: "life", name: "Life", runtime: "demo", tone: "green" }] }));
    expect(importConfig(place.store, path, place.dir)).toEqual(["work", "life"]);
    expect(place.store.owner()).toEqual({ id: "me", name: "Ann" });
    expect(place.store.get("port")).toBe("4400");
    expect(place.store.agent("work")).toMatchObject({ name: "Work", tone: "blue", maxWorkers: 2, dir: join(data, "work"), version: 1 });
    start();
    await inState("life", "running");
    expect(existsSync(join(data, "life/agent.db"))).toBe(true);
    await send({ kind: "agent_update", agent: "work", version: 1, spec: spec({ name: "Office" }) });
    // Not read again: the store is what counts.
    expect(importConfig(place.store, path, place.dir)).toBeNull();
    expect(place.store.agent("work")?.name).toBe("Office");
  });
});

test("a store from a newer daemon is refused, not rewritten", () => {
  const path = join(place.dir, "newer.db");
  const db = new Database(path);
  db.run("pragma user_version = 99");
  db.close();
  expect(() => openStore(path)).toThrow("newer daemon");
  start();
});
