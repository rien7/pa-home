// An item says which agent does it; the one the owner gives it to is woken.

import { afterEach, expect, test } from "bun:test";
import type { TodoView } from "../../protocol/src/index.ts";
import { collectAgent, newest } from "../src/snapshot.ts";
import { until } from "./place.ts";
import { allDown, type Up, up } from "./up.ts";

afterEach(allDown);

/** `who` does it: the owner, or an agent by its id. */
const doer = (who: string) => (who === "owner" ? { by: "owner" as const } : { by: "agent" as const, agent: who });
const add = (u: Up, project: string, text: string, who = "work") => u.send({ kind: "todo_add", project, text, ...doer(who) });
const item = (u: Up, project: string, text: string): TodoView => u.host.projects.todosOf(project).find((t) => t.text === text)!;
const change = (u: Up, project: string, text: string, to: { text?: string; by?: "owner" | "agent"; agent?: string; done?: boolean }) => {
  const t = item(u, project, text);
  return u.send({ kind: "todo_change", project, todo: t.id, version: t.version, ...to });
};
/** What is written into an agent's chat, whether or not it was given it yet. */
const told = async (u: Up, agent = "work") => (await u.host.use(agent, (h) => newest(h.inbox, "chat", 100)))!.filter((e) => e.kind === "event" && e.author.id === "app").map((e) => e.text);
const withTodos = async (u: Up, name: string, agents = ["work"]) => {
  const id = await u.make(name, agents);
  await u.send({ kind: "plugin_mount", project: id, plugin: "todo", on: true });
  return id;
};

test("what the owner gives an agent wakes it, with the project and the item, not with what it says; and is no word of anyone else's", async () => {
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
  expect(input).toContain(`「老房翻新」的待办里有一件交给你做：${t.id}`);
  expect(input).not.toContain("约监理");
  expect(did.list).toContain(`${t.id}: 约监理 (you do it, the owner wrote it)`);
  expect(did.mine).toMatchObject({ ok: true });
});

test("it is for the agent alone: neither the chat nor its line in the list of chats shows it", async () => {
  const u = await up();
  await u.turn((call) => call("message_post", { text: "在" }));
  // Not running, it leaves what it is told unread, where the list would have it.
  for (const agent of ["work", "life"]) await u.send({ kind: "agent_pause", agent });
  await u.host.idle();
  /** Its line in the list of chats, once the agent has something unread there. */
  const chat = (agent: string) => u.shows((s) => s.streams.find((x) => x.agent === agent && x.id === "chat" && x.unread === 1), "it is there, unread");
  await add(u, "owner", "交物业费");
  await until(async () => (await told(u)).length === 1, "it is told");
  expect((await chat("work")).latest).toMatchObject({ text: "go on", author: u.host.owner().id });
  expect((await u.desk.history("work", "chat")).map((m) => m.text).join()).not.toContain("交给你做");
  // Nor where nobody wrote yet.
  await add(u, "owner", "订蛋糕", "life");
  await until(async () => (await told(u, "life")).length === 1, "it is told");
  expect(await chat("life")).not.toHaveProperty("latest");
});

test("in a long chat its line is still the last that was said to the agent, and the chat shows the newest", async () => {
  const u = await up();
  await u.turn((call) => call("message_post", { text: "在" }));
  await u.send({ kind: "agent_pause", agent: "work" });
  await u.host.idle();
  const owner = u.host.owner().id;
  const says = (author: string, n: number, text: string) => u.host.use("work", async (h) => {
    for (let i = 1; i <= n; i++) await h.inbox.append("chat", { author, body: { text: `${text} ${i}` } }, { basis: null });
  });
  await says(owner, 60, "第");
  const a = u.host.agents().find((x) => x.row.id === "work")!;
  // Read now: the desk's own may be from before what was said.
  const line = async () => (await collectAgent(a, a.hosted!)).streams.find((x) => x.id === "chat")?.latest;
  await add(u, "owner", "交物业费");
  await until(async () => (await told(u)).length === 1, "it is told");
  expect(await line()).toMatchObject({ text: "第 60", author: owner });
  const shown = (await u.desk.history("work", "chat")).map((m) => m.text);
  expect([shown.length, shown.at(-1)]).toEqual([49, "第 60"]);
  // Further back than is looked at at once.
  await says("work", 120, "我");
  await add(u, "owner", "订蛋糕");
  await until(async () => (await told(u)).at(-1)?.includes(item(u, "owner", "订蛋糕").id), "it is told");
  expect(await line()).toMatchObject({ text: "第 60", author: owner });
  // Not through all there is, for one line: then it has none.
  await says("work", 90, "又");
  await add(u, "owner", "寄合同");
  await until(async () => (await told(u)).at(-1)?.includes(item(u, "owner", "寄合同").id), "it is told");
  const reads = async (fails: boolean) => {
    const { inbox } = a.hosted!;
    let n = 0;
    const history: typeof inbox.history = (stream, o) => {
      if (stream !== "chat" || o.limit !== 50) return inbox.history(stream, o);
      n++;
      return fails ? Promise.reject(new Error("it cannot be read")) : inbox.history(stream, o);
    };
    const part = await collectAgent(a, Object.create(a.hosted!, { inbox: { value: { ...inbox, history } } }));
    const chat = part.streams.find((x) => x.id === "chat")!;
    expect(chat.unread).toBeGreaterThan(0);
    expect(chat).not.toHaveProperty("latest");
    return n;
  };
  // One is for the asks.
  expect(await reads(false)).toBe(1 + 4);
  expect(await reads(true)).toBe(1 + 1);
});

