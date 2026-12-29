import { expect, open, test } from "nsh/test";

const entry = "./AskFlow.app.tsx";

test("an answer is held, then sent, then runs and reports", async () => {
  const app = await open(entry, { clock: {} });
  await app.press("允许一次");
  expect(app.texts()).toContain("5 秒后发出");
  expect(app.texts()).toContain("撤回");
  await app.wait(2100);
  expect(app.texts()).toContain("3 秒后发出");
  await app.wait(3000);
  expect(app.texts()).toContain("允许一次 · 正在执行");
  await app.wait(1100);
  expect(app.texts()).toContain("读了 12 封");
  expect(app.texts()).not.toContain("撤回");
});

test("undo inside the hold reopens the card and sends nothing", async () => {
  const app = await open(entry, { clock: {} });
  await app.press("允许一次");
  await app.press("撤回");
  expect(app.texts()).toContain("撤回了「允许一次」，还没发出，可以重新选");
  await app.wait(6000);
  expect(app.texts()).not.toContain("允许一次 · 正在执行");
  expect(app.texts()).toContain("允许一次");
});

test("a refusal is passed on without running anything", async () => {
  const app = await open(entry, { clock: {} });
  await app.press("拒绝");
  await app.wait(5100);
  expect(app.texts()).toContain("已告诉它");
  expect(app.texts()).not.toContain("拒绝 · 正在执行");
});

test("an answer in your own words is held, undone with the words kept, then sent", async () => {
  const app = await open(entry, { clock: {} });
  await app.type("用自己的话回答", "改到下周");
  await app.press("发送");
  expect(app.texts()).toContain("「改到下周」");
  await app.press("撤回");
  expect(app.texts()).toContain("撤回了「改到下周」，还没发出，可以重新选");
  await app.press("发送");
  await app.wait(5100);
  expect(app.texts()).toContain("已转告它");
});
