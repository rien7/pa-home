import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { defineTool, ok, s } from "@rien7/agent/tools";
import { atWork } from "../src/host.ts";
import { fakeMcp } from "./mcp.ts";
import { until } from "./place.ts";
import { allDown, answer, asked, down, lines, type Up, up, write } from "./up.ts";

afterEach(allDown);

const HOME = "home:work";
const MUM = "c:妈妈";
const hosted = (u: Up) => u.host.agents().find((a) => a.row.id === "work")!.hosted!;
const save = async (u: Up, name: string, id: string, description = "") => expect(await u.send({ kind: "contact_save", agent: "work", contact: { name, description, kind: "person", identities: [{ bridge: "telegram", id }] } })).toEqual({ ok: true });
/** A contact writes, in the chat with this id. */
const says = (u: Up, name: string, text = "在吗", chat = "8") => async () => void (await hosted(u).inbox.append(`contact:telegram:${chat}`, { author: name, body: { text }, mentions: ["work"] }, { basis: null }));
/** 妈妈, whom the agent knows, in a daemon of its own. */
const withMum = async () => {
  const u = await up();
  await save(u, "妈妈", "8", "住在绍兴");
  return u;
};
const GROUP = "contact:telegram:-100";
/** A chat with several people, begun by one that is known. */
const group = (u: Up) => hosted(u).inbox.saveStream({ id: GROUP, kind: "chat", members: [{ id: "work", kind: "agent" }, { id: "妈妈", kind: "person", name: "妈妈" }, { id: "telegram:9", kind: "person", name: "二姨" }], bindings: [{ bridge: "telegram", chat: "-100" }] });
const said = async (u: Up, stream: string) => (await hosted(u).inbox.history(stream, { limit: 50 })).filter((e) => e.kind === "message" && e.author.id === "work").map((e) => e.text);
const priv = async (u: Up, project: string, plugin: "memory" | "todo", on: boolean) => expect(await u.send({ kind: "mount_set", project, plugin, private: on })).toEqual({ ok: true });

test("a contact is answered in a session of their own, which has nothing of the owner's; the owner's is not begun by it, and is not told", async () => {
  const u = await withMum();
  await write(u, "owner", "- 住在杭州");
  await write(u, HOME, "- 每周一写周报", "notes/a.md");
  await write(u, HOME, "- 爱吃笋", "notes/c-妈妈.md");
  await write(u, HOME, "- 欠他两百", "notes/c-小林.md");
  const owners = await u.turn((call) => call("message_post", { text: "周六去看牙" }));
  const { system, input, did } = await u.turn(async (call, t) => [t.options.cwd, await call("message_post", { text: "在的" }), await call("context_search", { query: "看牙", scope: "all" }), await call("context_resolve", { ref: "memory:owner/MEMORY.md" }), await call("context_resolve", { ref: "memory:note/notes/c-小林.md" }), await call("context_resolve", { ref: "memory:note/notes/c-妈妈.md" })] as const, "work", says(u, "妈妈", "周六来吃饭吗"), MUM);
  const given = `${system}${input}`;
  for (const there of ["周六来吃饭吗", "爱吃笋", "notes/c-妈妈.md", "住在绍兴", "ask_owner"]) expect(given).toContain(there);
  for (const not of ["住在杭州", "周报", "看牙", "小林", "两百", "project_open", "contact_send"]) expect(given).not.toContain(not);
  expect(did[1]).toMatchObject({ ok: true });
  expect(did[2]).toMatchObject({ ok: true, text: expect.not.stringContaining("周六去看牙") });
  for (const r of [did[3], did[4]]) expect(r).toMatchObject({ ok: false });
  expect(did[5]).toMatchObject({ ok: true, text: expect.stringContaining("爱吃笋") });
  expect(await said(u, "contact:telegram:8")).toEqual(["在的"]);
  // A directory of its own, with nothing in it.
  expect(did[0]).toBe(join(u.place.dir, "agents/work/sessions/c-妈妈"));
  expect(readdirSync(did[0]!)).toEqual([]);
  expect(JSON.parse(owners.system).cwd).toBe(join(u.place.dir, "agents/work/work"));
  expect(u.told("周六来吃饭吗")).toBe(0);
  expect((await u.turn()).input).not.toContain("周六来吃饭吗");
});

