import { expect, open, test } from "nsh/test";

const entry = "./Desk.app.tsx";
const desktop = { clock: {}, width: 1280, height: 900, platform: "macos" as const };
const sent = (app: { texts(): string[] }) => app.texts().find((t) => t.startsWith("sent:")) ?? "";

test("an approval is held five seconds, then sent to the daemon as the option's id", async () => {
  const app = await open(entry, desktop);
  expect(app.texts()).toContain("把第 52 周周报发到团队频道");
  await app.press("允许一次 · 推荐");
  expect(app.texts()).toContain("撤回");
  await app.wait(2000);
  expect(sent(app)).toBe("sent: none");
  await app.wait(3200);
  expect(sent(app)).toBe("sent: answer work chat 41 allow");
  expect(app.texts()).toContain("已允许，它会接着做");
});

test("undo inside the hold sends nothing", async () => {
  const app = await open(entry, desktop);
  await app.press("允许一次 · 推荐");
  await app.press("撤回");
  await app.wait(6000);
  expect(sent(app)).toBe("sent: none");
});

test("an answer in words goes as the words", async () => {
  const app = await open(entry, desktop);
  await app.type("用自己的话回答 >> nth=0", "改成周日");
  await app.press("发送");
  await app.wait(5200);
  expect(sent(app)).toContain("answer work t2 7 改成周日");
});

test("the sidebar opens tasks; a task opens its page; a note is sent", async () => {
  const app = await open(entry, desktop);
  await app.press("任务 >> nth=0");
  expect(app.texts()).toContain("最近 3 小时");
  await app.press("整理三家供应商的报价对比");
  expect(app.texts()).toContain("来往");
  expect(app.texts()).toContain("提取供应商 B 的报价和条款");
  await app.type("补充说明", "C 的也放进去");
  await app.press("发送");
  expect(sent(app)).toBe("sent: note_task work t1 C 的也放进去");
});

test("the chat sends what you type to the agent", async () => {
  const app = await open(entry, desktop);
  await app.press("工作 PA");
  await app.press("对话");
  await app.type("消息", "周报先别发");
  await app.press("发送");
  expect(sent(app)).toBe("sent: text work 周报先别发");
});

test("narrow: the sections are tabs under the top bar", async () => {
  const app = await open(entry, { clock: {} });
  await app.press("任务 >> nth=0");
  expect(app.texts()).toContain("最近 3 小时");
});

test("narrow: a task in the list keeps its steps and start under its title, and still opens", async () => {
  const app = await open(entry, { clock: {}, width: 390, height: 844, platform: "macos" as const });
  await app.press("任务 >> nth=0");
  expect(app.texts()).toContain("2/5");
  expect(app.texts()).toContain("14:08 起");
  await app.press("整理三家供应商的报价对比");
  expect(app.texts()).toContain("来往");
});

test("memory: a line shows what it said before; an edit is held, then sent with what the line read", async () => {
  const app = await open(entry, desktop);
  await app.press("工作 PA >> nth=0");
  await app.press("记忆");
  expect(app.texts()).toContain("要你看一眼");
  // The owner's lines, one here and one about a contact: the agent asks before it changes them.
  expect(app.texts().filter((t) => t === "固定")).toHaveLength(2);
  await app.press("报价对比用公司模板，放在共享盘「采购」");
  // The line before the owner's edit, struck through on the rail.
  expect(app.texts()).toContain("报价对比用公司模板");
  await app.press("改");
  // The field starts with the line as it reads.
  await app.type("改这一条", "（2026）");
  await app.press("保存");
  expect(app.texts()).toContain("撤回");
  await app.wait(2000);
  expect(sent(app)).toBe("sent: none");
  await app.wait(3200);
  expect(sent(app)).toBe("sent: memory_edit home:work MEMORY.md:2=- 报价对比用公司模板，放在共享盘「采购」（2026）");
});

