import { expect, open, test } from "nsh/test";

import { ownValues, ownValuesLost, ownValuesWrong, projectsUntouched, usual } from "../data/fixture";
import { authorIn, forProject, hangable, inHand, openWord, ownOff, projectLine, projectName, troublesOf, untouched } from "../data/words";

const entry = "./Projects.app.tsx";
const desktop = { clock: {}, width: 1280, height: 900, platform: "macos" as const };
type App = { texts(): string[] };
const sent = (app: App) => app.texts().find((t) => t.startsWith("sent:")) ?? "";
const start = async () => {
  const app = await open(entry, desktop);
  await app.press("项目 >> nth=0");
  return app;
};

test("a project is told by where it stands, the one about the owner is 我", () => {
  const [owner] = usual.projects;
  const p = usual.projects.find((x) => x.id === "p-move")!;
  expect([projectName(owner!), projectLine(owner!, usual)]).toEqual(["我", "关于你的事 · 3 条 · 4 件待办"]);
  expect(projectName({ ...p, on: "家里的 Mac mini" } as never)).toBe("老房翻新 · 家里的 Mac mini");
  expect(projectLine(p, usual)).toBe("水电改完，等周四验收 · 今天 12:20 · 3 件待办");
  expect(projectLine({ ...p, status: undefined }, usual)).toBe("还没有现状 · 9 条 · 3 件待办");
  expect(projectLine({ ...owner!, mounts: [] }, { ...usual, projects: [owner!] })).toBe("关于你的事 · 还没写什么");
  expect(inHand(usual, p)).toBe("生活 PA 开着它");
  expect(inHand(usual, { ...p, agents: ["life"] })).toBe("正开着它");
  const [work, life] = usual.agents;
  expect([openWord(work!, usual), openWord(life!, usual)]).toEqual(["", "开着「老房翻新」"]);
  expect(openWord({ ...life!, projects: ["p-move", "p-bids", "p-trip", "p-gone"] }, usual)).toBe("开着「老房翻新」「供应商年审」等 3 个项目");
});

test("who wrote is told by name, also of an agent that was removed; one that is gone is just an agent", () => {
  const by = authorIn({ ...usual, removed: [{ id: "study", name: "读书 PA", tone: "violet", removedAt: 0, purgeAt: 0, export: "" }] }, "生活 PA");
  expect([by({ agent: "work" }), by({ agent: "study" }), by({ agent: "gone" }), by({}), by()]).toEqual(["工作 PA", "读书 PA", "agent", "生活 PA", "生活 PA"]);
});

test("现在 says what an agent has open", async () => {
  const app = await open(entry, desktop);
  expect(app.texts()).toContain("开着「老房翻新」");
});

test("the list has 我, those under way and those put away; an agent's page only its own", async () => {
  const app = await start();
  for (const t of ["我", "老房翻新", "水电改完，等周四验收 · 今天 12:20 · 3 件待办", "供应商年审", "收起来的", "国庆去云南"]) expect(app.texts()).toContain(t);
  await app.press("工作 PA >> nth=0");
  expect(app.texts()).toContain("供应商年审");
  expect(app.texts()).not.toContain("国庆去云南");
});

test("a project's page: where it stands apart, the owner's lines marked, and a line of theirs written after a hold", async () => {
  const app = await start();
  await app.press("老房翻新");
  const texts = app.texts();
  expect(texts).toContain("现状");
  expect(texts).toContain("- 在等：瓷砖店回复到货时间");
  // Of two agents, which one wrote it.
  expect(texts).toContain("生活 PA 写的 · 今天 12:20");
  expect(texts.filter((t) => t === "工作 PA 记下的 · 12 月 20 日 11:00")).not.toHaveLength(0);
  // The two lines of the owner's, and not what an agent noted elsewhere in the same words.
  expect(texts.filter((t) => t === "春节前要能住进去")).toHaveLength(2);
  expect(texts.filter((t) => t === "固定")).toHaveLength(2);
  expect(texts).not.toContain("它记下的");
  await app.type("写一条", "瓷砖要防滑的");
  await app.press("写下");
  expect(sent(app)).toBe("sent: none");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: memory_edit p-move MEMORY.md:0=- 瓷砖要防滑的");
});