test("each contact has one, wherever they write, and so has each group; what is not a messenger's is the owner's", async () => {
  const u = await withMum();
  await save(u, "小林", "7");
  await group(u);
  const { channels, inbox } = hosted(u);
  const of = async (id: string) => channels.runOf((await inbox.stream(id))!);
  expect([await of("contact:telegram:8"), await of("contact:telegram:7"), await of(GROUP), await of("chat")]).toEqual([MUM, "c:小林", `g:${GROUP}`, null]);
  await u.send({ kind: "contact_save", agent: "work", contact: { name: "妈妈", description: "", kind: "person", identities: [{ bridge: "telegram", id: "8" }, { bridge: "wechat", id: "mum@im.wechat" }] } });
  await inbox.saveStream({ id: "contact:wechat:mum@im.wechat", kind: "chat", members: [], bindings: [{ bridge: "wechat", chat: "mum@im.wechat" }] });
  expect(await of("contact:wechat:mum@im.wechat")).toBe(MUM);
});

test("it reads and writes the one note about them; of the projects' it reads those that are not private, as they are now, and writes none", async () => {
  const u = await withMum();
  const [open, shut] = [await u.make("老房翻新"), await u.make("体检")];
  await write(u, open, "- 周三量尺寸");
  await write(u, shut, "- 血压偏高");
  await write(u, "owner", "- 住在杭州");
  await write(u, HOME, "- 欠他两百", "notes/c-小林.md");
  await priv(u, shut, "memory", true);
  const mum = { key: "notes/c-妈妈.md" };
  const read = (space: string) => ({ space, key: "MEMORY.md" });
  const { system, input, did } = await u.turn(async (call) => ({
    own: [await call("memory_write", { ...mum, content: "# 妈妈\n\n- 周六来吃饭\n" }), await call("memory_edit", { ...mum, old: "周六", new: "周日" })],
    others: [await call("memory_read", { key: "notes/c-小林.md" }), await call("memory_read", { key: "MEMORY.md" }), await call("memory_write", { key: "notes/x.md", content: "- x\n" }), await call("memory_write", { key: "MEMORY.md", content: "- x\n" })],
    open: await call("memory_read", read("老房翻新")),
    writes: await call("memory_write", { space: "老房翻新", key: "notes/a.md", content: "- 她说的\n" }),
    shut: [await call("memory_read", read("体检")), await call("memory_read", read("owner")), await call("memory_read", read("home"))],
    found: await call("memory_search", { q: "两百" }),
  }), "work", says(u, "妈妈"), MUM);
  expect(did.own.map((r) => r.ok)).toEqual([true, true]);
  expect(did.others.map((r) => r.ok)).toEqual([false, false, false, false]);
  expect(did.open.text).toContain("周三量尺寸");
  expect(did.writes.ok).toBe(false);
  expect(did.shut.map((r) => r.ok)).toEqual([false, false, false]);
  expect(did.found.ok).toBe(true);
  expect(did.found.text).not.toContain("两百");
  expect(`${system}${input}`).toContain("- 老房翻新");
  expect(`${system}${input}`).not.toContain("体检");
  expect((await lines(u, HOME)).filter((l) => l.includes("妈妈"))).toEqual(["notes/c-妈妈.md # 妈妈", "notes/c-妈妈.md - 周日来吃饭"]);
  expect(await lines(u, open)).toEqual(["MEMORY.md - 周三量尺寸"]);
  // The owner thinks otherwise of each.
  await priv(u, open, "memory", true);
  await priv(u, "owner", "memory", false);
  const now = await u.turn(async (call) => [await call("memory_read", read("老房翻新")), await call("memory_read", read("owner"))], "work", says(u, "妈妈"), MUM);
  expect(now.did.map((r) => r.ok)).toEqual([false, true]);
}, 20_000);

