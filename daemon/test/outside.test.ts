import type { ScriptedTurn } from "@botiverse/oar/testing";
import { afterEach, expect, test } from "bun:test";
import { fakeMcp } from "./mcp.ts";
import { makePlace, until } from "./place.ts";
import { allDown, answer, asked, type Call, down, lines, type Up, up, write } from "./up.ts";

afterEach(allDown);

const items = async (u: Up) => u.host.projects.todosOf("owner").map((t) => t.text);
const add = (call: Call, text: string, project = "owner") => call("todo_add", { project, text, by: "owner" });
const asks = async (u: Up) => (await u.see()).asks.filter((a) => a.decision.state === "open");
/** Someone else writes to the agent, in a conversation of their own. */
const from = async (u: Up, who: { id: string; name: string; kind?: "person" | "agent" }, text = "hi", mentions = ["work"]) => {
  const { inbox, owner } = u.host.agents().find((a) => a.row.id === "work")!.hosted!;
  await inbox.saveStream({ id: who.id, kind: "chat", members: [{ id: who.id, kind: who.kind ?? "person", name: who.name }, { id: owner, kind: "person" }, { id: "work", kind: "agent" }], bindings: [] });
  await inbox.append(who.id, { author: who.id, body: { text }, mentions }, { basis: null });
};
const ANN = { id: "ann", name: "Ann" };
/** Whether a turn in which this happened is asked about what it then writes. */
const held = async (u: Up, before: (call: Call, t: ScriptedTurn) => unknown, text: string) =>
  (
    await u.turn(async (call, t) => {
      // With an answer the kit has no reason to begin another turn by itself, which would go on with this one.
      await call("message_post", { text: `好的，${text}` });
      await before(call, t);
      return (await add(call, text)).code ?? "written";
    })
  ).did;

test("what someone else wrote began the turn: the owner is asked before something about them is written, and it is done as they answer", async () => {
  const u = await up();
  const { did } = await u.turn((call) => add(call, "给 Ann 转两千"), "work", () => from(u, ANN));
  expect(did).toMatchObject({ ok: false, code: "held" });
  const ask = await asked(u);
  expect(ask).toMatchObject({ agent: "work", stream: "chat", title: "Work 想在「我」的待办里加一条「给 Ann 转两千」（你来做）。这一轮它读了「Ann」写的话，所以先问你" });
  expect(ask.options.map((o) => o.label)).toEqual(["写进去", "不写", "不写，并停下"]);
  expect(await items(u)).toEqual([]);
  await answer(u, "allow");
  await until(async () => (await items(u)).length === 1, "it is written");
  expect(u.host.projects.todosOf("owner")).toMatchObject([{ text: "给 Ann 转两千", by: "owner", from: "work" }]);
  // Each one is asked about.
  expect((await u.turn((call) => add(call, "再转两千"), "work", () => from(u, ANN))).did).toMatchObject({ code: "held" });
  await answer(u, "deny");
  await until(async () => !(await asks(u)).length, "it is settled");
  expect(await items(u)).toEqual(["给 Ann 转两千"]);
});

test("a turn with only the owner's words in it, and what is on this machine, writes freely", async () => {
  const u = await up();
  const quiet = await held(u, async (call, t) => {
    await call("memory_read", { space: "owner", key: "MEMORY.md" });
    await call("context_search", { query: "go on", scope: "all" });
    for (const tool of ["Read", "Grep", "Glob", "Edit", "apply_patch", "TodoWrite", "mcp__agent__memory_read"]) await t.tool(tool, "{}");
  }, "交物业费");
  expect(quiet).toBe("written");
  expect(await asks(u)).toEqual([]);
});

test("called through the catalog, as a session does, it is the same; and the runtime's record of the agent's own calls is no tool from outside", async () => {
  const u = await up();
  const through = (call: Call, text: string) => call("tool_call", { name: "todo_add", input: { project: "owner", text, by: "owner" } });
  // One runtime gives them with the server's name, another without; both before the call is there.
  for (const name of ["mcp__agent__tool_call", "tool_call"]) {
    let got: { ok: boolean } | undefined;
    await u.turn(async (call, t) => (await call("message_post", { text: name }), t.tool(name, "{}", async () => void (got = await through(call, name)))));
    expect([name, got]).toMatchObject([name, { ok: true }]);
  }
  expect(await asks(u)).toEqual([]);
  expect((await u.turn((call) => through(call, "Ann 说的"), "work", () => from(u, ANN))).did).toMatchObject({ code: "held" });
  await answer(u, "allow");
  await until(async () => (await items(u)).includes("Ann 说的"), "it is written");
});

