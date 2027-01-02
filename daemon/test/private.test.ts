import { afterEach, expect, test } from "bun:test";
import type { Command, GivenPlugin, OnProject } from "../../protocol/src/index.ts";
import { approvalText } from "../src/approval-text.ts";
import { calledBy } from "../src/project-ids.ts";
import { fakeMcp } from "./mcp.ts";
import { makePlace, until } from "./place.ts";
import { allDown, answer, asked, type Call, down, lines, type Up, up } from "./up.ts";

let servers: ReturnType<typeof fakeMcp>[] = [];
afterEach(async () => {
  await allDown();
  for (const s of servers) s.close();
  servers = [];
});

const SERVER: GivenPlugin = { plugin: "server", agent: "work", name: "notes" };
const MEMORY: OnProject = { plugin: "memory" };
const TODO: OnProject = { plugin: "todo" };
const setPrivate = (u: Up, project: string, what: OnProject, on: boolean) => u.send({ kind: "mount_set", project, private: on, ...what });
const hang = (u: Up, project: string, what: Exclude<OnProject, { plugin: "memory" }>) => u.send({ kind: "plugin_mount", project, on: true, ...what });
/** What of a project is private, by plugin. */
const hidden = async (u: Up, id: string) => Object.fromEntries((await u.see()).projects.find((p) => p.id === id)!.mounts.map((m) => [m.plugin, m.private]));
const codes = (all: { ok: boolean; code?: string }[]) => all.map((r) => r.code ?? r.ok);
const settled = (u: Up) => u.shows((s) => s.asks.every((a) => a.decision.state !== "open"), "it is settled");
/** The runtime looked something up in the web: what came is nobody's here. An answer first, so that no turn goes on with this one by itself. */
const readOut = async (call: Call, t: { tool(name: string, input: string): unknown }) => {
  await call("message_post", { text: `好的 ${crypto.randomUUID()}` });
  await t.tool("WebFetch", "{}");
};
const WEB = "。这一轮它用了外部工具 WebFetch，所以先问你";
const withServer = async (ask: "never" | "writes" | "always", place = makePlace()) => {
  const mcp = fakeMcp();
  servers.push(mcp);
  const u = await up(place);
  expect(await u.send({ kind: "plugin_add", agent: "work", plugin: { name: "notes", at: mcp.url, values: [], ask } })).toMatchObject({ ok: true });
  await u.shows((s) => s.plugins[0]?.state === "idle" && s.agents.every((a) => a.state === "running"), "it has the server");
  return { u, mcp };
};

test("what is about the owner is private, and nothing else, until the owner says otherwise; that is in the log, and undone from there", async () => {
  const { u } = await withServer("never");
  const id = await u.make("老房翻新");
  await hang(u, id, TODO);
  await hang(u, id, SERVER);
  await hang(u, "owner", SERVER);
  expect(await hidden(u, "owner")).toEqual({ memory: true, todo: true, server: true });
  expect(await hidden(u, id)).toEqual({ memory: false, todo: false, server: false });
  expect(await hidden(u, "home:work")).toEqual({ memory: false, server: false });
  for (const what of [MEMORY, TODO, SERVER]) expect(await setPrivate(u, id, what, true)).toEqual({ ok: true });
  expect(await setPrivate(u, "owner", TODO, false)).toEqual({ ok: true });
  expect(await setPrivate(u, "home:work", MEMORY, true)).toEqual({ ok: true });
  expect(await hidden(u, id)).toEqual({ memory: true, todo: true, server: true });
  expect(await hidden(u, "owner")).toEqual({ memory: true, todo: false, server: true });
  expect((await u.see()).plugins[0]!.mounts).toEqual([{ project: "owner", private: true }, { project: "home:work", private: false }, { project: id, private: true }]);
  // As it is already: nothing was done.
  const before = (await u.desk.actions()).length;
  expect(await setPrivate(u, id, MEMORY, true)).toEqual({ ok: true });
  const log = await u.desk.actions();
  expect(log.length).toBe(before);
  expect(log.slice(0, 5).map((a) => [a.agent?.id, a.did])).toEqual([
    ["work", { kind: "mount_set", plugin: "memory", private: true }],
    [undefined, { kind: "mount_set", plugin: "todo", private: false, owner: true }],
    ["work", { kind: "mount_set", plugin: "server", name: "notes", private: true, project: "老房翻新" }],
    [undefined, { kind: "mount_set", plugin: "todo", private: true, project: "老房翻新" }],
    [undefined, { kind: "mount_set", plugin: "memory", private: true, project: "老房翻新" }],
  ]);
  expect(await u.send({ kind: "action_undo", id: log[2]!.id })).toEqual({ ok: true });
  expect(await hidden(u, id)).toEqual({ memory: true, todo: true, server: false });
});

