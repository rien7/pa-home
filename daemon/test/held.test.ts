import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { OnProject } from "../../protocol/src/index.ts";
import { fakeMcp } from "./mcp.ts";
import { makePlace, until } from "./place.ts";
import { allDown, answer, type Call, down, lines, type Up, up, write } from "./up.ts";

let servers: ReturnType<typeof fakeMcp>[] = [];
afterEach(async () => {
  await allDown();
  for (const s of servers) s.close();
  servers = [];
});

const NAME = "老房翻新";
const SERVER = { plugin: "server", agent: "work", name: "notes" } as const;
/** A project where all is private, with a line of the owner's and an item of the agent's. */
const begin = async (u: Up, more: Exclude<OnProject, { plugin: "memory" }>[] = []) => {
  const id = await u.make(NAME);
  for (const what of [{ plugin: "todo" } as const, ...more]) expect(await u.send({ kind: "plugin_mount", project: id, on: true, ...what })).toMatchObject({ ok: true });
  await u.turn(async (call) => (await call("project_open", { project: NAME }), call("todo_add", { project: NAME, text: "量尺寸", by: "agent" })));
  await write(u, id, "- 预算八万");
  await u.send({ kind: "project_status", project: id, text: "等报价", version: 0 });
  for (const what of [{ plugin: "memory" } as const, { plugin: "todo" } as const, ...more]) expect(await u.send({ kind: "mount_set", project: id, private: true, ...what })).toEqual({ ok: true });
  return id;
};
const todos = (u: Up, id: string) => u.host.projects.todosOf(id).map((t) => t.text);
const open = (u: Up, id: string) => u.host.projects.opened("work").includes(id);
/** Calls that are held as the turn has something of the web in it, with the project closed after. */
const hold = async (u: Up, calls: [tool: string, input: object][]) => {
  const { did } = await u.turn(async (call: Call, t) => {
    await call("project_open", { project: NAME });
    await call("message_post", { text: `好的 ${crypto.randomUUID()}` });
    await t.tool("WebFetch", "{}");
    const all = [];
    for (const [tool, input] of calls) all.push(await call(tool, input));
    expect((await call("project_close", { project: NAME })).text).toBe(`${NAME} is closed.`);
    return all;
  });
  expect(did.map((r) => r.code)).toEqual(calls.map(() => "held"));
};
/** What the agent and the owner are told of a call that was agreed to. */
const outcomes = async (u: Up, n: number) => {
  const { inbox } = u.host.agents().find((a) => a.row.id === "work")!.hosted!;
  const all = async () => (await inbox.history("chat", { limit: 100 })).flatMap((e) => (e.data && "applied" in (e.data as object) ? [e.text ?? ""] : []));
  await until(async () => (await all()).length === n, `${n} were run`);
  return all();
};
const NOTE: [string, object] = ["memory_write", { space: NAME, key: "notes/tiles.md", content: "- 选了灰色\n" }];
const STATUS: [string, object] = ["project_status", { project: NAME, text: "开工了" }];
const TODO: [string, object] = ["todo_add", { project: NAME, text: "买瓷砖", by: "agent" }];
const LINE: [string, object] = ["memory_ask_owner", { space: NAME, key: "MEMORY.md", old: "- 预算八万", new: "- 预算九万" }];
const ALL = [NOTE, STATUS, TODO, LINE];
const allow = async (u: Up, n: number) => {
  for (let i = 0; i < n; i++) {
    const { id } = await answer(u, "allow");
    await u.shows((s) => s.asks.every((a) => a.id !== id || a.decision.state !== "open"), "it is answered");
  }
};
const DONE = ["MEMORY.md - 预算九万", "notes/status.md 开工了", "notes/tiles.md - 选了灰色"];
const BEFORE = ["MEMORY.md - 预算八万", "notes/status.md 等报价"];

test("what the owner agreed to is done though the agent closed the project since; it stays closed, and any other call to it is refused", async () => {
  const u = await up();
  const id = await begin(u);
  await hold(u, ALL);
  expect(open(u, id)).toBe(false);
  await allow(u, ALL.length);
  await outcomes(u, ALL.length);
  expect((await lines(u, id)).sort()).toEqual(DONE);
  expect(todos(u, id)).toEqual(["量尺寸", "买瓷砖"]);
  expect(open(u, id)).toBe(false);
  const { did } = await u.turn(async (call) => [await call("memory_write", { space: NAME, key: "notes/b.md", content: "- x\n" }), await call("memory_read", { space: NAME, key: "MEMORY.md" }), await call("project_status", { project: NAME, text: "x" }), await call("todo_add", { project: NAME, text: "x", by: "agent" })]);
  expect(did.map((r) => r.code)).toEqual(["denied", "denied", "denied", "denied"]);
}, 20_000);