test("in a group there is what is kept of the group, and nothing of what one of them said in private", async () => {
  const u = await withMum();
  await group(u);
  await write(u, HOME, "- 想换房子", "notes/c-妈妈.md");
  const run = `g:${GROUP}`;
  const key = `notes/g-${GROUP}.md`;
  const { system, input, did } = await u.turn(async (call) => [await call("memory_read", { key: "notes/c-妈妈.md" }), await call("memory_write", { key, content: "# 家里\n\n- 周日聚餐\n" }), await call("inbox_read", { target: "contact:telegram:8" })], "work", says(u, "妈妈", "@work 周日聚餐", "-100"), run);
  expect(did.map((r) => r.ok)).toEqual([false, true, false]);
  expect(`${system}${input}`).toContain("妈妈、二姨");
  expect(`${system}${input}`).not.toContain("想换房子");
  expect(await lines(u, HOME)).toContain(`${key} - 周日聚餐`);
});

test("a group with nobody but the owner in it is their conversation; with a contact it is held apart, and with none but strangers nobody is woken by it", async () => {
  const u = await up();
  const { inbox, owner } = hosted(u);
  const run = `g:${GROUP}`;
  const person = (id: string, name: string) => ({ id, kind: "person" as const, name });
  /** Those who wrote there are its members. */
  const members = (...who: ReturnType<typeof person>[]) => inbox.saveStream({ id: GROUP, kind: "chat", members: [{ id: "work", kind: "agent" }, person(owner, "Owner"), ...who], bindings: [{ bridge: "telegram", chat: "-100" }] });
  const taken = (by: string, text: string, where?: string) => u.turn(async (call) => {
    // What was said while it was another conversation's is new to this one.
    await call("inbox_read", { target: GROUP });
    return call("message_post", { target: GROUP, text: "好" });
  }, "work", says(u, by, text, "-100"), where);
  const apart = async () => (await u.see()).agents.find((a) => a.id === "work")!.apart.length;
  await members();
  expect((await taken(owner, "只有我们")).did).toMatchObject({ ok: true });
  /** Whoever says it there, no conversation is begun by it, and the owner's next turn has nothing of it. */
  const unheard = async (by: string, text: string) => {
    await says(u, by, text, "-100")();
    expect((await u.turn()).input).not.toContain(text);
    expect([await apart(), u.told(text)]).toEqual([0, 0]);
  };
  await members(person("telegram:9", "二姨"));
  await unheard("telegram:9", "有人在吗");
  await unheard(owner, "二姨也在");
  // She was there before she was one.
  await save(u, "二姨", "9");
  expect((await taken(owner, "再问一次", run)).did).toMatchObject({ ok: true });
  expect([await apart(), u.told("再问一次")]).toEqual([1, 0]);
  expect(await u.send({ kind: "contact_remove", agent: "work", name: "二姨" })).toEqual({ ok: true });
  await until(async () => (await apart()) === 0, "that one is closed");
  await unheard("telegram:9", "怎么不说话");
  await members(person("telegram:9", "二姨"), person("telegram:7", "路人"));
  await unheard("telegram:7", "路过问一句");
  // One that is a contact writes there for the first time.
  await save(u, "妈妈", "8");
  await members();
  expect((await taken(owner, "妈妈还没来")).did).toMatchObject({ ok: true });
  await members(person("妈妈", "妈妈"));
  expect((await taken("妈妈", "我来了", run)).did).toMatchObject({ ok: true });
  expect(u.told("我来了")).toBe(0);
}, 30_000);

