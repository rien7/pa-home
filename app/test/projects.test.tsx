import { expect, open, test } from "nsh/test";

import { usual } from "../data/fixture";
import { authorIn, inHand, openWord, projectLine, projectName } from "../data/words";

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
  expect([projectName(owner!), projectLine(owner!, usual.now)]).toEqual(["我", "关于你的事 · 3 条"]);
  expect(projectName({ ...p, on: "家里的 Mac mini" } as never)).toBe("老房翻新 · 家里的 Mac mini");
  expect(projectLine(p, usual.now)).toBe("水电改完，等周四验收 · 今天 12:20");
  expect(projectLine({ ...p, status: undefined }, usual.now)).toBe("还没有现状 · 9 条");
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
  for (const t of ["我", "老房翻新", "水电改完，等周四验收 · 今天 12:20", "供应商年审", "收起来的", "国庆去云南"]) expect(app.texts()).toContain(t);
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
  expect(app.texts()).toContain("改名字和 agent");
  expect(app.texts()).not.toContain("新项目");
});

test("its name and agents are changed; it is put away after a hold, and taken back", async () => {
  const app = await start();
  await app.press("老房翻新");
  await app.press("改名字和 agent");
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