test("so it is in another context, and after a restart", async () => {
  const place = makePlace();
  const a = await up(place);
  const id = await begin(a);
  await hold(a, ALL);
  await a.anew();
  await down(a);
  const b = await up(place);
  await allow(b, ALL.length);
  await outcomes(b, ALL.length);
  expect((await lines(b, id)).sort()).toEqual(DONE);
  expect(todos(b, id)).toEqual(["量尺寸", "买瓷砖"]);
}, 20_000);

test("where a project stands is not written over what came since the owner was asked", async () => {
  const u = await up();
  const id = await begin(u);
  await hold(u, [STATUS]);
  const { version } = (await u.desk.memory(id)).notes.find((n) => n.key === "notes/status.md")!;
  expect(await u.send({ kind: "project_status", project: id, text: "主人改了", version })).toEqual({ ok: true });
  await allow(u, 1);
  expect((await outcomes(u, 1))[0]).toBe(`你允许的 改现状 没有执行：「${NAME}」的现状在问主人之后又改过，先打开看看现在写的是什么`);
  expect(await lines(u, id)).toContain("notes/status.md 主人改了");
});

test("nor when the agent opened the project again, and so knows what came since", async () => {
  const u = await up();
  const id = await begin(u);
  await hold(u, [STATUS]);
  const { version } = (await u.desk.memory(id)).notes.find((n) => n.key === "notes/status.md")!;
  expect(await u.send({ kind: "project_status", project: id, text: "主人改了", version })).toEqual({ ok: true });
  await u.anew();
  expect((await u.turn((call) => call("project_open", { project: NAME }))).did.text).toContain("主人改了");
  await allow(u, 1);
  expect((await outcomes(u, 1))[0]).toBe(`你允许的 改现状 没有执行：「${NAME}」的现状在问主人之后又改过，先打开看看现在写的是什么`);
  expect(await lines(u, id)).toContain("notes/status.md 主人改了");
  // As it was when the owner was asked, it is written, and the agent may go on from it.
  await u.turn(async (call, t) => {
    await call("message_post", { text: "好的" });
    await t.tool("WebFetch", "{}");
    expect((await call("project_status", { project: NAME, text: "收尾了" })).code).toBe("held");
  });
  await allow(u, 1);
  await outcomes(u, 2);
  expect(await lines(u, id)).toContain("notes/status.md 收尾了");
  expect((await u.turn((call) => call("project_status", { project: NAME, text: "做完了" }))).did.ok).toBe(true);
}, 20_000);

test("the owner agrees to two that were held together: the second is written over the first, as they saw both, in whatever order; what they wrote themselves is not", async () => {
  const u = await up();
  const id = await begin(u);
  const two: [string, object][] = [STATUS, ["project_status", { project: NAME, text: "贴完砖了" }]];
  await hold(u, two);
  await allow(u, 2);
  for (const said of await outcomes(u, 2)) expect(said).not.toContain("没有执行");
  expect(["notes/status.md 开工了", "notes/status.md 贴完砖了"]).toContain((await lines(u, id)).find((l) => l.startsWith("notes/status.md"))!);
  await hold(u, two);
  await allow(u, 1);
  await outcomes(u, 3);
  const { version } = (await u.desk.memory(id)).notes.find((n) => n.key === "notes/status.md")!;
  expect(await u.send({ kind: "project_status", project: id, text: "主人改了", version })).toEqual({ ok: true });
  await allow(u, 1);
  expect((await outcomes(u, 4)).at(-1)).toContain("没有执行");
  expect(await lines(u, id)).toContain("notes/status.md 主人改了");
}, 20_000);

test("one that was held before it was kept what it is written over goes by what the agent has read, as any other", async () => {
  const u = await up();
  const id = await begin(u);
  const forget = () => {
    const db = new Database(join(u.place.dir, "host.db"));
    expect(db.query("update held_calls set was = null").run().changes).toBeGreaterThan(0);
    db.close();
  };
  await hold(u, [STATUS]);
  forget();
  await allow(u, 1);
  expect((await outcomes(u, 1))[0]).toContain("is not open");
  expect(await lines(u, id)).toContain("notes/status.md 等报价");
  await hold(u, [STATUS]);
  forget();
  await u.turn((call) => call("project_open", { project: NAME }));
  await allow(u, 1);
  await outcomes(u, 2);
  expect(await lines(u, id)).toContain("notes/status.md 开工了");
}, 20_000);

test("what the owner agreed to in the agent's own notes is written there, also when the call names them", async () => {
  const u = await up();
  await begin(u);
  await u.send({ kind: "mount_set", project: "home:work", plugin: "memory", private: true });
  await hold(u, [["memory_write", { space: "home", key: "notes/a.md", content: "- 先看图纸\n" }], ["memory_write", { space: "home", key: "notes/status.md", content: "- 自己的\n" }]]);
  await allow(u, 2);
  for (const said of await outcomes(u, 2)) expect(said).not.toContain("error");
  expect((await lines(u, "home:work")).sort()).toEqual(["notes/a.md - 先看图纸", "notes/status.md - 自己的"]);
  expect((await u.turn((call) => call("memory_read", { key: "notes/a.md" }))).did.text).toContain("先看图纸");
}, 20_000);