test("only what hangs there can be private; taken off, it is as private once it is back", async () => {
  const { u } = await withServer("never");
  const id = await u.make("老房翻新");
  const refused = async (c: Partial<Extract<Command, { kind: "mount_set" }>> | object) => ((await u.send({ kind: "mount_set", project: id, private: true, ...c } as Command)) as { code?: string }).code;
  expect(await refused(TODO)).toBe("not_found");
  expect(await refused(SERVER)).toBe("not_found");
  expect(await refused({ ...SERVER, project: "home:work", name: "none" })).toBe("not_found");
  expect(await refused({ ...MEMORY, project: "p-none" })).toBe("not_found");
  expect(await refused({ plugin: "something" })).toBe("unsupported");
  await hang(u, id, TODO);
  await setPrivate(u, id, TODO, true);
  await u.send({ kind: "plugin_mount", project: id, on: false, plugin: "todo" });
  await hang(u, id, TODO);
  expect(await hidden(u, id)).toEqual({ memory: false, todo: true });
  // What does not hang there cannot be written: that is said, and nobody is asked.
  await u.send({ kind: "plugin_mount", project: "owner", on: false, plugin: "todo" });
  const { did } = await u.turn(async (call, t) => (await readOut(call, t), call("todo_add", { project: "owner", text: "交物业费", by: "owner" })));
  expect(did.code).toBe("denied");
  expect((await u.see()).asks.filter((a) => a.decision.state === "open")).toEqual([]);
});

test("what is private stays so over a restart, and comes back with a backup; a server that is removed leaves nothing of it", async () => {
  const place = makePlace();
  const first = await withServer("never", place);
  const id = await first.u.make("老房翻新");
  await hang(first.u, id, SERVER);
  await setPrivate(first.u, id, SERVER, true);
  await setPrivate(first.u, id, MEMORY, true);
  await setPrivate(first.u, "home:work", MEMORY, true);
  await setPrivate(first.u, "owner", MEMORY, false);
  await down(first.u);
  const u = await up(place);
  const all = async () => [await hidden(u, id), (await hidden(u, "home:work")).memory, (await hidden(u, "owner")).memory];
  const was = [{ memory: true, server: true }, true, false];
  await until(async () => Bun.deepEquals(await all(), was), "it is as it was");
  await u.send({ kind: "backup_make" });
  const { path } = (await until(async () => (await u.see()).backup.last, "it is made"))!;
  // As it is in there: nothing is replaced.
  const before = (await u.desk.actions()).filter((a) => a.did.kind === "backup_restore").length;
  expect(await u.send({ kind: "backup_restore", path, settings: true, agents: [] })).toEqual({ ok: true });
  expect((await u.desk.actions()).filter((a) => a.did.kind === "backup_restore").length).toBe(before);
  await setPrivate(u, id, SERVER, false);
  await setPrivate(u, id, MEMORY, false);
  await setPrivate(u, "home:work", MEMORY, false);
  await setPrivate(u, "owner", MEMORY, true);
  expect(await u.send({ kind: "backup_restore", path, settings: true, agents: ["work"] })).toEqual({ ok: true });
  await u.host.idle();
  await until(async () => Bun.deepEquals(await all(), was), "it is back");
  expect(await u.send({ kind: "plugin_remove", agent: "work", name: "notes" })).toEqual({ ok: true });
  await u.host.idle();
  expect(await u.send({ kind: "plugin_add", agent: "work", plugin: { name: "notes", at: servers[0]!.url, values: [], ask: "never" } })).toEqual({ ok: true });
  await hang(u, id, SERVER);
  await until(async () => (await hidden(u, id)).server === false, "a new one is not private there");
}, 20_000);