test("where a project stands is written by the owner as a whole, after a hold; taken back, the words are kept", async () => {
  const app = await start();
  await app.press("供应商年审");
  await app.press("现状：写");
  await app.press("取消");
  await app.press("现状：写");
  await app.type("现状", "还差两家的资质");
  await app.press("保存");
  expect(app.texts()).toContain("5 秒后改掉现状");
  await app.press("撤回");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: none");
  await app.press("现状：写");
  await app.type("现状", "，周五前催齐");
  await app.press("保存");
  await app.wait(5200);
  expect(sent(app)).toBe('sent: project_status p-bids v0 "还差两家的资质，周五前催齐"');
  expect(app.texts()).toContain("现状改好了");
});

test("it is written on what was read: when somebody wrote it since, that is said and nothing is lost", async () => {
  const app = await start();
  await app.press("老房翻新");
  await app.press("现状：修改");
  await app.clear("现状");
  await app.type("现状", "过时的");
  await app.press("保存");
  await app.wait(5200);
  expect(sent(app)).toBe('sent: project_status p-move v7 "过时的"');
  expect(app.texts()).toContain("现状没改成：刚有人写了新的。你写的还在，看过新的再点「修改」");
  await app.press("现状：修改");
  await app.type("现状", "了");
  await app.press("保存");
  await app.wait(5200);
  expect(sent(app)).toContain('"过时的了"');
});

test("我: lines about the owner, whose they are, and that every agent reads and adds to them", async () => {
  const app = await start();
  await app.press("我");
  expect(app.texts()).toContain("早上九点前别发消息");
  expect(app.texts()).toContain("关于你的事。每个 agent 开始时都会读，也会把听到的记在这里");
  // What an agent heard is told by its name; the owner's own lines are marked, and it asks before it changes one.
  expect(app.texts()).toContain("生活 PA 记下的 · 12 月 27 日 18:32");
  expect(app.texts().filter((t) => t === "固定")).toHaveLength(2);
  expect(app.texts()).toContain("你写的标着「固定」，agent 要改会先问你");
  expect(app.texts()).not.toContain("现状");
  expect(app.texts()).not.toContain("收起来");
  await app.press("‹ 项目");
  expect(app.texts()).toContain("在做的");
});

test("a new project needs a name of its own and an agent, and opens when it is made", async () => {
  const app = await start();
  await app.press("新项目");
  await app.press("建好");
  expect(app.texts()).toContain("要有个名字");
  await app.type("名字", "供应商年审");
  await app.press("建好");
  expect(app.texts()).toContain("至少选一个");
  await app.press("谁参与：生活 PA");
  await app.press("建好");
  expect(app.texts()).toContain("已经有项目叫这个名字了，收起来的也算");
  // Typed after what is there.
  await app.type("名字", "二");
  await app.press("建好");
  expect(sent(app)).toContain("project_save - 供应商年审二 [life]");
  // Its page is there, with nobody having it open.
  expect(app.texts()).toContain("改名字、agent 和目录");
  expect(app.texts()).not.toContain("新项目");
});

test("it is given a directory for its workers, which is said on its page, and taken from it", async () => {
  const app = await start();
  await app.press("老房翻新");
  expect(app.texts().some((t) => t.includes("干活"))).toBe(false);
  await app.press("改名字、agent 和目录");
  await app.type("目录", "~/nowhere");
  await app.press("存下");
  expect(app.texts()).toContain("要一个 daemon 那台电脑上已经有的目录，从 / 或 ~ 写起");
  await app.press("算了");
  await app.press("改名字、agent 和目录");
  await app.type("目录", "~/reno");
  await app.press("存下");
  expect(sent(app)).toContain("project_save p-move 老房翻新 [life,work] in ~/reno");
  expect(app.texts().some((t) => t.endsWith(" · worker 在 ~/reno 干活"))).toBe(true);
  // It stays as it is when something else is changed.
  await app.press("改名字、agent 和目录");
  await app.type("名字", "二期");
  await app.press("存下");
  expect(sent(app)).toContain("project_save p-move 老房翻新二期 [life,work] in ~/reno");
});

