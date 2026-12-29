import { afterEach, expect, test } from "bun:test";
import { TODO_MAX, type MountView, type TodoView } from "../../protocol/src/index.ts";
import { MOST_TODOS } from "../src/todos.ts";
import { fakeMcp } from "./mcp.ts";
import { makePlace, until } from "./place.ts";
import { allDown, type Call, down, lines, type Up, up, write } from "./up.ts";

afterEach(allDown);

const mounts = async (u: Up, id: string) => (await u.see()).projects.find((p) => p.id === id)!.mounts;
const names = async (u: Up, id: string) => (await mounts(u, id)).map((m) => m.plugin);
const todos = async (u: Up, id: string): Promise<TodoView[]> => (await mounts(u, id)).flatMap((m): TodoView[] => (m.plugin === "todo" ? m.items : []));
const texts = async (u: Up, id: string) => (await todos(u, id)).map((t) => `${t.text}/${t.by}/${t.from ?? "you"}${t.doneAt ? "/done" : ""}`);
const last = async (u: Up) => (await u.desk.actions())[0]!;
const undo = async (u: Up) => u.send({ kind: "action_undo", id: (await u.desk.actions()).find((a) => a.undo)!.id });
/** What an agent did is shown a moment later. */
const soon = async <T>(get: () => Promise<T>, what: T) => {
  await until(async () => Bun.deepEquals(await get(), what), "it is shown", 1500).catch(() => undefined);
  expect<unknown>(await get()).toEqual(what);
};
const hang = (u: Up, project: string, on = true, plugin: "memory" | "todo" = "todo") => u.send({ kind: "plugin_mount", project, plugin, on });
const add = async (u: Up, project: string, text: string, by: "owner" | "agent" = "owner") => {
  expect(await u.send({ kind: "todo_add", project, text, by })).toEqual({ ok: true });
  return (await todos(u, project)).find((t) => t.text === text)!;
};
const codes = (all: { ok: boolean; code?: string }[]) => all.map((r) => r.code ?? r.ok);
const listed = async (call: Call, project?: string) => (await call("todo_list", project === undefined ? {} : { project })).text;

test("a new project has its notes; there are todos about the owner; what else an agent has hangs on its own", async () => {
  const mcp = fakeMcp();
  try {
    const u = await up();
    const id = await u.make("老房翻新");
    expect([await names(u, "owner"), await names(u, "home:work"), await names(u, id)]).toEqual([["memory", "todo"], ["memory"], ["memory"]]);
    expect(await u.send({ kind: "plugin_add", agent: "work", plugin: { name: "notes", at: mcp.url, values: [], ask: "writes" } })).toMatchObject({ ok: true });
    const s = await u.shows((s) => s.plugins.length === 1 && s, "it has a server");
    expect(s.plugins[0]!.mounts).toEqual(["home:work"]);
    const of = (id: string): MountView[] => s.projects.find((p) => p.id === id)!.mounts.filter((m) => m.plugin === "server");
    expect([of("home:work"), of("home:life"), of("owner"), of(id)]).toEqual([[{ plugin: "server", agent: "work", name: "notes" }], [], [], []]);
    // It cannot be hung elsewhere: that is the kit's to give.
    expect(await u.send({ kind: "plugin_mount", project: id, plugin: "notes" as never, on: true })).toMatchObject({ ok: false, code: "unsupported" });
    // Its tools would be listed as the todos'.
    expect(await u.send({ kind: "plugin_add", agent: "work", plugin: { name: "todo", at: mcp.url, values: [], ask: "writes" } })).toMatchObject({ ok: false });
  } finally {
    mcp.close();
  }
});

