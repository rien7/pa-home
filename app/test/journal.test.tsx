import { expect, open, test } from "nsh/test";
import { toUsage } from "./ways";

const desktop = { clock: {}, width: 1280, height: 1600, platform: "macos" as const };
const has = (app: { texts(): string[] }, part: string) => app.texts().some((t) => t.includes(part));

test("from a message to the turn that handled it, and from there to what it said", async () => {
  const app = await open("./Desk.app.tsx", desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  // Once per turn, at its first message.
  expect(app.texts().filter((t) => t === "做了 35 秒").length).toBe(1);
  await app.press("做了 35 秒");
  // It opens on the agent's record, beside its timeline.
  expect(app.texts()).toContain("工作 PA · 记录");
  expect(app.texts()).toContain("输入");
  expect(app.texts()).toContain("把报价单-B 放进供应商目录");
  expect(app.texts().some((t) => t.endsWith("首字 2.2 秒"))).toBe(true);
  await app.press("和你的对话：去对话 >> nth=1");
  expect(app.texts()).toContain("报价单-B.pdf");
});

test("failures that came back are told once, and can be looked at alone", async () => {
  const app = await open("./Journal.app.tsx", desktop);
  await app.press("日志 >> nth=0");
  expect(app.texts()).toContain("反复没做成");
  expect(app.texts()).toContain("3 次 · 11:02 到 14:11");
  expect(app.texts()).toContain("停在半路，没做完");
  await app.press("只看这些");
  expect(app.texts()).not.toContain("停在半路，没做完");
  expect(app.texts().filter((t) => t.startsWith("没做成：connect")).length).toBeGreaterThanOrEqual(3);
  await app.press("看全部");
  expect(app.texts()).toContain("停在半路，没做完");
});

test("what a turn cost is told where the runtime says it, and nowhere else", async () => {
  const priced = await open("./Journal.app.tsx", desktop);
  await priced.press("日志 >> nth=0");
  expect(has(priced, "花了 $")).toBe(true);
  await toUsage(priced);
  expect(has(priced, "有的运行时还报了花多少钱")).toBe(true);
  const app = await open("./Desk.app.tsx", desktop);
  await app.press("日志 >> nth=0");
  expect(has(app, "花了 $")).toBe(false);
  expect(has(app, "反复没做成")).toBe(false);
  await toUsage(app);
  expect(has(app, "只报 token，不报花了多少钱")).toBe(true);
});

test("narrow: a turn opens as its own screen, and back returns to the list", async () => {
  const app = await open("./Journal.app.tsx", { clock: {}, width: 390, height: 844, platform: "macos" as const });
  await app.press("日志 >> nth=0");
  expect(app.texts()).not.toContain("步骤");
  await app.press("停在半路，没做完");
  expect(app.texts()).toContain("步骤");
  expect(has(app, "没有结果")).toBe(true);
  await app.press("回到日志");
  expect(app.texts()).not.toContain("步骤");
});

test("a messenger nothing comes through is said on 现在, which leads to 联系人", async () => {
  const app = await open("./Deaf.app.tsx", desktop);
  expect(app.texts()).toContain("生活 PA 的 Telegram 从 14:02 起连不上，那边的消息收不到");
  expect(app.texts()).toContain("生活 PA 的微信登录失效了，那边的消息收不到");
  await app.press("看联系人 >> nth=1");
  expect(app.texts()).toContain("在哪能找到它");
  const fine = await open("./Desk.app.tsx", desktop);
  expect(has(fine, "那边的消息收不到")).toBe(false);
});