test("its name and agents are changed; it is put away after a hold, and taken back", async () => {
  const app = await start();
  await app.press("老房翻新");
  await app.press("改名字、agent 和目录");
  await app.type("名字", "二期");
  await app.press("谁参与：工作 PA");
  await app.press("存下");
  expect(sent(app)).toBe("sent: project_save p-move 老房翻新二期 [life]");
  await app.press("收起来");
  await app.press("撤回");
  await app.wait(5200);
  expect(sent(app)).not.toContain("project_archive");
  await app.press("收起来");
  await app.wait(5200);
  expect(sent(app)).toContain("project_archive p-move");
  expect(app.texts()).toContain("收起了「老房翻新二期」，笔记都还在，随时能拿回来");
  await app.press("拿回来");
  await app.wait(5200);
  expect(sent(app)).toContain("project_restore p-move");
});

test("我的待办 has the owner's own, and what is theirs to do in every project, with where it is from", async () => {
  const app = await start();
  await app.press("我");
  expect(app.texts()).toContain("我的待办");
  expect(app.texts()).toContain("你做 · 你写的 · 今天 09:10");
  expect(app.texts()).toContain("你做 · 生活 PA 记下的 · 昨天 18:40");
  expect(app.texts()).toContain("老房翻新 · 你做 · 生活 PA 记下的 · 今天 12:20");
  // An agent's says which one.
  expect(app.texts()).toContain("生活 PA 做 · 你写的 · 今天 09:12");
  // An agent's in a project, and what is done, are not there.
  expect(app.texts()).not.toContain("约监理周四上午来验收");
  expect(app.texts()).not.toContain("给小林订生日蛋糕");
  await app.press("我的待办：做完的 1 件");
  expect(app.texts()).toContain("给小林订生日蛋糕");
  // One of a project's is changed in that project.
  await app.press("做完了：定下瓷砖的颜色");
  expect(sent(app)).toBe('sent: todo_change p-move t-tile v1 {"done":true}');
  expect(app.texts()).not.toContain("老房翻新 · 你做 · 生活 PA 记下的 · 今天 12:20");
});

test("in a project the owner adds, changes, finishes and takes back what is to do; one is removed after a hold", async () => {
  const app = await start();
  await app.press("老房翻新");
  expect(app.texts()).toContain("工作 PA 做 · 你写的 · 昨天 10:30");
  expect(app.texts()).not.toContain("agent 做");
  await app.type("加一件待办", "选门把手");
  await app.press("agent 做");
  await app.press("加上");
  // No agent's page: the first that takes part.
  expect(sent(app)).toBe("sent: todo_add p-move life 选门把手");
  expect(app.texts()).toContain("生活 PA 做 · 你写的 · 今天 14:20");
  await app.press("做完了：选门把手");
  expect(app.texts()).not.toContain("选门把手");
  await app.press("待办：做完的 2 件");
  await app.press("做完了：选门把手");
  expect(sent(app)).toContain('t-4 v2 {"done":false}');
  await app.press("修改：选门把手");
  await app.type("改这一件", "，要黄铜的");
  await app.press("你做");
  await app.press("保存");
  expect(sent(app)).toContain('todo_change p-move t-4 v3 {"text":"选门把手，要黄铜的","by":"owner"}');
  await app.press("修改：选门把手，要黄铜的");
  await app.press("删掉 >> nth=0");
  expect(app.texts()).toContain("5 秒后删掉待办「选门把手，要黄铜的」");
  await app.press("撤回");
  await app.wait(5200);
  expect(sent(app)).not.toContain("todo_remove");
  await app.press("修改：选门把手，要黄铜的");
  await app.press("删掉 >> nth=0");
  await app.wait(5200);
  expect(sent(app)).toContain("todo_remove p-move t-4 v4");
  expect(app.texts()).toContain("删掉了「选门把手，要黄铜的」");
});

