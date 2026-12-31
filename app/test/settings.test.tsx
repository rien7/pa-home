import { expect, open, test } from "nsh/test";

import { clockWord, minutesOf } from "../data/words";

const page = async () => {
  const app = await open("./Settings.app.tsx", { clock: {}, width: 1280, height: 2400, platform: "macos" });
  await app.press("设置");
  return app;
};
const sent = (app: { texts(): string[] }) => (app.texts().find((t) => t.startsWith("sent:")) ?? "").slice(6).split(" | ");

test("a time of day in and out", () => {
  expect(["23:00", "7:5", "7", " 8：30 ", "24:00", "8:60", "later", ""].map(minutesOf)).toEqual([1380, null, 420, 510, null, null, null, null]);
  expect([0, 485, 1439].map(clockWord)).toEqual(["00:00", "08:05", "23:59"]);
});

test("the name is kept on 存下, which is there only while it differs", async () => {
  const app = await page();
  expect(app.texts()).not.toContain("存下");
  await app.clear("agent 怎么叫你");
  await app.type("agent 怎么叫你", "小林");
  await app.press("存下");
  expect(sent(app)).toEqual(["owner_update 小林"]);
  expect(app.texts()).not.toContain("存下");
});

test("a zone is picked at once, or typed; one that is none is said at the field", async () => {
  const app = await page();
  await app.press("东京");
  await app.press("别的");
  await app.type("时区的名字", "Mars/Base");
  await app.press("存下");
  expect(app.texts()).toContain("没有这个时区。写成 Asia/Shanghai 这样");
  await app.clear("时区的名字");
  await app.type("时区的名字", "Australia/Sydney");
  await app.press("存下");
  expect(app.texts()).not.toContain("没有这个时区。写成 Asia/Shanghai 这样");
  await app.press("English");
  await app.press("跟着对话");
  expect(sent(app)).toEqual(['settings_update {"timeZone":"Asia/Tokyo"}', 'settings_update {"timeZone":"Mars/Base"}', 'settings_update {"timeZone":"Australia/Sydney"}', 'settings_update {"language":"en"}', 'settings_update {"language":null}']);
});

test("quiet hours: a night by default, changed by typing; without notices there are none", async () => {
  const app = await page();
  await app.press("每天");
  await app.clear("到几点");
  await app.type("到几点", "nine");
  await app.press("存下");
  expect(app.texts()).toContain("写成 23:00 这样，开始和结束不能一样");
  await app.clear("到几点");
  await app.type("到几点", "9");
  await app.press("存下");
  expect(sent(app).at(-1)).toBe('settings_update {"quiet":{"from":1380,"to":540}}');
  await app.press("通知你");
  expect(app.texts()).not.toContain("安静时段");
});

test("letting agents do as they like waits five seconds and can be taken back; asking less does not", async () => {
  const app = await page();
  await app.press("直接放行");
  expect(app.texts()).toContain("5 秒后让所有 agent 直接放行");
  await app.press("撤回");
  expect(sent(app)).toEqual(["none"]);
  await app.press("一律不许");
  expect(sent(app)).toEqual(['settings_update {"approvals":"deny"}']);
  await app.press("直接放行");
  await app.wait(5200);
  expect(sent(app).at(-1)).toBe('settings_update {"approvals":"allow"}');
});

test("an agent with a mode of its own is named, and its form changes it", async () => {
  const app = await page();
  expect(app.texts()).toContain("生活 PA 单独设了：直接放行");
  await app.press("去改");
  await app.press("跟着设置，先问你");
  await app.press("保存");
  expect(sent(app).at(-1)).toMatch(/^agent_update life v1 /);
  expect(sent(app).at(-1)).not.toContain("approvals");
});

test("the daemon starts at login or not", async () => {
  const app = await page();
  await app.press("登录时启动");
  expect(sent(app)).toEqual(["service_set false"]);
  expect(app.texts()).toContain("现在要打开应用才会启动它。启动后关掉应用它也还在");
});

test("what is held goes when the page is left", async () => {
  const app = await page();
  await app.press("直接放行");
  await app.press("诊断");
  expect(sent(app)).toEqual(['settings_update {"approvals":"allow"}']);
});

test("the judge: another provider is had once its key is given, which is never shown; its model is typed in; 不用 is none", async () => {
  const app = await page();
  expect(app.texts()).toContain("判断");
  expect(app.texts()).toContain("换一个密钥");
  await app.press("TypeSafe");
  expect(app.texts()).toContain("TypeSafe 的密钥");
  // Nothing is sent until its key is.
  expect(sent(app)).toEqual(["none"]);
  await app.type("密钥", "sk-synthetic");
  await app.press("存下");
  expect(sent(app)).toEqual(['judge_set {"provider":"typesafe","key":"sk-synthetic"}']);
  expect(app.texts()).toContain("换一个密钥");
  await app.type("模型", "jev-mini");
  await app.press("存下");
  expect(sent(app).at(-1)).toBe('judge_set {"provider":"typesafe","model":"jev-mini"}');
  await app.press("不用");
  expect(sent(app).at(-1)).toBe("judge_set null");
  expect(app.texts()).not.toContain("换一个密钥");
});