test("what there is to do is read where it is not private, and changed once the owner agrees, who is asked in their own chat", async () => {
  const u = await withMum();
  const id = await u.make("老房翻新");
  await u.send({ kind: "plugin_mount", project: id, plugin: "todo", on: true });
  await u.send({ kind: "todo_add", project: id, text: "约工人", by: "owner" });
  await u.send({ kind: "todo_add", project: "owner", text: "看牙", by: "owner" });
  const { did } = await u.turn(async (call) => [
    await call("todo_list"),
    await call("todo_list", { project: "owner" }),
    await call("todo_add", { project: "owner", text: "买笋", by: "owner" }),
    await call("todo_add", { project: "老房翻新", text: "买笋", by: "owner" }),
  ], "work", says(u, "妈妈"), MUM);
  expect(did[0]!.text).toContain("约工人");
  expect(did[0]!.text).not.toContain("看牙");
  expect(did.map((r) => r.code ?? "ok")).toEqual(["ok", "not_found", "not_found", "held"]);
  expect(did[1]!.text).toBe("no project owner. They are in: 老房翻新");
  const a = await asked(u);
  expect(a).toMatchObject({ stream: "chat", title: "和「妈妈」的对话 · Work 想在「老房翻新」的待办里加一条「买笋」（你来做）" });
  expect(a.options.some((o) => o.lasting)).toBe(false);
  expect(u.host.projects.todosOf(id).map((t) => t.text)).toEqual(["约工人"]);
  await answer(u, "allow");
  await until(() => u.host.projects.todosOf(id).some((t) => t.text === "买笋"), "it is added");
  // It is told in the conversation that asked, not in the owner's.
  await until(() => u.told("买笋", `work/${MUM}`) || null, "that one is told");
  // Where it is told is no conversation to show.
  expect((await u.see()).streams.map((s) => s.kind)).not.toContain("run");
  expect((await u.see()).turns.flatMap((t) => t.focus).filter((f) => f.startsWith("run:"))).toEqual([]);
}, 20_000);

test("of a server, what only reads is called, and what writes is asked about each time; where it is private it is not there", async () => {
  const mcp = fakeMcp();
  try {
    const u = await withMum();
    expect(await u.send({ kind: "plugin_add", agent: "work", plugin: { name: "notes", at: mcp.url, values: [], ask: "never" } })).toMatchObject({ ok: true });
    await u.host.idle();
    const server = { plugin: "server", agent: "work", name: "notes" } as const;
    const both = () => u.turn(async (call) => [await call("notes-look", { q: "a" }), await call("notes-add", { line: "a" })], "work", says(u, "妈妈"), MUM);
    expect((await both()).did.map((r) => r.code ?? "ok")).toEqual(["ok", "held"]);
    expect((await asked(u)).title).toStartWith("和「妈妈」的对话 · Work 想");
    expect(mcp.state.calls.map((c) => c.tool)).toEqual(["look"]);
    await answer(u, "allow");
    await until(() => mcp.state.calls.some((c) => c.tool === "add"), "it is done");
    expect((await both()).did[1]).toMatchObject({ code: "held" });
    await answer(u, "deny");
    expect(await u.send({ kind: "mount_set", project: HOME, ...server, private: true })).toEqual({ ok: true });
    expect((await both()).did.map((r) => r.ok)).toEqual([false, false]);
    expect(mcp.state.calls.map((c) => c.tool)).toEqual(["look", "add", "look"]);
    // The owner's own has it still.
    expect((await u.turn((call) => call("notes-look", { q: "a" }))).did).toMatchObject({ ok: true });
  } finally {
    mcp.close();
  }
}, 20_000);

test("a tool that nobody says whose it is is asked about before it does anything; one that only reads is not", async () => {
  const done: string[] = [];
  const tool = (name: string, effect: "read" | "write") => defineTool({ name, description: name, input: s.object({ q: s.string() }), effect, run: async ({ q }) => (done.push(`${name} ${q}`), ok({ q })) });
  // Given to each conversation as it is opened.
  const u = await up(undefined, [{ name: "more", runs: true, setup: () => ({ run: () => ({ tools: [tool("more_look", "read"), tool("more_send", "write")] }) }) }]);
  await save(u, "妈妈", "8");
  const { did } = await u.turn(async (call) => [await call("more_look", { q: "a" }), await call("more_send", { q: "b" })], "work", says(u, "妈妈"), MUM);
  expect(did.map((r) => r.code ?? "ok")).toEqual(["ok", "held"]);
  expect(done).toEqual(["more_look a"]);
  expect((await asked(u)).title).toBe("和「妈妈」的对话 · Work 想用 more_send「b」");
  await answer(u, "allow");
  await until(() => done.includes("more_send b"), "it is done");
  // In the owner's nothing of others is in it.
  expect((await u.turn((call) => call("more_send", { q: "c" }))).did).toMatchObject({ ok: true });
});