test("only the agent it is for is woken, whichever others take part", async () => {
  const u = await up();
  const both = await withTodos(u, "老房翻新", ["work", "life"]);
  await u.send({ kind: "plugin_mount", project: "home:work", plugin: "todo", on: true });
  await add(u, "owner", "交物业费");
  await add(u, "home:work", "整理模板");
  await add(u, both, "约监理", "life");
  await until(async () => (await told(u, "life")).length === 1 && (await told(u)).length === 2, "they are told");
  await until(() => u.told("home") > 0 && u.told("老房翻新", "life") > 0, "they are woken");
  await u.host.idle();
  expect(await told(u)).toEqual([`「我」（owner）的待办里有一件交给你做：${item(u, "owner", "交物业费").id}`, `你自己（home）的待办里有一件交给你做：${item(u, "home:work", "整理模板").id}`]);
  expect(await told(u, "life")).toEqual([`「老房翻新」的待办里有一件交给你做：${item(u, both, "约监理").id}`]);
  // Given on to the other, that one is.
  await change(u, both, "约监理", { agent: "work" });
  await until(async () => (await told(u)).length === 3, "it is told");
  expect(await told(u, "life")).toHaveLength(1);
});

test("an agent's item names one of those that take part; the owner's names none", async () => {
  const u = await up();
  const id = await withTodos(u, "老房翻新");
  const send = (project: string, more: object) => u.send({ kind: "todo_add", project, text: "约监理", ...more } as never);
  for (const [project, more] of [[id, { by: "agent" }], [id, { by: "agent", agent: "life" }], ["home:work", { by: "agent", agent: "life" }], ["owner", { by: "agent", agent: "nobody" }], [id, { by: "owner", agent: "work" }]] as const) {
    if (project === "home:work") await u.send({ kind: "plugin_mount", project, plugin: "todo", on: true });
    expect([more, await send(project, more)]).toMatchObject([more, { ok: false, code: "invalid" }]);
  }
  expect(await send("owner", { by: "agent", agent: "life" })).toEqual({ ok: true });
  await add(u, id, "量尺寸", "owner");
  expect(await change(u, id, "量尺寸", { by: "agent" })).toMatchObject({ code: "invalid" });
  expect(await change(u, id, "量尺寸", { by: "agent", agent: "work" })).toEqual({ ok: true });
  expect((await u.desk.actions())[0]!.did).toMatchObject({ kind: "todo_change", was: { by: "owner" }, now: { by: "agent", agent: "Work" } });
  // One that left keeps it, until the owner gives it to another.
  await u.send({ kind: "project_save", project: id, name: "老房翻新", agents: ["life"] });
  expect(await change(u, id, "量尺寸", { text: "量厨房" })).toEqual({ ok: true });
  expect(item(u, id, "量厨房").agent).toBe("work");
  expect(await change(u, id, "量厨房", { by: "owner" })).toEqual({ ok: true });
  expect(item(u, id, "量厨房")).not.toHaveProperty("agent");
  expect(await change(u, id, "量厨房", { by: "agent", agent: "work" })).toMatchObject({ code: "invalid" });
});

