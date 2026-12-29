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
  await app.press("任务");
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
  await app.press("任务");
  expect(app.texts()).toContain("最近 3 小时");
});