test("the owner hangs todos on a project and takes them off; what is there stays, and each is noted and undone", async () => {
  const u = await up();
  const id = await u.make("老房翻新");
  expect(await u.send({ kind: "todo_add", project: id, text: "约监理", by: "owner" })).toMatchObject({ ok: false, code: "not_found" });
  expect(await hang(u, id)).toEqual({ ok: true });
  expect(await last(u)).toMatchObject({ did: { kind: "plugin_mount", plugin: "todo", on: true, project: "老房翻新" }, undo: true });
  expect((await last(u)).did).not.toHaveProperty("self");
  await add(u, id, "约监理");
  expect(await hang(u, id, false)).toEqual({ ok: true });
  await soon(() => names(u, id), ["memory"]);
  expect(await undo(u)).toEqual({ ok: true });
  await soon(() => texts(u, id), ["约监理/owner/you"]);
  // Done again as it is, it is nothing.
  const n = (await u.desk.actions()).length;
  expect(await hang(u, id)).toEqual({ ok: true });
  expect((await u.desk.actions()).length).toBe(n);
  expect(await hang(u, "p-none")).toMatchObject({ ok: false, code: "not_found" });
  expect(await hang(u, "home:nobody")).toMatchObject({ ok: false, code: "not_found" });
  expect(await hang(u, "home:work")).toEqual({ ok: true });
  expect(await last(u)).toMatchObject({ agent: { id: "work" }, did: { kind: "plugin_mount" } });
});

test("notes are taken off a project, not off the owner's or an agent's own; without them it is opened all the same", async () => {
  const u = await up();
  const id = await u.make("老房翻新");
  await write(u, id, "- 预算二十万");
  await u.send({ kind: "project_status", project: id, text: "等验收", version: 0 });
  for (const fixed of ["owner", "home:work"]) expect(await hang(u, fixed, false, "memory")).toMatchObject({ ok: false, code: "unsupported" });
  await hang(u, id);
  await add(u, id, "约监理");
  await u.turn((call) => call("project_open", { project: "老房翻新" }));
  expect(await hang(u, id, false, "memory")).toEqual({ ok: true });
  await soon(() => names(u, id), ["todo"]);
  expect((await u.project("老房翻新")).status).toBeUndefined();
  // Answered, so that the kit begins no turn by itself after it, still in the old session.
  const { did } = await u.turn(async (call) => {
    await call("message_post", { text: "好" });
    return [
      await call("project_open", { project: "老房翻新" }),
      await call("project_status", { project: "老房翻新", text: "x" }),
      await call("memory_read", { space: "老房翻新", key: "MEMORY.md" }),
      await call("memory_write", { space: "老房翻新", key: "MEMORY.md", content: "- x\n" }),
      await call("memory_ask_owner", { space: "老房翻新", key: "MEMORY.md", old: "- 预算二十万" }),
    ];
  });
  expect(codes(did)).toEqual([true, "denied", "denied", "denied", "denied"]);
  expect(did[0]!.text).toContain("约监理");
  expect(did[0]!.text).not.toContain("预算二十万");
  await u.anew();
  const { system, input } = await u.turn();
  expect(system + input).toContain("老房翻新");
  expect(system + input).not.toContain("等验收");
  expect(await hang(u, id, true, "memory")).toEqual({ ok: true });
  expect(await lines(u, id)).toContain("MEMORY.md - 预算二十万");
  expect((await u.project("老房翻新")).status?.text).toBe("等验收");
});

test("an agent hangs a plugin on a project itself: the owner sees it, and undoes it", async () => {
  const u = await up();
  const id = await u.make("老房翻新");
  await u.make("别人的", ["life"]);
  const { did } = await u.turn(async (call) => [
    await call("todo_add", { project: "home", text: "周五交报表", by: "agent" }),
    await call("plugin_mount", { project: "home", plugin: "todo" }),
    await call("todo_add", { project: "home", text: "周五交报表", by: "agent" }),
    // It need not be open for that.
    await call("plugin_mount", { project: "老房翻新", plugin: "todo" }),
    await call("plugin_mount", { project: "老房翻新", plugin: "todo" }),
    await call("plugin_mount", { project: "别人的", plugin: "todo" }),
    await call("plugin_mount", { project: "老房翻新", plugin: "notes" }),
  ]);
  expect(codes(did)).toEqual(["denied", true, true, true, true, "not_found", "invalid_input"]);
  expect(did[0]!.text).toContain("plugin_mount");
  await soon(() => names(u, id), ["memory", "todo"]);
  const [b, a, ...rest] = await u.desk.actions();
  expect([a, b].map((x) => [x!.agent?.id, x!.did, x!.undo])).toEqual([
    ["work", { kind: "plugin_mount", plugin: "todo", on: true, self: true }, true],
    ["work", { kind: "plugin_mount", plugin: "todo", on: true, self: true, project: "老房翻新" }, true],
  ]);
  expect(rest.filter((x) => x.did.kind === "plugin_mount")).toEqual([]);
  expect(await undo(u)).toEqual({ ok: true });
  await soon(() => names(u, id), ["memory"]);
});

