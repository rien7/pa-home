// What the owner gives an agent to do wakes it.

import { afterEach, expect, test } from "bun:test";
import type { TodoView } from "../../protocol/src/index.ts";
import { until } from "./place.ts";
import { allDown, type Up, up } from "./up.ts";

afterEach(allDown);

const add = (u: Up, project: string, text: string, by: "owner" | "agent" = "agent") => u.send({ kind: "todo_add", project, text, by });
const item = (u: Up, project: string, text: string): TodoView => u.host.projects.todosOf(project).find((t) => t.text === text)!;
const change = (u: Up, project: string, text: string, to: { text?: string; by?: "owner" | "agent"; done?: boolean }) => {
  const t = item(u, project, text);
  return u.send({ kind: "todo_change", project, todo: t.id, version: t.version, ...to });
};
/** What is written into an agent's chat, whether or not it was given it yet. */
const told = async (u: Up, agent = "work") => (await u.host.use(agent, (h) => h.inbox.history("chat", { limit: 100 })))!.filter((e) => e.kind === "event" && e.author.id === "app").map((e) => e.text);
const withTodos = async (u: Up, name: string, agents = ["work"]) => {
  const id = await u.make(name, agents);
  await u.send({ kind: "plugin_mount", project: id, plugin: "todo", on: true });
  return id;
};

test("what the owner gives an agent wakes it, with the project, the item and what it says; and is no word of anyone else's", async () => {
  const u = await up();
  const id = await withTodos(u, "老房翻新");
  const { input, did } = await u.turn(async (call) => {
    await call("project_open", { project: "老房翻新" });
    const list = (await call("todo_list", { project: "老房翻新" })).text;
    // Nothing of others is in the turn: it writes as it does in one the owner began by a message.
    const mine = await call("todo_add", { project: "owner", text: "周四在家等监理", by: "owner" });
    await call("message_post", { text: "约好了" });
    return { list, mine };
  }, "work", () => add(u, id, "约监理"));
  const t = item(u, id, "约监理");
  expect(input).toContain(`「老房翻新」的待办里有一件交给 agent 做：${t.id}「约监理」`);
  expect(did.list).toContain(t.id);
  expect(did.mine).toMatchObject({ ok: true });
  // It is nobody's message in the chat.
  expect((await u.desk.history("work", "chat")).map((m) => m.text)).toEqual(["约好了"]);
});

test("about the owner every agent is woken, on an agent's own project that one, on another those that take part", async () => {
  const u = await up();
  const both = await withTodos(u, "老房翻新", ["work", "life"]);
  const one = await withTodos(u, "报价", ["life"]);
  await u.send({ kind: "plugin_mount", project: "home:work", plugin: "todo", on: true });
  await add(u, "owner", "交物业费");
  await add(u, "home:work", "整理模板");
  await add(u, both, "约监理");
  await add(u, one, "问三家");
  const said = (project: string, text: string) => `${item(u, project, text).id}「${text}」`;
  await until(async () => (await told(u, "life")).length === 3 && (await told(u)).length === 3, "they are told");
  expect(await told(u)).toEqual([
    `「我」（owner）的待办里有一件交给 agent 做：${said("owner", "交物业费")}。这个项目的其他 agent 也收到了：Life`,
    `Work 自己（home）的待办里有一件交给 agent 做：${said("home:work", "整理模板")}`,
    `「老房翻新」的待办里有一件交给 agent 做：${said(both, "约监理")}。这个项目的其他 agent 也收到了：Life`,
  ]);
  expect(await told(u, "life")).toEqual([
    `「我」（owner）的待办里有一件交给 agent 做：${said("owner", "交物业费")}。这个项目的其他 agent 也收到了：Work`,
    `「老房翻新」的待办里有一件交给 agent 做：${said(both, "约监理")}。这个项目的其他 agent 也收到了：Work`,
    `「报价」的待办里有一件交给 agent 做：${said(one, "问三家")}`,
  ]);
  await until(() => u.told("整理模板") > 0 && u.told("问三家", "life") > 0, "they are woken");
});

test("told is what becomes the agent's to do, not what else the owner or an agent does to it", async () => {
  const u = await up();
  const id = await withTodos(u, "老房翻新");
  await add(u, id, "选瓷砖", "owner");
  await change(u, id, "选瓷砖", { text: "选地砖" });
  // Done already: there is nothing to do.
  await change(u, id, "选地砖", { done: true, by: "agent" });
  await change(u, id, "选地砖", { by: "owner", done: false });
  expect(await told(u)).toEqual([]);
  await change(u, id, "选地砖", { by: "agent", text: "选两种地砖" });
  await until(async () => (await told(u)).length === 1, "it is told");
  expect((await told(u))[0]).toContain("「选两种地砖」");
  await change(u, id, "选两种地砖", { text: "选三种地砖" });
  await change(u, id, "选三种地砖", { done: true });
  await change(u, id, "选三种地砖", { done: false });
  const t = item(u, id, "选三种地砖");
  await u.send({ kind: "todo_remove", project: id, todo: t.id, version: t.version });
  // Back by undoing, it is as it was.
  expect(await u.send({ kind: "action_undo", id: (await u.desk.actions())[0]!.id })).toEqual({ ok: true });
  expect(item(u, id, "选三种地砖").by).toBe("agent");
  await u.turn((call) => call("todo_add", { project: "owner", text: "它自己记的", by: "agent" }));
  await u.host.idle();
  expect(await told(u)).toHaveLength(1);
  expect(await told(u, "life")).toEqual([]);
});

test("several soon after one another are one turn", async () => {
  const u = await up();
  const id = await withTodos(u, "老房翻新");
  const { input } = await u.turn((call) => call("message_post", { text: "好" }), "work", async () => {
    for (const text of ["约监理", "量尺寸", "问报价"]) await add(u, id, text);
  });
  for (const text of ["约监理", "量尺寸", "问报价"]) expect(input).toContain(`「${text}」`);
});

test("an agent that does not run is told once it does; a project that was put away wakes nobody", async () => {
  const u = await up();
  const id = await withTodos(u, "老房翻新");
  await u.send({ kind: "agent_pause", agent: "work" });
  await u.host.idle();
  expect(await add(u, id, "约监理")).toEqual({ ok: true });
  await u.host.idle();
  expect(await told(u)).toHaveLength(1);
  expect(u.told("约监理")).toBe(0);
  await u.send({ kind: "agent_resume", agent: "work" });
  await until(() => u.told("约监理") > 0, "it is woken");
  await u.send({ kind: "project_archive", project: id });
  await add(u, id, "量尺寸");
  await u.host.idle();
  expect(await told(u)).toHaveLength(1);
});