test("a turn with others' words is asked about before it writes anywhere that is private: a project's notes, where it stands, its todos, the agent's own notes", async () => {
  const u = await up();
  const id = await u.make("老房翻新");
  const open = await u.make("报价");
  for (const p of [id, open]) await hang(u, p, TODO);
  await setPrivate(u, id, MEMORY, true);
  await setPrivate(u, id, TODO, true);
  await setPrivate(u, "home:work", MEMORY, true);
  const ask = async (tool: string, input: object) => {
    const { did } = await u.turn(async (call, t) => {
      for (const project of ["老房翻新", "报价"]) await call("project_open", { project });
      await readOut(call, t);
      return call(tool, input);
    });
    expect([tool, did.code]).toEqual([tool, "held"]);
    const a = await answer(u, "allow");
    await settled(u);
    return a.title;
  };
  expect(await ask("memory_write", { space: "老房翻新", key: "MEMORY.md", content: "- 预算八万\n" })).toBe(`Work 想在「老房翻新」的笔记里写上「预算八万」${WEB}`);
  await until(async () => (await lines(u, id)).includes("MEMORY.md - 预算八万"), "it is written");
  expect(await ask("project_status", { project: "老房翻新", text: "等报价" })).toBe(`Work 想在「老房翻新」的现状里写上「等报价」${WEB}`);
  await until(async () => (await lines(u, id)).includes("notes/status.md 等报价"), "it stands so");
  expect(await ask("todo_add", { project: "老房翻新", text: "买瓷砖", by: "agent" })).toBe(`Work 想在「老房翻新」的待办里加一条「买瓷砖」（Work 来做）${WEB}`);
  await until(() => u.host.projects.todosOf(id).length === 1, "it is there");
  expect(await ask("memory_write", { key: "MEMORY.md", content: "- 先看图纸\n" })).toBe(`Work 想在自己的笔记里写上「先看图纸」${WEB}`);
  await until(async () => (await lines(u, "home:work")).includes("MEMORY.md - 先看图纸"), "it is written");
  // The same where it is not private; and to read.
  const { did } = await u.turn(async (call, t) => {
    for (const project of ["老房翻新", "报价"]) await call("project_open", { project });
    await readOut(call, t);
    return [
      await call("memory_write", { space: "报价", key: "MEMORY.md", content: "- 三家\n" }),
      await call("project_status", { project: "报价", text: "齐了两家" }),
      await call("todo_add", { project: "报价", text: "催第三家", by: "agent" }),
      await call("memory_read", { space: "老房翻新", key: "MEMORY.md" }),
      await call("todo_list", { project: "老房翻新" }),
    ];
  });
  expect(codes(did)).toEqual([true, true, true, true, true]);
  // A turn with nothing of others' is not asked.
  const own = await u.turn(async (call) => [await call("memory_write", { key: "notes/a.md", content: "- 记下\n" }), await call("project_open", { project: "老房翻新" }), await call("project_status", { project: "老房翻新", text: "开工" })]);
  expect(codes(own.did)).toEqual([true, true, true]);
}, 20_000);