test("an agent takes a plugin off again, but not what holds something of the owner's", async () => {
  const u = await up();
  const id = await u.make("老房翻新");
  await hang(u, id);
  const off = (plugin: string, project = "老房翻新") => u.turn((call) => call("plugin_unmount", { project, plugin })).then((t) => t.did);
  const mine = await add(u, id, "选瓷砖");
  expect(await off("todo")).toMatchObject({ ok: false, code: "denied" });
  await u.send({ kind: "todo_change", project: id, todo: mine.id, version: mine.version, done: true });
  // What an agent wrote for the owner to do is theirs as well.
  await u.turn(async (call) => (await call("project_open", { project: "老房翻新" }), await call("todo_add", { project: "老房翻新", text: "你来定颜色", by: "owner" })));
  expect(await off("todo")).toMatchObject({ code: "denied" });
  const theirs = await until(async () => (await todos(u, id)).find((t) => t.text === "你来定颜色"), "it is shown");
  await u.send({ kind: "todo_remove", project: id, todo: theirs.id, version: theirs.version });
  expect(await off("todo")).toMatchObject({ ok: true });
  expect(await last(u)).toMatchObject({ did: { kind: "plugin_mount", on: false, self: true } });
  // The notes likewise, and those that are always there.
  await write(u, id, "- 预算二十万");
  expect(await off("memory")).toMatchObject({ code: "denied" });
  expect(await off("memory", "home")).toMatchObject({ code: "denied" });
  const other = await u.make("空的");
  expect(await off("memory", "空的")).toMatchObject({ ok: true });
  await soon(() => names(u, other), []);
});

test("the owner adds, changes, finishes and removes what there is to do, and undoes each", async () => {
  const u = await up();
  expect(await u.send({ kind: "todo_add", project: "owner", text: "  交   物业费 ", by: "owner" })).toEqual({ ok: true });
  const [item] = await todos(u, "owner");
  expect(item).toMatchObject({ text: "交 物业费", by: "owner", version: 1 });
  expect(await last(u)).toMatchObject({ did: { kind: "todo_add", text: "交 物业费", by: "owner", owner: true }, undo: true });
  const change = (to: object, version: number) => u.send({ kind: "todo_change", project: "owner", todo: item!.id, version, ...to });
  expect(await change({ text: "交两个月物业费", by: "agent" }, 1)).toEqual({ ok: true });
  expect(await last(u)).toMatchObject({ did: { kind: "todo_change", was: { text: "交 物业费", by: "owner", done: false }, now: { text: "交两个月物业费", by: "agent", done: false } } });
  expect(await change({ done: true }, 1)).toMatchObject({ ok: false, code: "changed" });
  expect(await change({ done: true }, 2)).toEqual({ ok: true });
  await soon(() => texts(u, "owner"), ["交两个月物业费/agent/you/done"]);
  expect(await undo(u)).toEqual({ ok: true });
  expect(await undo(u)).toEqual({ ok: true });
  await soon(() => texts(u, "owner"), ["交 物业费/owner/you"]);
  const [now] = await todos(u, "owner");
  expect(await u.send({ kind: "todo_remove", project: "owner", todo: now!.id, version: now!.version })).toEqual({ ok: true });
  await soon(() => texts(u, "owner"), []);
  expect(await undo(u)).toEqual({ ok: true });
  await soon(() => texts(u, "owner"), ["交 物业费/owner/you"]);
  expect((await todos(u, "owner"))[0]!.at).toBe(item!.at);
});