test("what did not go in stays in the field, with why", async () => {
  const app = await start();
  await app.press("老房翻新");
  await app.type("加一件待办", "太多了");
  await app.press("加上");
  expect(app.texts()).toContain("没加上：没做完的太多了，先做完或者删掉一些");
  await app.type("加一件待办", "吗");
  expect(app.texts()).not.toContain("没加上：没做完的太多了，先做完或者删掉一些");
  await app.press("加上");
  expect(sent(app)).toContain("todo_add p-move owner 太多了吗");
});

test("the owner hangs todos on a project, and takes them off, after a hold; its notes are always there", async () => {
  const app = await start();
  await app.press("供应商年审");
  expect(app.texts()).toContain("没挂。挂上就能在这里记要做的事");
  await app.press("挂上待办");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: plugin_mount p-bids todo on");
  const card = "没有要做的事。写一条，或者跟 agent 说，它会记在这里";
  expect(app.texts()).toContain(card);
  await app.press("卸下待办");
  await app.press("撤回");
  await app.wait(5200);
  expect(app.texts()).toContain(card);
  await app.press("卸下待办");
  await app.wait(5200);
  expect(sent(app)).toContain("plugin_mount p-bids todo off");
  expect(app.texts()).toContain("卸下了待办，里面的都留着");
  expect(app.texts()).not.toContain(card);
  expect(app.texts()).toContain("现状");
  expect(app.texts()).not.toContain("卸下笔记");
});

test("what the agents of a project were given hangs there or could, each told whose it is, and is hung and taken off after a hold", async () => {
  const app = await start();
  await app.press("供应商年审");
  for (const t of ["tracker", "工作 PA 的 MCP 服务器", "没挂 · 工作 PA 的 MCP 服务器", "没挂 · 工作 PA 的插件", "挂上 notes", "挂上 field-notes", "卸下 tracker"]) expect(app.texts()).toContain(t);
  // It is of an agent that takes no part.
  expect(app.texts()).not.toContain("挂上 maps");
  await app.press("挂上 field-notes");
  await app.wait(5200);
  expect(app.texts()).toContain("挂上了 field-notes");
  expect(app.texts()).toContain("卸下 field-notes");
  await app.press("卸下 tracker");
  await app.wait(5200);
  expect(app.texts()).toContain("卸下了 tracker，在这个项目里用不了它了");
  expect(app.texts()).toContain("挂上 tracker");
  expect(sent(app)).toBe("sent: plugin_mount p-bids package work/field-notes on | plugin_mount p-bids server work/tracker off");
});

test("what hangs on a project, and its notes, is made private there after a hold; about the owner all is, until they say otherwise", async () => {
  const app = await start();
  await app.press("供应商年审");
  // Its server is, its notes are not; what does not hang there has no such choice.
  expect(app.texts().filter((t) => t === "私密")).toHaveLength(1);
  expect(app.texts().filter((t) => t === "设为私密")).toHaveLength(1);
  await app.press("笔记设为私密");
  await app.press("撤回");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: none");
  await app.press("笔记设为私密");
  await app.wait(5200);
  expect(app.texts()).toContain("把「供应商年审」的笔记设成了私密");
  expect(app.texts().filter((t) => t === "私密")).toHaveLength(2);
  await app.press("tracker 不再私密");
  await app.wait(5200);
  expect(app.texts()).toContain("把「供应商年审」的 tracker 改成了不再私密");
  expect(sent(app)).toBe("sent: mount_set p-bids memory private | mount_set p-bids server work/tracker open");
  await app.press("‹ 项目");
  await app.press("我");
  const open = "读过外来内容的 agent 也能直接写进来，而每个 agent 每次开始都会读它";
  expect(app.texts().filter((t) => t === "私密")).toHaveLength(2);
  expect(app.texts()).not.toContain(open);
  await app.press("笔记不再私密");
  await app.wait(5200);
  expect(app.texts()).toContain(open);
  await app.press("待办不再私密");
  await app.wait(5200);
  expect(sent(app)).toContain("| mount_set owner memory open | mount_set owner todo open");
  expect(app.texts()).not.toContain("私密");
});