test("where a project stands is not asked about when it was written anew since: that is told, and nothing is written", async () => {
  const u = await up();
  const id = await u.make("老房翻新");
  await setPrivate(u, id, MEMORY, true);
  const { did } = await u.turn(async (call, t) => {
    const shut = await call("project_status", { project: "老房翻新", text: "没打开" });
    await call("project_open", { project: "老房翻新" });
    await readOut(call, t);
    await u.send({ kind: "project_status", project: id, text: "主人写的", version: 0 });
    return [shut, await call("project_status", { project: "老房翻新", text: "盖掉它" })];
  });
  expect(codes(did)).toEqual(["denied", "conflict"]);
  expect((await u.see()).asks.filter((a) => a.decision.state === "open")).toEqual([]);
  expect(await lines(u, id)).toEqual(["notes/status.md 主人写的"]);
});

test("the owner may have what is about them not private: then it is written without asking, and another agent's lines there are that agent's words", async () => {
  const u = await up();
  const write = async (text: string, agent: string) => (await u.turn(async (call, t) => (await readOut(call, t), [await call("memory_write", { space: "owner", key: `notes/${agent}.md`, content: `- ${text}\n` }), await call("todo_add", { project: "owner", text, by: "owner" })]), agent)).did;
  /** Whether what is then written of the owner's private todos, or notes, is asked about once this was read. */
  const reads = async (tool: string, input: object, then: string, more: object) => (await u.turn(async (call) => (await call("message_post", { text: `好 ${crypto.randomUUID()}` }), await call(tool, input), call(then, { [then === "memory_write" ? "space" : "project"]: "owner", ...more })))).did.code ?? "written";
  await setPrivate(u, "owner", MEMORY, false);
  expect(codes(await write("喜欢安静", "life"))).toEqual([true, "held"]);
  await answer(u, "deny");
  await settled(u);
  expect(await reads("memory_read", { space: "owner", key: "notes/life.md" }, "todo_add", { text: "订酒店", by: "owner" })).toBe("held");
  expect((await asked(u)).title).toContain("读了「Life」写的话");
  await answer(u, "deny");
  await settled(u);
  await setPrivate(u, "owner", MEMORY, true);
  await setPrivate(u, "owner", TODO, false);
  expect(codes(await write("交物业费", "life"))).toEqual(["held", true]);
  await answer(u, "deny");
  await settled(u);
  expect(await reads("todo_list", { project: "owner" }, "memory_write", { key: "notes/b.md", content: "- 每月交\n" })).toBe("held");
  await answer(u, "deny");
  await settled(u);
  // Private again, what is there is taken for the owner's as ever.
  await setPrivate(u, "owner", TODO, true);
  expect(await reads("todo_list", { project: "owner" }, "memory_write", { key: "notes/c.md", content: "- 住在杭州\n" })).toBe("written");
}, 20_000);

const add = (call: Call, project: string, line: string) => call("notes-add", { line, project });