test("what is to do says something, in one line that is not too long, and there are so many at most", async () => {
  const u = await up();
  const put = (text: unknown, by: unknown = "owner") => u.send({ kind: "todo_add", project: "owner", text, by } as never);
  expect(await put("  ")).toMatchObject({ ok: false, code: "invalid" });
  expect(await put("字".repeat(TODO_MAX + 1))).toMatchObject({ ok: false, code: "invalid" });
  expect(await put("x", "someone")).toMatchObject({ ok: false, code: "invalid" });
  expect(await put("字".repeat(TODO_MAX))).toEqual({ ok: true });
  await u.host.projects.todos("owner", (t) => { for (let i = 1; i < MOST_TODOS; i++) t.add({ text: `第 ${i} 件`, by: "owner" }); });
  expect(await put("再一件")).toMatchObject({ ok: false, code: "too_much" });
  const { did } = await u.turn((call) => call("todo_add", { project: "owner", text: "再一件", by: "agent" }));
  expect(did).toMatchObject({ ok: false, code: "conflict" });
  const [first] = await todos(u, "owner");
  await u.send({ kind: "todo_change", project: "owner", todo: first!.id, version: 1, done: true });
  expect(await put("再一件")).toEqual({ ok: true });
  // One that was done has no room to come back to.
  expect(await u.send({ kind: "todo_change", project: "owner", todo: first!.id, version: 2, done: false })).toMatchObject({ code: "too_much" });
});

test("undoing does not take away what an agent did to it since", async () => {
  const u = await up();
  const t = await add(u, "owner", "交物业费");
  await u.turn((call) => call("todo_change", { project: "owner", id: t.id, done: true }));
  expect(await undo(u)).toMatchObject({ ok: false, code: "changed" });
  await soon(() => texts(u, "owner"), ["交物业费/owner/you/done"]);
});

test("an agent works in the todos about the owner, its own and those of what it has open, where they hang", async () => {
  const u = await up();
  const id = await u.make("老房翻新");
  const none = await u.make("报价");
  await u.make("别人的", ["life"]);
  await hang(u, id);
  await add(u, id, "约监理", "agent");
  const { did, text } = await u.turn(async (call) => {
    const did = [
      await call("todo_add", { project: "老房翻新", text: "x", by: "agent" }),
      await call("todo_add", { project: "报价", text: "x", by: "agent" }),
      await call("todo_add", { project: "别人的", text: "x", by: "agent" }),
    ];
    const opened = await call("project_open", { project: "老房翻新" });
    did.push(await call("todo_add", { project: "老房翻新", text: "量尺寸", by: "agent" }), await call("todo_add", { project: "owner", text: "选瓷砖", by: "owner" }));
    return { did, text: [opened.text, await listed(call), await listed(call, "老房翻新")] };
  }).then((t) => t.did);
  expect(codes(did)).toEqual(["denied", "denied", "not_found", true, true]);
  expect(did[0]!.text).toContain("project_open it first");
  expect(text[0]).toContain("约监理 (an agent does it, the owner wrote it)");
  expect(text[1]).toMatch(/owner:\n.*选瓷砖 \(the owner does it\)[^]*老房翻新:\n.*约监理.*\n.*量尺寸/);
  expect(text[2]).not.toContain("选瓷砖");
  await soon(() => texts(u, id), ["约监理/agent/you", "量尺寸/agent/work"]);
  await soon(() => texts(u, "owner"), ["选瓷砖/owner/work"]);
  await soon(() => names(u, none), ["memory"]);
  // What an agent adds is no action of the owner's.
  expect((await u.desk.actions()).filter((a) => a.did.kind === "todo_add")).toHaveLength(1);
  // Its new session has nothing open.
  await u.anew();
  const next = await u.turn((call) => call("todo_list", { project: "老房翻新" }));
  expect(next.did).toMatchObject({ code: "denied" });
});

test("what was opened in a context that is over is closed to the todos too, also in the middle of a turn", async () => {
  const u = await up();
  const id = await u.make("老房翻新");
  await hang(u, id);
  const { did } = await u.turn(async (call) => {
    const put = (text: string) => call("todo_add", { project: "老房翻新", text, by: "agent" });
    await call("project_open", { project: "老房翻新" });
    const open = await put("量尺寸");
    await u.compacted();
    return [open, await put("选门把手")];
  });
  expect(codes(did)).toEqual([true, "denied"]);
  await soon(() => texts(u, id), ["量尺寸/agent/work"]);
});