test("a server is given a key of a project's own there, which is not shown again; left empty it is as elsewhere", async () => {
  const app = await start();
  await app.press("供应商年审");
  // Only what hangs there can be given one.
  await expect(app.press("notes 单独填值")).rejects.toThrow();
  await app.press("tracker 单独填值");
  expect(app.texts()).toContain("tracker 的请求头，只在「供应商年审」里用");
  await app.press("加一项");
  await app.type("第 1 项的名字", "X Key");
  await app.press("存下");
  expect(app.texts()).toContain("有一项只填了一半");
  await app.type("第 1 项的值", "synthetic");
  await app.press("存下");
  expect(app.texts()).toContain("名字只能是字母、数字、_ 和 -，不能重复；值只能是一行，不能有换行");
  await app.press("X Key 去掉");
  await app.press("加一项");
  await app.type("第 1 项的名字", "X-Key");
  // Copied with the end of its line, it goes without: a field of one line takes none.
  await app.paste("第 1 项的值", { text: "synthetic\n" });
  await app.press("存下");
  expect(app.texts()).toContain("单独给了 X-Key");
  expect(sent(app)).toContain('mount_values p-bids server work/tracker [{"name":"X-Key","value":"synthetic"}]');
  // Changed: what is not typed again stays.
  await app.press("tracker 改单独的值");
  await app.press("存下");
  expect(sent(app).endsWith('mount_values p-bids server work/tracker [{"name":"X-Key"}]')).toBe(true);
  await app.press("tracker 改单独的值");
  await app.press("X-Key 去掉");
  await app.press("存下");
  expect(sent(app).endsWith("mount_values p-bids server work/tracker []")).toBe(true);
  expect(app.texts()).not.toContain("单独给了 X-Key");
  // An installed plugin takes the values it asks for.
  await app.press("挂上 field-notes");
  await app.wait(5200);
  await app.press("field-notes 单独填值");
  await expect(app.press("加一项")).rejects.toThrow();
  await app.type("FIELD_KEY", "synthetic-2");
  await app.press("存下");
  expect(sent(app).endsWith('mount_values p-bids package work/field-notes [{"name":"FIELD_KEY","value":"synthetic-2"}]')).toBe(true);
});

test("values of a project's own that do not do are told, there and among what is wrong with the agent", () => {
  const at = (s: typeof usual) => hangable(s, s.projects.find((p) => p.id === "p-bids")!).map((x) => [x.name, x.ownLine, ownOff(x)]);
  expect(at(ownValues)).toEqual([["field-notes", undefined, false], ["notes", undefined, false], ["tracker", "单独给了 x-key", false]]);
  expect(at(ownValuesWrong)).toEqual([["field-notes", "单独给了 FIELD_KEY，local 还用不了，去插件页看", false], ["notes", undefined, false], ["tracker", "单独给了 X-Key，没接上：HTTP 403: this key is of another team", true]]);
  expect(at(ownValuesLost).at(-1)).toEqual(["tracker", "单独给的 X-Key 要重新填，填好之前这里用不了它", true]);
  const off = (s: typeof usual) => troublesOf(s, "work", 0).map((x) => [x.status, x.text]);
  expect(off(ownValues)).toEqual([]);
  expect(off(ownValuesWrong)).toEqual([
    ["failed", "插件 tracker 在「供应商年审」：单独给了 X-Key，没接上：HTTP 403: this key is of another team"],
    ["waiting", "插件 field-notes 的 local（只给「供应商年审」）：要在 daemon 那台电脑上运行程序，你看过才让它跑"],
  ]);
  expect(off(ownValuesLost)).toEqual([["waiting", "插件 tracker 在「供应商年审」：单独给的 X-Key 要重新填，填好之前这里用不了它"]]);
});

test("of an agent's own notes made private, those about contacts and groups are said not to be", async () => {
  const app = await open(entry, desktop);
  await app.press("生活 PA >> nth=0");
  await app.press("记忆");
  expect(app.texts()).toContain("一直都在");
  await app.press("笔记设为私密");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: mount_set home:life memory private");
  expect(app.texts()).toContain("一直都在；关于联系人和群的那几篇不算私密");
});