test("nothing is done in a project that was put away, or that the agent was taken off, and that is said", async () => {
  for (const [how, why] of [["project_archive", `「${NAME}」已经收起来了`], ["left", `agent 已经不参与「${NAME}」了`]] as const) {
    const u = await up();
    const id = await begin(u);
    const all = [...ALL, ["plugin_unmount", { project: NAME, plugin: "todo" }] as [string, object]];
    await hold(u, all);
    expect(await u.send(how === "left" ? { kind: "project_save", project: id, name: NAME, agents: ["life"] } : { kind: how, project: id })).toMatchObject({ ok: true });
    await allow(u, all.length);
    for (const said of await outcomes(u, all.length)) expect(said).toMatch(new RegExp(`^你允许的 .+ 没有执行：${why}$`));
    expect((await lines(u, id)).sort()).toEqual(BEFORE);
    expect(todos(u, id)).toEqual(["量尺寸"]);
    expect((await u.see()).projects.find((p) => p.id === id)!.mounts.map((m) => m.plugin)).toContain("todo");
  }
}, 30_000);

test("it is done in the project it was held for, by whatever name that goes now", async () => {
  const u = await up();
  const id = await begin(u);
  await hold(u, ALL);
  await u.send({ kind: "project_save", project: id, name: "新房", agents: ["work"] });
  await allow(u, 2);
  await outcomes(u, 2);
  // Another has its name.
  const other = await u.make(NAME);
  await u.send({ kind: "plugin_mount", project: other, plugin: "todo", on: true });
  await allow(u, 2);
  await outcomes(u, 4);
  expect((await lines(u, id)).sort()).toEqual(DONE);
  expect(todos(u, id)).toEqual(["量尺寸", "买瓷砖"]);
  expect([await lines(u, other), todos(u, other)]).toEqual([[], []]);
  // With that one open the name is that one's to the memory tools. An item is changed where it is.
  const item = u.host.projects.todosOf(id)[0]!.id;
  await u.turn(async (call, t) => {
    await call("project_open", { project: "新房" });
    await call("message_post", { text: "好" });
    await t.tool("WebFetch", "{}");
    expect((await call("memory_write", { space: "新房", key: "notes/c.md", content: "- 三\n" })).code).toBe("held");
    expect((await call("todo_change", { project: "新房", id: item, done: true })).code).toBe("held");
  });
  await u.send({ kind: "project_save", project: id, name: "旧房", agents: ["work"] });
  await u.send({ kind: "project_save", project: other, name: "新房", agents: ["work"] });
  await u.send({ kind: "mount_set", project: other, plugin: "todo", private: true });
  await u.turn((call) => call("project_open", { project: "新房" }));
  await allow(u, 2);
  expect(await outcomes(u, 6)).toContain("你允许的 改笔记 没有执行：「新房」现在是另一个项目的名字，原来那个改叫「旧房」了");
  expect([await lines(u, other), (await lines(u, id)).sort()]).toEqual([[], DONE]);
  expect(u.host.projects.todosOf(id).filter((t) => t.doneAt).map((t) => t.id)).toEqual([item]);
}, 20_000);

test("a server's call is the same: done where the project was closed, not where it was put away, and that is said", async () => {
  const mcp = fakeMcp();
  servers.push(mcp);
  const u = await up();
  expect(await u.send({ kind: "plugin_add", agent: "work", plugin: { name: "notes", at: mcp.url, values: [], ask: "never" } })).toMatchObject({ ok: true });
  await u.shows((s) => s.plugins[0]?.state === "idle" && s.agents.every((a) => a.state === "running"), "it has the server");
  const id = await begin(u, [SERVER]);
  await hold(u, [["notes-add", { text: "一", project: NAME }]]);
  await allow(u, 1);
  await outcomes(u, 1);
  expect(mcp.state.calls.length).toBe(1);
  await hold(u, [["notes-add", { text: "二", project: NAME }]]);
  await u.send({ kind: "project_archive", project: id });
  await allow(u, 1);
  expect((await outcomes(u, 2)).at(-1)).toBe("你允许的 notes-add 没有执行：它要用在的那个项目收起来了，或者 agent 不再参与，或者那里用不了这个工具了");
  expect(mcp.state.calls.length).toBe(1);
  // With nowhere else to use it the kit says so in other words.
  await u.send({ kind: "project_restore", project: id });
  await hold(u, [["notes-add", { text: "三", project: NAME }]]);
  await u.send({ kind: "plugin_mount", project: "home:work", on: false, ...SERVER });
  await u.send({ kind: "project_archive", project: id });
  await allow(u, 1);
  expect((await outcomes(u, 3)).at(-1)).toContain("没有执行：它要用在的那个项目收起来了");
  expect(mcp.state.calls.length).toBe(1);
}, 20_000);
