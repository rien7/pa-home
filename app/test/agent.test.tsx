import { expect, open, test } from "nsh/test";

const desktop = { clock: {}, width: 1280, height: 1600, platform: "macos" as const };
const sent = (app: { texts(): string[] }) => app.texts().find((t) => t.startsWith("sent:")) ?? "";
const has = (app: { texts(): string[] }, part: string) => app.texts().some((t) => t.includes(part));
const start = async () => {
  const app = await open("./Desk.app.tsx", desktop);
  await app.press("工作 PA >> nth=0");
  return app;
};

test("a face at the top opens its agent's page: its day alone, and what is off in what is its, each leading to where it is settled", async () => {
  const app = await start();
  // Its asks only, not the other one's.
  expect(app.texts()).toContain("把第 52 周周报发到团队频道");
  expect(app.texts()).not.toContain("周六晚饭订哪家？");
  for (const t of ["进行中", "即将", "最近", "配置问题", "记忆 3 处待处理", "1 条陌生来信"]) expect(app.texts()).toContain(t);
  // No 全部 to pick, and the sidebar counts every agent's.
  expect(app.count("text:全部")).toBe(0);
  await app.press("记忆 3 处待处理：查看");
  expect(app.texts()).toContain("要你看一眼");
  expect(app.texts()).not.toContain("5 条 · 1 份笔记 · 最近改动 今天 11:30");
  // A section of the sidebar is every agent's again.
  await app.press("现在");
  expect(app.texts()).toContain("周六晚饭订哪家？");
});

test("its settings: each row how it stands, and the way to where it is changed, of this agent alone", async () => {
  const app = await start();
  await app.press("工作 PA · 设置");
  expect(app.texts()).toContain("工作 PA · 设置");
  for (const t of ["Claude Code · opus · 很高 · 快速", "跟随全局：先问你", "Telegram 已连接 · 微信、飞书未连接", "1 条陌生来信", "2 条启用", "早上说今天的会、会前提醒", "3 处待处理", "4 项长期授权"]) expect(app.texts()).toContain(t);
  await app.press("授权 >> nth=1");
  expect(has(app, "工作 PA不用问你就能做的 4 件事")).toBe(true);
  await app.press("工作 PA >> nth=0");
  await app.press("工作 PA · 设置");
  await app.press("运行时与模型");
  expect(app.texts()).toContain("工作 PA 的设置");
  // Leaving the form without saving goes back to its settings.
  await app.press("取消");
  expect(app.texts()).toContain("工作 PA · 设置");
  await app.press("复制为新 agent");
  expect(app.texts()).toContain("新 agent");
  expect(sent(app)).toBe("sent: none");
});

test("its record: turns and what the owner did in one timeline, narrowed by a filter; the turn beside it, titled by where it replied", async () => {
  const app = await start();
  await app.press("工作 PA · 记录");
  await app.waitFor("text:给「供应商年审」挂上了 tracker");
  // The newest turn that came to something is open: what it sent is its result, so its title is where it went.
  expect(app.texts()).toContain("回复 飞书 · Ann");
  // What it read, as the conversation has it.
  await app.waitFor("text:供应商 B 的报价表你那边有吗？");
  for (const t of ["输入", "步骤", "输出", "memory_search", "查「供应商」，找到 3 条"]) expect(app.texts()).toContain(t);
  // A message it sent that is not its result, under the turn.
  expect(app.texts()).toContain("第 52 周周报写好了，发到团队频道前要你点头");
  await app.press("操作");
  expect(app.texts()).not.toContain("好，交给一个 worker 去做，做完告诉你");
  expect(app.texts()).toContain("收回了长期允许的 send_mail");
  await app.press("撤销 >> nth=0");
  await app.waitUntil(() => sent(app).includes("action_undo"));
  await app.press("发出的消息");
  expect(app.texts()).toContain("写好了，等你批准");
  expect(app.texts()).not.toContain("收回了长期允许的 send_mail");
  await app.press("全部");
  await app.press("写好了，等你批准");
  expect(app.texts()).toContain("13:50 · 定时");
  expect(app.texts()).toContain("第 52 周周报写好了，发到团队频道前要你点头");
});

test("its numbers: tokens by day, the tools of today's turns, what woke them, how fast, and its account, which leads to every agent's use", async () => {
  const app = await start();
  await app.press("工作 PA · 记录");
  await app.press("统计");
  for (const t of ["今天 51.4 万 token · 17 轮", "今天 7 种", "task_start", "3 次 · 均 110ms", "今天 5 轮", "收到消息", "4 轮", "首字 · 中位", "账号额度"]) expect(app.texts()).toContain(t);
  await app.press("用量");
  expect(app.texts()).toContain("生活 PA");
});

test("back from its settings and its record is its page", async () => {
  const app = await start();
  await app.press("工作 PA · 记录");
  await app.press("回到工作 PA");
  expect(app.texts()).toContain("配置问题");
  await app.press("工作 PA · 设置");
  await app.press("回到工作 PA");
  expect(app.texts()).toContain("配置问题");
});