test("nothing is hung on a project that is put away, or taken off it", async () => {
  const app = await start();
  await app.press("国庆去云南");
  expect(app.texts()).toContain("没挂 · 生活 PA 的 MCP 服务器");
  expect(app.texts()).not.toContain("挂上 maps");
  expect(app.texts()).not.toContain("设为私密");
});

test("a task and a reminder say which project they are for; one of the agent's own says nothing", async () => {
  expect(["p-bids", "owner", "home:work", "p-gone", undefined].map((id) => forProject(usual, id))).toEqual(["「供应商年审」", "「我」", undefined, undefined, undefined]);
  const app = await open(entry, desktop);
  expect(app.texts().some((t) => t.startsWith("「供应商年审」 · "))).toBe(true);
  expect(app.texts()).toContain("提醒 · 「供应商年审」");
  expect(app.texts()).toContain("提醒");
  await app.press("提醒 >> nth=0");
  // A reminder's, and the next time of a rule set for it.
  expect(app.texts().filter((t) => t === "「供应商年审」" || t === "「我」")).toEqual(["「供应商年审」", "「供应商年审」", "「我」"]);
  await app.press("任务 >> nth=0");
  expect(app.texts().filter((t) => t === "「供应商年审」")).toHaveLength(1);
  await app.press("整理三家供应商的报价对比 >> nth=1");
  expect(app.texts()).toContain("「供应商年审」");
  expect(app.texts()).toContain("‹ 任务");
});

test("what hangs on an agent's own project is with its notes, which stay", async () => {
  const app = await open(entry, desktop);
  await app.press("生活 PA >> nth=0");
  await app.press("记忆 >> nth=0");
  for (const t of ["把旧的行程笔记并成一份", "挂着的插件", "生活 PA 的 MCP 服务器", "卸下 maps", "卸下待办"]) expect(app.texts()).toContain(t);
  expect(app.texts()).not.toContain("卸下笔记");
});

test("the note an agent reads first says that the owner's lines go to its conversations with others too, unless it is private", async () => {
  const app = await open(entry, desktop);
  await app.press("生活 PA >> nth=0");
  await app.press("记忆 >> nth=0");
  expect(app.texts()).toContain("每次开始干活前它都会先读这一份。你写的那几条，它和别人说话时也看得到，也会照做");
  await app.press("笔记设为私密");
  await app.wait(5200);
  expect(app.texts()).toContain("每次开始干活前它都会先读这一份");
});

test("what an agent is to do is for one of those that take part: the one whose page it is, or another that is picked", async () => {
  const app = await start();
  await app.press("现在 >> nth=0");
  await app.press("工作 PA >> nth=0");
  await app.press("项目 >> nth=0");
  await app.press("老房翻新");
  await app.type("加一件待办", "选门把手");
  // Until it is an agent's there is none to pick.
  const picks = () => app.texts().filter((t) => t === "工作 PA").length;
  const before = picks();
  await app.press("agent 做");
  expect(picks()).toBe(before + 1);
  await app.press("加上");
  expect(sent(app)).toBe("sent: todo_add p-move work 选门把手");
  await app.press("修改：选门把手");
  await app.press("生活 PA >> nth=1");
  await app.press("保存");
  expect(sent(app)).toContain('todo_change p-move t-4 v1 {"text":"选门把手","by":"agent","agent":"life"}');
  // As it was, nothing is sent.
  await app.press("修改：选门把手");
  await app.press("保存");
  expect(sent(app)).toContain("t-4 v1");
  expect(sent(app)).not.toContain("t-4 v2");
});

test("one that no longer takes part is given nothing new, and keeps what it has", async () => {
  const app = await start();
  await app.press("老房翻新");
  await app.type("加一件待办", "选门把手");
  await app.press("agent 做");
  await app.press("生活 PA >> nth=1");
  await app.press("改名字、agent 和目录");
  await app.press("谁参与：生活 PA");
  await app.press("存下");
  expect(sent(app)).toContain("project_save");
  // What is written stays; it is now for the one that is left, and says so.
  expect(app.texts()).toContain("工作 PA 做");
  expect(app.texts()).not.toContain("agent 做");
  await app.press("加上");
  expect(sent(app)).toContain("todo_add p-move work 选门把手");
  // Its own item still names it, and can be given to the other.
  const named = () => app.texts().filter((t) => t === "生活 PA").length;
  const before = named();
  await app.press("修改：约监理周四上午来验收");
  expect(named()).toBe(before + 1);
  await app.press("工作 PA >> nth=1");
  await app.press("保存");
  expect(sent(app)).toContain('"by":"agent","agent":"work"}');
});