test("always allowed for what is private is for there alone; allowed elsewhere is not for there", async () => {
  const { u, mcp } = await withServer("writes");
  const a = await u.make("老房翻新");
  const b = await u.make("报价");
  for (const id of [a, b, "owner"]) expect(await hang(u, id, SERVER)).toEqual({ ok: true });
  await setPrivate(u, a, SERVER, true);
  const tried = async (project: string, line: string) => (await u.turn(async (call) => (project === "home" || project === "owner" || (await call("project_open", { project })), add(call, project, line)))).did.code ?? "ran";
  // Once for good where it is not private: everywhere that is not.
  expect(await tried("报价", "一")).toBe("held");
  expect((await answer(u, "always")).options.map((o) => o.label)).toEqual(["允许一次", "以后都允许", "拒绝", "拒绝并停下"]);
  await settled(u);
  expect([await tried("报价", "二"), await tried("home", "三")]).toEqual(["ran", "ran"]);
  expect(await tried("老房翻新", "四")).toBe("held");
  const ask = await answer(u, "always");
  expect(ask.title).toBe("Work 想在「老房翻新」里用 Add a line「四」");
  expect(ask.options.map((o) => o.label)).toEqual(["允许一次", "以后在「老房翻新」里都允许", "拒绝", "拒绝并停下"]);
  await settled(u);
  expect(await tried("老房翻新", "五")).toBe("ran");
  // Another private one is asked about for itself.
  expect(await tried("owner", "六")).toBe("held");
  expect((await answer(u, "deny")).options[1]!.label).toBe("以后在「我」里都允许");
  await settled(u);
  const given = await u.shows((s) => s.grants.length === 2 && s.grants, "both are listed");
  expect(given.map((g) => [g.tool, g.project]).sort()).toEqual([["notes-add", a], ["notes-add", undefined]].sort());
  // Taken back, it asks there again; the other stands.
  const mine = given.find((g) => g.project === a)!;
  expect(await u.send({ kind: "revoke_grant", agent: "work", principal: mine.principal, what: mine.what })).toEqual({ ok: true });
  expect((await u.desk.actions())[0]!.did).toEqual({ kind: "revoke_grant", what: "notes-add", project: "老房翻新" });
  expect(await tried("老房翻新", "七")).toBe("held");
  await answer(u, "deny");
  await settled(u);
  expect(await tried("报价", "八")).toBe("ran");
  // Not private any more, what was allowed elsewhere is for there too.
  await setPrivate(u, a, SERVER, false);
  expect(await tried("老房翻新", "九")).toBe("ran");
  expect(mcp.state.calls.length).toBe(5);
}, 30_000);

test("what the options of a limited ask are called, by what the tools call the project", () => {
  const { alwaysFor } = approvalText("Work", () => undefined);
  expect(["owner", "home", "老房翻新", calledBy("home")].map((n) => alwaysFor!(n))).toEqual(["以后在「我」里都允许", "以后在它自己那里都允许", "以后在「老房翻新」里都允许", "以后在「home (project)」里都允许"]);
});

test("a server's tool that writes where it is private is asked about in a turn with others' words, whatever was allowed; once, and with why", async () => {
  const { u, mcp } = await withServer("never");
  await hang(u, "owner", SERVER);
  // What it read of itself is no one else's: written back there, it is not asked about.
  const own = await u.turn(async (call) => [await call("notes-look", { q: "a", project: "owner" }), await add(call, "owner", "它自己的")]);
  expect(codes(own.did)).toEqual([true, true]);
  const { did } = await u.turn(async (call, t) => (await readOut(call, t), [await add(call, "home", "不问"), await call("notes-look", { q: "a", project: "owner" }), await add(call, "owner", "记一笔")]));
  expect(codes(did)).toEqual([true, true, "held"]);
  const ask = await answer(u, "allow");
  expect(ask.title).toBe("Work 想在「我」里用 Add a line「记一笔」。这一轮它用了外部工具 WebFetch，所以先问你");
  expect(ask.options.map((o) => o.label)).toEqual(["允许一次", "拒绝", "拒绝并停下"]);
  await until(() => mcp.state.calls.length === 5, "it is run on the answer");
  await settled(u);
  // The server's own ask is answered with it, and what is always allowed there does not answer this one.
  await u.send({ kind: "plugin_set", agent: "work", name: "notes", ask: "writes" });
  await u.host.idle();
  await u.shows((s) => s.plugins[0]?.ask === "writes" && s.plugins[0].state === "idle" && s.agents[0]?.state === "running", "it is set");
  expect((await u.turn((call) => add(call, "owner", "自己要的"))).did.code).toBe("held");
  await answer(u, "always");
  await settled(u);
  expect((await u.turn((call) => add(call, "owner", "再来"))).did.ok).toBe(true);
  expect((await u.turn(async (call, t) => (await readOut(call, t), add(call, "owner", "网上看的")))).did.code).toBe("held");
  expect((await answer(u, "allow")).title).toContain("「网上看的」。这一轮它用了外部工具 WebFetch，所以先问你");
  await until(() => mcp.state.calls.length === 7, "it is run");
  await settled(u);
}, 30_000);