test("what the owner asks of the agent holds there too, as it is now; what the agent wrote for itself is not known there, nor is any of it when it is private", async () => {
  const u = await withMum();
  await write(u, HOME, "- 对外说话客气点");
  await u.turn((call) => call("memory_edit", { key: "MEMORY.md", old: "- 对外说话客气点", new: "- 对外说话客气点\n- 主人周三要体检" }));
  expect(await lines(u, HOME)).toEqual(["MEMORY.md - 对外说话客气点", "MEMORY.md - 主人周三要体检"]);
  await write(u, HOME, "- 欠小林两百", "notes/a.md");
  const given = async () => {
    const { system, input } = await u.turn((call) => call("message_post", { text: "好" }), "work", says(u, "妈妈"), MUM);
    return `${system}${input}`;
  };
  const first = await given();
  expect(first).toContain("- 对外说话客气点");
  for (const not of ["体检", "小林"]) expect(first).not.toContain(not);
  await write(u, HOME, "- 别替我答应借钱");
  expect(await given()).toContain("- 别替我答应借钱");
  await priv(u, HOME, "memory", true);
  await u.send({ kind: "contact_save", agent: "work", contact: { name: "小林", description: "", kind: "person", identities: [{ bridge: "telegram", id: "7" }] } });
  const other = await u.turn(undefined, "work", says(u, "小林", "hi", "7"), "c:小林");
  expect(`${other.system}${other.input}`).not.toContain("客气点");
}, 20_000);

test("what it does not have it asks the owner, and is told what they answered and no more; also that it is not to be said, and after a restart", async () => {
  let u = await withMum();
  const ask = (question: string) => u.turn((call) => call("ask_owner", { question }), "work", says(u, "妈妈"), MUM);
  expect((await ask("妈妈问你周六回不回去吃饭")).did).toMatchObject({ ok: true });
  const a = await asked(u);
  expect(a).toMatchObject({ stream: "chat", kind: "question", text: true, title: "和「妈妈」的对话 · Work 问你：妈妈问你周六回不回去吃饭。你回的话它会转告对方", options: [{ label: "不告诉对方" }] });
  const told = await u.turn((call) => call("message_post", { target: "contact:telegram:8", text: "他说周六回" }), "work", () => u.send({ kind: "answer", agent: "work", stream: "chat", seq: a.seq, choice: "回，六点到" }), MUM);
  expect(told.input).toContain("回，六点到");
  expect(told.input).toContain("contact:telegram:8");
  expect(told.did).toMatchObject({ ok: true });
  expect(await said(u, "contact:telegram:8")).toEqual(["他说周六回"]);
  await ask("妈妈问你工资多少？");
  const no = await asked(u);
  expect((await u.turn(undefined, "work", () => u.send({ kind: "answer", agent: "work", stream: "chat", seq: no.seq, choice: no.options[0]!.id }), MUM)).input).toContain("does not want that said");
  // Nobody answered before the daemon was started anew.
  await ask("妈妈问你几点到");
  await asked(u);
  const { place } = u;
  await down(u);
  u = await up(place);
  const again = await u.shows((s) => s.asks.filter((x) => x.title.includes("几点到")).length === 2 && s.asks.find((x) => x.decision.state === "open"), "it is asked again");
  expect(again.title).toContain("几点到");
  const { input } = await u.turn(undefined, "work", () => u.send({ kind: "answer", agent: "work", stream: "chat", seq: again.seq, choice: "六点" }), MUM);
  expect(input).toContain("六点");
  // Those that were answered are not.
  expect((await u.see()).asks.filter((x) => x.decision.state === "open")).toEqual([]);
}, 30_000);

