import { afterEach, expect, test } from "bun:test";
import { makePlace, until } from "./place.ts";
import { allDown, answer, type Call, down, lines, type Up, up, write } from "./up.ts";

afterEach(allDown);

const NAME = "老房翻新";
/** A project with a line of the owner's and an item of the agent's. */
const begin = async (u: Up) => {
  const id = await u.make(NAME);
  expect(await u.send({ kind: "plugin_mount", project: id, on: true, plugin: "todo" })).toMatchObject({ ok: true });
  await u.turn(async (call) => (await call("project_open", { project: NAME }), call("todo_add", { project: NAME, text: "量尺寸", by: "agent" })));
  await write(u, id, "- 预算八万");
  await u.send({ kind: "project_status", project: id, text: "等报价", version: 0 });
  return id;
};
const todos = (u: Up, id: string) => u.host.projects.todosOf(id).map((t) => t.text);
const open = (u: Up, id: string) => u.host.projects.opened("work").includes(id);
const hung = (u: Up, id: string) => u.host.projects.mounted(id, { plugin: "todo" });
/** Calls that are held as they are asked about every time, with the project closed after. */
const hold = async (u: Up, calls: [tool: string, input: object][]) => {
  const { did } = await u.turn(async (call: Call) => {
    await call("project_open", { project: NAME });
    await call("message_post", { text: `好的 ${crypto.randomUUID()}` });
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
const LINE: [string, object] = ["memory_ask_owner", { space: NAME, key: "MEMORY.md", old: "- 预算八万", new: "- 预算九万" }];
const OFF: [string, object] = ["plugin_unmount", { project: NAME, plugin: "todo" }];
const ALL = [LINE, OFF];
const allow = async (u: Up, n: number) => {
  for (let i = 0; i < n; i++) {
    const { id } = await answer(u, "allow");
    await u.shows((s) => s.asks.every((a) => a.id !== id || a.decision.state !== "open"), "it is answered");
  }
};
const DONE = ["MEMORY.md - 预算九万", "notes/status.md 等报价"];
const BEFORE = ["MEMORY.md - 预算八万", "notes/status.md 等报价"];

test("what the owner agreed to is done though the agent closed the project since; it stays closed, and any other call to it is refused", async () => {
  const u = await up();
  const id = await begin(u);
  await hold(u, ALL);
  expect(open(u, id)).toBe(false);
  await allow(u, ALL.length);
  await outcomes(u, ALL.length);
  expect((await lines(u, id)).sort()).toEqual(DONE);
  expect(hung(u, id)).toBe(false);
  expect(open(u, id)).toBe(false);
  const { did } = await u.turn(async (call) => [await call("memory_write", { space: NAME, key: "notes/b.md", content: "- x\n" }), await call("memory_read", { space: NAME, key: "MEMORY.md" }), await call("project_status", { project: NAME, text: "x" })]);
  expect(did.map((r) => r.code)).toEqual(["denied", "denied", "denied"]);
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
  expect(hung(b, id)).toBe(false);
}, 20_000);

test("nothing is done in a project that was put away, or that the agent was taken off, and that is said", async () => {
  for (const [how, why] of [["project_archive", `「${NAME}」已经收起来了`], ["left", `agent 已经不参与「${NAME}」了`]] as const) {
    const u = await up();
    const id = await begin(u);
    await hold(u, ALL);
    expect(await u.send(how === "left" ? { kind: "project_save", project: id, name: NAME, agents: ["life"] } : { kind: how, project: id })).toMatchObject({ ok: true });
    await allow(u, ALL.length);
    for (const said of await outcomes(u, ALL.length)) expect(said).toMatch(new RegExp(`^你允许的 .+ 没有执行：${why}$`));
    expect((await lines(u, id)).sort()).toEqual(BEFORE);
    expect(todos(u, id)).toEqual(["量尺寸"]);
    expect(hung(u, id)).toBe(true);
  }
}, 30_000);

test("it is done in the project it was held for, by whatever name that goes now", async () => {
  const u = await up();
  const id = await begin(u);
  await hold(u, ALL);
  await u.send({ kind: "project_save", project: id, name: "新房", agents: ["work"] });
  await allow(u, 1);
  await outcomes(u, 1);
  // Another has its name.
  const other = await u.make(NAME);
  await u.send({ kind: "plugin_mount", project: other, plugin: "todo", on: true });
  await allow(u, 1);
  await outcomes(u, 2);
  expect((await lines(u, id)).sort()).toEqual(DONE);
  expect([hung(u, id), hung(u, other)]).toEqual([false, true]);
  expect(await lines(u, other)).toEqual([]);
}, 20_000);
