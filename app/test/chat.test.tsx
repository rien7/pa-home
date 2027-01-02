import { expect, open, test } from "nsh/test";

const entry = "./Desk.app.tsx";
const desktop = { clock: {}, width: 1280, height: 900, platform: "macos" as const };

test("what is written in one agent's chat stays there: another's opens with its own field, and nothing picked for the first goes with it", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  app.onPick(() => [{ name: "报价单-C.pdf", type: "application/pdf", data: new Uint8Array([1, 2, 3]) }]);
  await app.press("加文件");
  await app.type("消息", "周报先别发");
  expect(app.texts()).toContain("报价单-C.pdf");
  await app.press("生活 PA · 和你的对话");
  expect(app.value("消息")).toBe("");
  expect(app.count("label:移除报价单-C.pdf")).toBe(0);
  await app.press("工作 PA · 和你的对话");
  expect(app.value("消息")).toBe("周报先别发");
});

test("what the system wrote is a line of its own, with what the call came to behind 结果", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  expect(app.texts()).toContain("你允许的 用 Add a row 已经执行了");
  // Not anyone's: no mark for "approvals" beside it.
  expect(app.texts()).not.toContain("a");
  expect(app.texts().some((t) => t.includes("r_0001"))).toBe(false);
  await app.press("结果");
  expect(app.texts().some((t) => t.includes("r_0001"))).toBe(true);
});

test("a run says its time only when the next is a while later; under the pointer a message says its own, with 复制", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  // 10:05 is followed at 10:20: nearer than fifteen minutes.
  expect(app.texts()).not.toContain("10:05");
  // 10:30 is followed at 13:50.
  expect(app.texts()).toContain("10:30");
  await app.hover("text:纪要发给 Ann 了，列了 4 条待办");
  expect(app.texts()).toContain("10:05");
  expect(app.count("label:复制这条")).toBe(1);
});

test("an ask in a conversation does not name the conversation it is in", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  expect(app.texts()).toContain("请你批准");
  expect(app.texts().filter((t) => t === "和你的对话")).toHaveLength(0);
});

test("a long conversation shows its newest, and the ones before come as it is scrolled up", async () => {
  const app = await open("./LongChat.app.tsx", desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  expect(app.texts()).toContain("第 200 条");
  expect(app.texts()).not.toContain("第 100 条");
  for (let i = 0; i < 6 && !app.texts().includes("第 100 条"); i++) {
    await app.scroll("thread", -100000);
    await app.wait(100);
  }
  expect(app.texts()).toContain("第 100 条");
  for (let i = 0; i < 6 && !app.texts().includes("第 1 条"); i++) {
    await app.scroll("thread", -100000);
    await app.wait(100);
  }
  expect(app.texts()).toContain("第 1 条");
  expect(app.texts()).toContain("第 200 条");
});

test("led to a message further back than the newest, the thread fetches back to it", async () => {
  const app = await open("./LongChatAt.app.tsx", desktop);
  await app.waitFor("text:第 20 条");
  expect(app.texts()).toContain("第 200 条");
});