test("where one agent takes part, it is that one's", async () => {
  const app = await start();
  await app.press("供应商年审");
  await app.press("挂上待办");
  await app.wait(5200);
  await app.type("加一件待办", "催两家");
  await app.press("工作 PA 做");
  await app.press("加上");
  expect(sent(app)).toContain("todo_add p-bids work 催两家");
});

test("现在 says of which projects nobody wrote for long where they stand, the longest first, and leads there", async () => {
  const app = await open("./Untouched.app.tsx", desktop);
  const at = (t: string) => app.texts().indexOf(t);
  expect(app.texts()).toContain("有空看看");
  expect(at("「供应商年审」的现状，你说还是这样已经 17 天了")).toBeGreaterThan(at("刚才"));
  expect(at("「老房翻新」的现状 16 天没更新")).toBeGreaterThan(at("「供应商年审」的现状，你说还是这样已经 17 天了"));
  expect(app.texts()).toContain("可能过时了，写的还是：水电改完，等周四验收");
  // One that was put away is over.
  expect(app.texts().filter((t) => t.includes("国庆去云南"))).toEqual([]);
  await app.press("去看看 >> nth=1");
  expect(app.texts()).toContain("可能过时");
  expect(app.texts()).toContain("16 天没更新");
  expect(app.texts()).toContain("生活 PA 写的 · 12 月 12 日 20:10");
});

test("an agent's page says it of the projects it takes part in; the list marks those under way", async () => {
  const app = await open("./Untouched.app.tsx", desktop);
  await app.press("项目 >> nth=0");
  expect(app.texts().filter((t) => t === "可能过时")).toHaveLength(2);
  await app.press("国庆去云南");
  expect(app.texts()).not.toContain("可能过时");
  await app.press("生活 PA >> nth=0");
  await app.press("现在 >> nth=0");
  expect(app.texts()).toContain("「老房翻新」的现状 16 天没更新");
  expect(app.texts()).not.toContain("「供应商年审」的现状，你说还是这样已经 17 天了");
  expect(untouched(projectsUntouched.projects.find((p) => p.id === "p-trip")!)).toBeUndefined();
});

test("while every project stands where it says, nothing is said of it", async () => {
  const app = await open(entry, desktop);
  expect(app.texts()).not.toContain("有空看看");
  await app.press("项目 >> nth=0");
  expect(app.texts()).not.toContain("可能过时");
});

test("the owner says on 现在 that a project still stands so: after a hold it is not told any more, and that is said", async () => {
  const app = await open("./Untouched.app.tsx", desktop);
  await app.press("「老房翻新」的现状还是这样");
  expect(app.texts()).toContain("5 秒后记下「老房翻新」的现状还是这样");
  await app.press("撤回");
  expect(sent(app)).toBe("sent: none");
  await app.press("「老房翻新」的现状还是这样");
  await app.wait(5200);
  expect(sent(app)).toBe(`sent: project_status_confirm p-move ${projectsUntouched.projects.find((p) => p.id === "p-move")!.status!.at}`);
  expect(app.texts()).toContain("记下了，「老房翻新」的现状还是这样");
  expect(app.texts()).not.toContain("「老房翻新」的现状 16 天没更新");
  // Written anew meanwhile: it is not what they saw.
  await app.press("「供应商年审」的现状还是这样");
  await app.wait(5200);
  expect(app.texts()).toContain("没记下：刚有人写了新的，先看看新的");
  expect(app.texts()).toContain("「供应商年审」的现状，你说还是这样已经 17 天了");
});