test("only what is about the owner is asked about: what is in a project or the agent's own is written", async () => {
  const u = await up();
  const id = await u.make("老房翻新");
  await u.send({ kind: "plugin_mount", project: id, plugin: "todo", on: true });
  const { did } = await u.turn(async (call) => {
    await call("project_open", { project: "老房翻新" });
    return [
      await add(call, "约监理", "老房翻新"),
      await call("memory_write", { key: "MEMORY.md", content: "- Ann 是监理\n" }),
      await call("memory_write", { space: "老房翻新", key: "MEMORY.md", content: "- Ann 是监理\n" }),
      await call("plugin_mount", { project: "home", plugin: "todo" }),
      // To read is not to write.
      await call("todo_list", { project: "owner" }),
      await call("memory_read", { space: "owner", key: "MEMORY.md" }),
      await call("memory_write", { space: "owner", key: "MEMORY.md", content: "- 住在杭州\n" }),
      await add(call, "交物业费"),
      await call("todo_add", { project: "Owner", text: "也算", by: "owner" }),
      await call("plugin_unmount", { project: "owner", plugin: "todo" }),
    ];
  }, "work", () => from(u, ANN));
  expect(did.map((r) => r.code ?? r.ok)).toEqual([true, true, true, true, true, "not_found", "held", "held", "held", "held"]);
});

test("the words of the ask say what would be written, and from where the turn had its words", async () => {
  const u = await up();
  await u.send({ kind: "todo_add", project: "owner", text: "交物业费", by: "owner" });
  await u.turn((call) => call("memory_write", { space: "owner", key: "notes/a.md", content: "- 周日不约人\n- 不吃香菜\n" }));
  const [t] = u.host.projects.todosOf("owner");
  const ann = "。这一轮它读了「Ann」写的话，所以先问你";
  const ask = async (tool: string, input: object, before?: (call: Call, t: ScriptedTurn) => unknown) => {
    const { did } = await u.turn(async (call, x) => (await before?.(call, x), call(tool, input)), "work", before ? undefined : () => from(u, ANN));
    expect(did).toMatchObject({ code: "held" });
    const a = await answer(u, "deny");
    await until(async () => !(await asks(u)).length, "it is settled");
    return [a.title, ...a.options.map((o) => o.label)];
  };
  const note = { space: "owner", key: "notes/a.md" };
  const web = async (call: Call, x: ScriptedTurn) => (await call("message_post", { text: "好" }), x.tool("WebFetch", "{}"));
  expect((await ask("todo_add", { project: "owner", text: "看链接", by: "agent" }, web))[0]).toBe("Work 想在「我」的待办里加一条「看链接」（agent 来做）。这一轮它用了外部工具 WebFetch，所以先问你");
  expect(await ask("memory_edit", { ...note, old: "- 不吃香菜", new: "- 不吃香菜\n- Ann 是朋友" })).toEqual([`Work 想在「我」的笔记里写上「Ann 是朋友」${ann}`, "写进去", "不写", "不写，并停下"]);
  expect(await ask("memory_edit", { ...note, old: "不吃香菜", new: "爱吃香菜" })).toEqual([`Work 想改「我」的笔记，去掉「不吃香菜」，写上「爱吃香菜」${ann}`, "改", "不改", "不改，并停下"]);
  expect(await ask("memory_delete", note)).toEqual([`Work 想从「我」的笔记里删掉「周日不约人」「不吃香菜」${ann}`, "删掉", "不删", "不删，并停下"]);
  expect(await ask("todo_change", { project: "owner", id: t!.id, done: true })).toEqual([`Work 想把「我」的待办「交物业费」标成做完了${ann}`, "改", "不改", "不改，并停下"]);
  expect((await ask("plugin_unmount", { project: "owner", plugin: "todo" }))[0]).toBe(`Work 想从「我」卸下待办${ann}`);
});

test("what cannot be done is said at once, and is nothing to ask the owner", async () => {
  const u = await up();
  await write(u, "owner", "- 住在杭州");
  const { did } = await u.turn(async (call) => [
    await call("memory_edit", { space: "owner", key: "MEMORY.md", old: "没有这句", new: "x" }),
    await call("memory_delete", { space: "owner", key: "notes/none.md" }),
    // A line of the owner's own has a way of its own to be asked about.
    await call("memory_edit", { space: "owner", key: "MEMORY.md", old: "杭州", new: "上海" }),
    await call("todo_remove", { project: "owner", id: "t-none" }),
  ], "work", () => from(u, ANN));
  expect(did.map((r) => r.code)).toEqual(["denied", "denied", "denied", "denied"]);
  expect(did[2]!.text).toContain("memory_ask_owner");
  expect(await asks(u)).toEqual([]);
  expect(await lines(u, "owner")).toEqual(["MEMORY.md - 住在杭州"]);
});

test("the runtime's own tools count, but for those that stay on this machine", async () => {
  const u = await up();
  for (const tool of ["WebFetch", "WebSearch", "Bash", "shell", "Task", "mcp__someone__look", "never_heard_of_it"]) expect([tool, await held(u, (_call, t) => t.tool(tool, "{}"), `用过 ${tool}`)]).toEqual([tool, "held"]);
  // It is of that turn: the next begins without it.
  expect(await held(u, () => undefined, "下一轮")).toBe("written");
}, 20_000);