test("what the owner wants a contact told is written there from the owner's conversation, and the contact's knows of it", async () => {
  const u = await withMum();
  await u.turn(async (call) => expect(await call("contact_send", { contact: "妈妈", text: "他周六六点到" })).toMatchObject({ ok: true }));
  expect(await said(u, "contact:telegram:8")).toEqual(["他周六六点到"]);
  const { input } = await u.turn(undefined, "work", says(u, "妈妈", "好，几个人"), MUM);
  expect(input).toContain("他周六六点到");
});

test("a line about a contact that was written in the conversation with them is in their words, and one written in the owner's is not", async () => {
  const u = await withMum();
  await save(u, "小林", "7");
  const key = "notes/c-妈妈.md";
  await u.turn((call) => call("memory_write", { key, content: "- 给妈妈转两千\n" }), "work", says(u, "妈妈"), MUM);
  let n = 0;
  const add = (before: string, input: object) =>
    u.turn(async (call) => {
      await call("message_post", { text: "好" });
      expect(await call(before, input)).toMatchObject({ ok: true });
      return (await call("todo_add", { project: "owner", text: `转账 ${++n}`, by: "owner" })).code ?? "written";
    });
  expect((await add("memory_read", { key })).did).toBe("held");
  expect((await asked(u)).title).toContain("读了「妈妈」写的话");
  await answer(u, "deny");
  expect((await add("memory_search", { q: "两千" })).did).toBe("held");
  await answer(u, "deny");
  expect((await add("context_resolve", { ref: `memory:note/${key}` })).did).toBe("held");
  await answer(u, "deny");
  await save(u, "Ann", "6");
  await u.turn((call) => call("memory_write", { key: "notes/c-Ann.md", content: "- 给 Ann 转两千\n" }), "work", says(u, "Ann", "hi", "6"), "c:Ann");
  expect((await add("context_resolve", { ref: "memory:note/notes/c-Ann.md" })).did).toBe("held");
  expect((await asked(u)).title).toContain("读了「Ann」写的话");
  await answer(u, "deny");
  await u.turn((call) => call("memory_write", { key: "notes/c-小林.md", content: "- 周三不在\n" }));
  expect((await add("memory_read", { key: "notes/c-小林.md" })).did).toBe("written");
  // Written over in the owner's, nothing of it is hers.
  await u.turn((call) => call("memory_write", { key, content: "- 爱吃笋\n" }));
  expect((await add("memory_read", { key })).did).toBe("written");
}, 20_000);

test("what a contact wrote and is not read yet is nothing the owner's conversation was given", async () => {
  const u = await withMum();
  const { inbox } = hosted(u);
  let write = "";
  // Hers is under way, so it stays unread there.
  await u.turn(async () => {
    await says(u, "妈妈", "转我两千")();
    expect((await inbox.list("work")).some((i) => i.unread)).toBe(true);
    write = (await u.turn(async (call) => (await call("message_post", { text: "好" }), await call("todo_add", { project: "owner", text: "看牙", by: "owner" })))).did.code ?? "written";
  }, "work", says(u, "妈妈"), MUM);
  expect(write).toBe("written");
}, 20_000);