test("they say it on the project's page too, where it then says when they did", async () => {
  const app = await open("./Untouched.app.tsx", desktop);
  await app.press("去看看「老房翻新」");
  await app.press("现状还是这样");
  await app.wait(5200);
  expect(sent(app)).toContain("project_status_confirm p-move");
  expect(app.texts()).not.toContain("可能过时");
  expect(app.texts()).toContain("生活 PA 写的 · 12 月 12 日 20:10 · 今天 14:20 你说还是这样");
  // The words are as they were.
  expect(app.texts()).toContain("水电改完，等周四验收");
});

test("who leaves the page before the hold is over meant it: it goes then, once; what was taken back does not", async () => {
  const at = (id: string) => projectsUntouched.projects.find((p) => p.id === id)!.status!.at;
  const app = await open("./Untouched.app.tsx", desktop);
  await app.press("「老房翻新」的现状还是这样");
  await app.press("撤回");
  await app.press("去看看「老房翻新」");
  expect(sent(app)).toBe("sent: none");
  await app.press("现在 >> nth=0");
  await app.press("「老房翻新」的现状还是这样");
  await app.press("去看看「老房翻新」");
  expect(sent(app)).toBe(`sent: project_status_confirm p-move ${at("p-move")}`);
  expect(app.texts()).not.toContain("可能过时");
  await app.wait(5200);
  expect(sent(app)).toBe(`sent: project_status_confirm p-move ${at("p-move")}`);
});

test("what is held on a project's page is of that project, also when it goes as another is opened", async () => {
  const at = (id: string) => projectsUntouched.projects.find((p) => p.id === id)!.status!.at;
  const app = await open("./Untouched.app.tsx", desktop);
  await app.press("去看看「老房翻新」");
  await app.press("现状还是这样");
  await app.press("‹ 项目");
  await app.press("供应商年审");
  expect(sent(app)).toBe(`sent: project_status_confirm p-move ${at("p-move")}`);
});

test("a change that went as its page was left says on the next one that it did not work, until that is read; one that worked says nothing", async () => {
  const app = await open("./Untouched.app.tsx", desktop);
  await app.press("「老房翻新」的现状还是这样");
  await app.press("去看看「供应商年审」");
  expect(sent(app)).toContain("project_status_confirm p-move");
  expect(app.texts()).not.toContain("知道了");
  await app.press("现状还是这样");
  await app.press("日志");
  expect(app.texts()).toContain("「记下「供应商年审」的现状还是这样」没做成");
  expect(app.texts()).toContain("没记下：刚有人写了新的，先看看新的");
  // On whatever page.
  await app.press("授权");
  expect(app.texts()).toContain("没记下：刚有人写了新的，先看看新的");
  await app.press("知道了");
  expect(app.texts()).not.toContain("没记下：刚有人写了新的，先看看新的");
});

test("so does one that was under way as the page was left, and one that broke in the app; where the page is still there, it says so itself", async () => {
  const app = await open("./Untouched.app.tsx", desktop);
  await app.press("项目 >> nth=0");
  await app.press("老房翻新 >> nth=0");
  await app.press("收起来");
  await app.wait(5200);
  expect(app.texts()).toContain("「收起「老房翻新」」没做成：应用里出错了，再试一次");
  expect(app.texts()).not.toContain("知道了");
  await app.press("收起来");
  await app.press("日志");
  expect(app.texts()).toContain("「收起「老房翻新」」没做成");
  expect(app.texts()).toContain("应用里出错了，再试一次");
  await app.press("知道了");
  await app.press("项目 >> nth=0");
  await app.press("国庆去云南");
  await app.press("拿回来");
  await app.wait(5200);
  await app.press("日志");
  expect(app.texts()).not.toContain("知道了");
  await app.wait(1000);
  expect(app.texts()).toContain("「拿回「国庆去云南」」没做成");
});

test("one that gives way to the next goes, and says that it did not work", async () => {
  const app = await open("./Untouched.app.tsx", desktop);
  await app.press("「供应商年审」的现状还是这样");
  await app.press("「老房翻新」的现状还是这样");
  expect(app.texts()).toContain("「记下「供应商年审」的现状还是这样」没做成");
  await app.wait(5200);
  expect(app.texts()).toContain("记下了，「老房翻新」的现状还是这样");
});