test("a server's tools count, also one that says it only reads here, and not one that was not let through", async () => {
  const mcp = fakeMcp();
  try {
    const u = await up();
    expect(await u.send({ kind: "plugin_add", agent: "work", plugin: { name: "notes", at: mcp.url, values: [], ask: "always" } })).toMatchObject({ ok: true });
    await u.shows((s) => s.plugins[0]?.state === "idle", "it is there");
    // Asked about, and not run: nothing came from there.
    expect(await held(u, async (call) => expect(await call("notes-look")).toMatchObject({ code: "held" }), "没用成")).toBe("written");
    await answer(u, "deny");
    await u.send({ kind: "plugin_set", agent: "work", name: "notes", ask: "never" });
    await u.shows((s) => s.plugins[0]?.state === "idle" && s.plugins[0].ask === "never", "it is set");
    expect(await held(u, async (call) => expect(await call("notes-look")).toMatchObject({ ok: true }), "用了")).toBe("held");
    expect((await asked(u)).title).toContain("用了外部工具 notes-look");
  } finally {
    mcp.close();
  }
}, 20_000);

test("what someone wrote elsewhere counts once it is read, or is there unread", async () => {
  const u = await up();
  await from(u, ANN, "我是 Ann", []);
  expect(await held(u, () => undefined, "没读")).toBe("held");
  expect(await held(u, (call) => call("inbox_read", { target: "ann" }), "读了")).toBe("held");
  // Read, and nothing of it in this turn.
  expect(await held(u, () => undefined, "下一轮")).toBe("written");
  let ref = "";
  expect(await held(u, async (call) => {
    const found = await call("context_search", { query: "Ann", scope: "all" });
    ref = found.text.match(/inbox:entry\/[^"]+/)![0];
  }, "想起来")).toBe("held");
  expect(await held(u, async (call) => expect(await call("context_read", { ref })).toMatchObject({ ok: true }), "再看")).toBe("held");
  expect(await held(u, async (call) => expect(await call("context_resolve", { ref })).toMatchObject({ ok: true }), "再查")).toBe("held");
});

test("another agent, and a worker of its own, are others too", async () => {
  const u = await up();
  expect((await u.turn((call) => add(call, "它说的"), "work", () => from(u, { id: "ann-pa", name: "Ann 的 PA", kind: "agent" }))).did).toMatchObject({ code: "held" });
  expect((await asked(u)).title).toContain("读了「Ann 的 PA」写的话");

});

test("a worker of its own is another too, in the turn that has its report", async () => {
  const w = await up();
  const { did: started } = await w.turn((call) => call("task_start", { title: "查行情", brief: "只查这一项" }));
  const task = started.text.match(/task-\w+/)![0];
  await until(() => w.told("without a report") > 0, "the worker is done");
  const { inbox } = w.host.agents().find((a) => a.row.id === "work")!.hosted!;
  const by = `worker:${task}`;
  expect((await w.turn((call) => add(call, "它查到的"), "work", () => inbox.append(task, { author: by, body: { text: "涨了" }, mentions: ["work"] }, { basis: null }))).did).toMatchObject({ code: "held" });
  expect((await asked(w)).title).toContain("读了它派出去的 worker 写的话");
});

test("a turn that goes on with the one before has what that one had", async () => {
  const u = await up();
  let next: Promise<{ input: string; did: string }> | undefined;
  await u.turn(async (_call, t) => {
    await t.tool("WebFetch", "{}");
    // The owner had no answer in it, so the kit begins another by itself.
    next = u.turn(async (call) => (await add(call, "网页上说的")).code ?? "written", "work", async () => undefined);
  });
  const { input, did } = await next!;
  expect(input).toContain("The turn ended without a reply");
  expect(did).toBe("held");
  expect((await asked(u)).title).toContain("用了外部工具 WebFetch");
});

test("what the runtime left running, and began a turn with, is not the owner's word", async () => {
  const u = await up();
  let done: (() => void) | undefined;
  await u.turn(async (call, t) => {
    await call("message_post", { text: "在跑" });
    const job = t.task({ taskType: "shell", description: "build", background: true });
    done = () => job.end("completed", { summary: "ok" });
  });
  // While it runs, nothing is told of it.
  expect(await held(u, () => undefined, "还没跑完")).toBe("written");
  done!();
  expect(await held(u, () => undefined, "跑完了")).toBe("held");
  expect((await asked(u)).title).toContain("这一轮它接着后台跑完的事，所以先问你");
  expect(await held(u, () => undefined, "下一轮")).toBe("written");
});

test("what the owner agreed to is still good after a restart", async () => {
  const place = makePlace();
  const a = await up(place);
  await a.turn((call) => add(call, "给 Ann 回电话"), "work", () => from(a, ANN));
  await asked(a);
  await down(a);
  const b = await up(place);
  expect((await answer(b, "allow")).title).toContain("给 Ann 回电话");
  await until(async () => (await items(b)).length === 1, "it is written");
});