test("memory: keeping one of two duplicates removes the other; undo sends nothing", async () => {
  const app = await open(entry, desktop);
  await app.press("工作 PA >> nth=0");
  await app.press("记忆");
  await app.press("只留这条 >> nth=0");
  await app.press("撤回");
  await app.wait(5500);
  expect(sent(app)).toBe("sent: none");
  expect(app.texts().some((t) => t.startsWith("撤回了"))).toBe(true);
  await app.press("只留这条 >> nth=0");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: memory_edit home:work notes/suppliers.md:4=-");
});

test("memory across agents is a list to pick one", async () => {
  const app = await open(entry, desktop);
  await app.press("记忆");
  expect(app.texts()).toContain("3 处要看一眼");
  await app.press("生活 PA >> nth=1");
  expect(app.texts()).toContain("可能重复");
  expect(app.texts()).toContain("对花生过敏");
});

test("memory, narrow: a line opens as its own screen, and back returns to the list", async () => {
  const app = await open(entry, { clock: {}, width: 390, height: 844, platform: "macos" as const });
  await app.press("工作 PA");
  await app.press("记忆 >> nth=0");
  expect(app.texts()).not.toContain("‹ 记忆");
  await app.press("Ann 喜欢先看结论，再看表");
  expect(app.texts()).toContain("‹ 记忆");
  expect(app.texts()).not.toContain("要你看一眼");
  await app.press("‹ 记忆");
  expect(app.texts()).toContain("要你看一眼");
});

test("grants: each lasting grant says how it came; 收回 is held, then sent", async () => {
  const app = await open(entry, desktop);
  await app.press("授权");
  expect(app.texts()).toContain("calendar_write");
  expect(app.texts().some((t) => t.includes("在「把周会挪到周三上午」时选了以后都允许"))).toBe(true);
  // A call held to run on the answer, with its window.
  expect(app.texts()).toContain("答应后才执行");
  expect(app.texts().some((t) => t.endsWith("过期"))).toBe(true);
  expect(app.texts()).toContain("给供应商 C 发催促邮件");
  await app.press("收回 >> nth=1");
  await app.press("撤回");
  await app.wait(5500);
  expect(sent(app)).toBe("sent: none");
  await app.press("收回 >> nth=1");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: revoke_grant work work tool:calendar_write");
  expect(app.texts().some((t) => t.startsWith("收回了 calendar_write"))).toBe(true);
  // One for a project alone says which.
  await app.press("收回 >> nth=3");
  await app.wait(5200);
  expect(app.texts()).toContain("收回了「供应商年审」的 tracker__add_row：下次要用时会再问你");
  expect(sent(app)).toContain("| revoke_grant work work tool:tracker__add_row@p-bids");
});

test("a line being taken out of one agent's notes is taken out of that one's when another is picked", async () => {
  const app = await open(entry, desktop);
  await app.press("工作 PA >> nth=0");
  await app.press("记忆 >> nth=0");
  await app.press("删掉 >> nth=0");
  expect(app.texts().some((t) => t.startsWith("5 秒后删掉"))).toBe(true);
  await app.press("生活 PA >> nth=0");
  expect(sent(app)).toMatch(/^sent: memory_edit home:work /);
});

test("a grant that is being taken back is taken back when the page is left", async () => {
  const app = await open(entry, desktop);
  await app.press("授权");
  await app.press("收回 >> nth=1");
  await app.press("日志");
  expect(sent(app)).toBe("sent: revoke_grant work work tool:calendar_write");
});

test("an agent that cannot run says why, and takes no message", async () => {
  const app = await open("./Refused.app.tsx", desktop);
  expect(app.texts()).toContain("Claude Code 没装");
  await app.press("生活 PA >> nth=0");
  await app.press("对话");
  expect(app.texts()).toContain("Claude Code 没装，现在收不到消息");
  expect(app.texts()).not.toContain("发送");
});

test("a message that does not arrive says so and stays in the field", async () => {
  const app = await open("./Refused.app.tsx", desktop);
  await app.press("工作 PA >> nth=0");
  await app.press("对话");
  await app.type("消息", "周报先别发");
  await app.press("发送");
  expect(app.texts()).toContain("没送到：它现在没在运行");
  // Still there to send again.
  await app.press("发送");
  expect(app.texts()).toContain("没送到：它现在没在运行");
});