test("what the owner wrote an agent may say is done, and no more; what an agent wrote any of them changes", async () => {
  const u = await up();
  const t = await add(u, "owner", "交物业费");
  const { did } = await u.turn(async (call) => {
    const on = (tool: string, input: object, id = t.id) => call(tool, { project: "owner", id, ...input });
    const out = [await on("todo_change", { text: "交水费" }), await on("todo_change", { by: "agent" }), await on("todo_remove", {}), await on("todo_change", { text: "交物业费", done: true }), await on("todo_change", { done: false })];
    const [made] = (await call("todo_add", { project: "owner", text: "订酒店", by: "agent" })).text.match(/t-\w+/)!;
    out.push(await on("todo_change", { text: "订高铁票", by: "owner" }, made), await on("todo_remove", {}, made));
    return out;
  });
  expect(codes(did)).toEqual(["denied", "denied", "denied", true, true, true, true]);
  await soon(() => texts(u, "owner"), ["交物业费/owner/you"]);
  // Said otherwise by the owner, an agent's becomes theirs.
  await u.turn((call) => call("todo_add", { project: "owner", text: "订酒店", by: "agent" }));
  const b = await until(async () => (await todos(u, "owner")).find((x) => x.text === "订酒店"), "it is shown");
  await u.send({ kind: "todo_change", project: "owner", todo: b.id, version: b.version, text: "订两晚酒店" });
  await soon(() => texts(u, "owner"), ["交物业费/owner/you", "订两晚酒店/agent/you"]);
});

test("a project put away is out of reach, and its todos are there when it is back", async () => {
  const u = await up();
  const id = await u.make("老房翻新");
  await hang(u, id);
  await add(u, id, "约监理");
  await u.turn((call) => call("project_open", { project: "老房翻新" }));
  await u.send({ kind: "project_archive", project: id });
  expect((await u.turn((call) => call("todo_list", { project: "老房翻新" }))).did).toMatchObject({ code: "not_found" });
  await u.send({ kind: "project_restore", project: id });
  await soon(() => texts(u, id), ["约监理/owner/you"]);
});

test("which plugins hang where, and the todos, stay over a restart, and are in a backup of everything", async () => {
  const place = makePlace();
  const a = await up(place);
  const id = await a.make("老房翻新");
  await hang(a, id);
  await hang(a, "home:work");
  await add(a, id, "约监理");
  await add(a, "home:work", "整理模板", "agent");
  await add(a, "owner", "交物业费");
  await down(a);
  const u = await up(place);
  const all = async () => [await texts(u, id), await texts(u, "home:work"), await texts(u, "owner")];
  const before = [["约监理/owner/you"], ["整理模板/agent/you"], ["交物业费/owner/you"]];
  expect(await all()).toEqual(before);
  await u.send({ kind: "backup_make" });
  const { path } = (await until(async () => (await u.see()).backup.last, "it is made"))!;
  await add(u, id, "量尺寸");
  await add(u, "home:work", "别的");
  await hang(u, "owner", false);
  expect(await u.send({ kind: "backup_restore", path, settings: true, agents: ["work"] })).toEqual({ ok: true });
  await u.host.idle();
  expect(await all()).toEqual(before);
  // Nothing differs any more: nothing is replaced, and nothing kept once more.
  const kept = (await u.desk.backups()).length;
  expect(await u.send({ kind: "backup_restore", path, settings: true, agents: [] })).toEqual({ ok: true });
  expect((await u.desk.backups()).length).toBe(kept);
}, 20_000);

test("an agent that is removed takes its own todos with it, and has them again when it is back", async () => {
  const u = await up();
  await hang(u, "home:work");
  await add(u, "home:work", "整理模板", "agent");
  expect(await u.send({ kind: "agent_remove", agent: "work" })).toMatchObject({ ok: true });
  await u.host.idle();
  expect((await u.see()).projects.some((p) => p.id === "home:work")).toBe(false);
  expect(await undo(u)).toEqual({ ok: true });
  await u.host.idle();
  expect(await u.shows(async (s) => s.agents.some((a) => a.id === "work"), "it is back")).toBeTruthy();
  await soon(() => texts(u, "home:work"), ["整理模板/agent/you"]);
});