test("an agent means itself, or names another that takes part; what it gives another wakes nobody", async () => {
  const u = await up();
  const both = await withTodos(u, "老房翻新", ["work", "life"]);
  const one = await withTodos(u, "报价");
  const { did } = await u.turn(async (call) => {
    await call("project_open", { project: "老房翻新" });
    await call("project_open", { project: "报价" });
    return [
      await call("todo_add", { project: "老房翻新", text: "量尺寸", by: "agent" }),
      await call("todo_add", { project: "老房翻新", text: "约监理", by: "agent", agent: "life" }),
      await call("todo_add", { project: "报价", text: "问三家", by: "agent", agent: "Life" }),
      await call("todo_add", { project: "报价", text: "问三家", by: "owner", agent: "Work" }),
    ];
  });
  expect(did.map((r) => r.code ?? r.ok)).toEqual([true, true, "invalid_input", "invalid_input"]);
  expect(did[0]!.text).toContain("(you do it, you wrote it)");
  expect(did[1]!.text).toContain("(the agent Life does it, you wrote it)");
  expect(did[2]!.text).toContain("There are: Work");
  expect([item(u, both, "量尺寸").agent, item(u, both, "约监理").agent]).toEqual(["work", "life"]);
  expect(u.host.projects.todosOf(one)).toEqual([]);
  // What is another's stays so when only something else is said of it.
  const id = item(u, both, "约监理").id;
  await u.turn(async (call) => (await call("project_open", { project: "老房翻新" }), await call("todo_change", { project: "老房翻新", id, by: "agent", text: "约两次监理" })));
  expect(item(u, both, "约两次监理").agent).toBe("life");
  await u.turn((call) => call("todo_change", { project: "老房翻新", id, agent: "Work" }));
  expect(item(u, both, "约两次监理").agent).toBe("work");
  await u.host.idle();
  expect([await told(u), await told(u, "life")]).toEqual([[], []]);
});

test("told is what becomes the agent's to do, not what else the owner or an agent does to it", async () => {
  const u = await up();
  const id = await withTodos(u, "老房翻新");
  await add(u, id, "选瓷砖", "owner");
  await change(u, id, "选瓷砖", { text: "选地砖" });
  // Done already: there is nothing to do.
  await change(u, id, "选地砖", { done: true, by: "agent", agent: "work" });
  await change(u, id, "选地砖", { by: "owner", done: false });
  expect(await told(u)).toEqual([]);
  await change(u, id, "选地砖", { by: "agent", agent: "work", text: "选两种地砖" });
  await until(async () => (await told(u)).length === 1, "it is told");
  await change(u, id, "选两种地砖", { text: "选三种地砖", by: "agent", agent: "work" });
  await change(u, id, "选三种地砖", { done: true });
  await change(u, id, "选三种地砖", { done: false });
  const t = item(u, id, "选三种地砖");
  await u.send({ kind: "todo_remove", project: id, todo: t.id, version: t.version });
  // Back by undoing, it is as it was.
  expect(await u.send({ kind: "action_undo", id: (await u.desk.actions())[0]!.id })).toEqual({ ok: true });
  expect(item(u, id, "选三种地砖").agent).toBe("work");
  await u.turn((call) => call("todo_add", { project: "owner", text: "它自己记的", by: "agent" }));
  await u.host.idle();
  expect(await told(u)).toHaveLength(1);
  expect(await told(u, "life")).toEqual([]);
});

test("several soon after one another are one turn", async () => {
  const u = await up();
  const id = await withTodos(u, "老房翻新");
  const all = ["约监理", "量尺寸", "问报价"];
  const { input } = await u.turn((call) => call("message_post", { text: "好" }), "work", async () => {
    for (const text of all) await add(u, id, text);
  });
  for (const text of all) expect(input).toContain(item(u, id, text).id);
});

test("an agent that does not run is told once it does; a project that was put away wakes nobody", async () => {
  const u = await up();
  const id = await withTodos(u, "老房翻新");
  await u.send({ kind: "agent_pause", agent: "work" });
  await u.host.idle();
  expect(await add(u, id, "约监理")).toEqual({ ok: true });
  await u.host.idle();
  expect(await told(u)).toHaveLength(1);
  const { id: todo } = item(u, id, "约监理");
  expect(u.told(todo)).toBe(0);
  await u.send({ kind: "agent_resume", agent: "work" });
  await until(() => u.told(todo) > 0, "it is woken");
  await u.send({ kind: "project_archive", project: id });
  await add(u, id, "量尺寸");
  await u.host.idle();
  expect(await told(u)).toHaveLength(1);
});