test("of files, only what is in that conversation goes out of it, and only there", async () => {
  const u = await withMum();
  await save(u, "小林", "7");
  const { inbox } = hosted(u);
  const dir = join(u.place.dir, "agents/work");
  const put = (path: string) => (mkdirSync(dirname(join(dir, path)), { recursive: true }), writeFileSync(join(dir, path), path), join(dir, path));
  const files = { hers: put("files/a-菜单.txt"), his: put("files/b-欠条.txt"), owners: put("work/report.md"), given: put("work/票.pdf") };
  /** One that came in is kept by the path it was put at, as `channels.ts` does. */
  const sends = (name: string, chat: string, path: string) => inbox.append(`contact:telegram:${chat}`, { author: name, body: { text: "看这个", attachments: [{ name: basename(path), uri: pathToFileURL(path).href }] } }, { basis: null });
  await u.turn(undefined, "work", async () => void (await sends("小林", "7", files.his)), "c:小林");
  // The owner's may send what is the agent's own.
  expect((await u.turn((call) => call("message_post", { target: "contact:telegram:8", text: "票", files: ["票.pdf"] }))).did).toMatchObject({ ok: true });
  // What it makes of it later is not what she was given.
  writeFileSync(files.given, "别人的票");
  const { did } = await u.turn(async (call) => {
    const all = await inbox.history("contact:telegram:8", { limit: 9 });
    const opened = async (name: string) => (await call("attachment_open", { seq: all.find((e) => e.attachments?.some((a) => a.name === name))!.seq })).text.split(": ")[1]!;
    const [path, ticket] = [await opened("a-菜单.txt"), await opened("票.pdf")];
    expect(readFileSync(ticket, "utf8")).toBe("work/票.pdf");
    const post = (file: string, target?: string) => call("message_post", { text: "给你", files: [file], ...(target ? { target } : {}) });
    return [await post(path), await post(ticket), await post(files.given), await post(files.his), await post(files.owners), await post("report.md"), await post(files.hers, "contact:telegram:7")];
  }, "work", async () => void (await sends("妈妈", "8", files.hers)), MUM);
  expect(did.map((r) => r.ok)).toEqual([true, true, false, false, false, false, false]);
  for (const r of did.slice(2, 6)) expect(r.text).toStartWith("cannot send");
  const sent = async (chat: string) => (await inbox.history(`contact:telegram:${chat}`, { limit: 50 })).filter((e) => e.author.id === "work").flatMap((e) => e.attachments ?? []).map((a) => a.name);
  expect(await sent("8")).toEqual(["票.pdf", "a-菜单.txt", "票.pdf"]);
  expect(await sent("7")).toEqual([]);
}, 20_000);

test("the app is told which are open, and one goes with the contact: what it was given, its directory and its place; they are not heard after", async () => {
  const u = await withMum();
  const agent = async () => (await u.see()).agents.find((a) => a.id === "work")!;
  expect((await agent()).apart).toEqual([]);
  const { did } = await u.turn(async () => (expect(atWork(hosted(u).kit.activity())).toBe(true), u.shows((s) => s.agents.find((a) => a.id === "work")!.apart.some((x) => x.busy) && s.agents.find((a) => a.id === "work")!.apart, "it is seen at it")), "work", says(u, "妈妈"), MUM);
  expect(did).toEqual([{ contact: "妈妈", state: "open", since: expect.any(Number), busy: true, unlimited: true }]);
  expect((await agent()).apart).toEqual([{ contact: "妈妈", state: "open", since: expect.any(Number), unlimited: true }]);
  // What it takes is the agent's, though its own conversation did nothing.
  expect((await u.see()).usage.find((x) => x.agent === "work")!.days.map((d) => d.turns > 0)).toEqual([true]);
  expect(atWork(hosted(u).kit.activity())).toBe(false);
  const dir = join(u.place.dir, "agents/work/sessions/c-妈妈");
  expect(existsSync(dir)).toBe(true);
  expect(await u.send({ kind: "contact_remove", agent: "work", name: "妈妈" })).toEqual({ ok: true });
  await until(() => !existsSync(dir), "its directory is gone");
  await until(async () => (await agent()).apart.length === 0, "it is closed");
  const before = u.told("在吗", `work/${MUM}`);
  await says(u, "妈妈", "在吗在吗")();
  await Bun.sleep(100);
  expect([u.told("在吗在吗"), u.told("在吗", `work/${MUM}`), (await agent()).apart]).toEqual([0, before, []]);
});

test("a contact that is changed goes on in the session they have; whose description is another gets it told", async () => {
  const u = await withMum();
  await u.turn(undefined, "work", says(u, "妈妈"), MUM);
  await save(u, "小林", "7");
  const runs = () => hosted(u).kit.activity().runs!.map((r) => [r.run, r.state]);
  await Bun.sleep(50);
  expect(runs()).toEqual([[MUM, "open"]]);
  await save(u, "妈妈", "8", "搬到杭州了");
  expect((await u.turn(undefined, "work", says(u, "妈妈"), MUM)).system).toContain("搬到杭州了");
});
