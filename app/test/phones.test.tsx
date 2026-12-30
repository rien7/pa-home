import { expect, open, test } from "nsh/test";

import { newTopic, serverOf, subscribeLink, topicOf } from "../data/phone";
import { PHONE_TEXT } from "../data/words";

const page = async (how: "none" | "center" | "two" | "refused") => {
  const app = await open("./Phones.app.tsx", { clock: {}, width: 1280, height: 2600, platform: "macos", storage: { how } });
  await app.waitFor("text:设置");
  await app.press("设置");
  return app;
};
type App = Awaited<ReturnType<typeof page>>;
const sent = (app: App) => (app.texts().find((t) => t.startsWith("sent:")) ?? "").slice(6).split(" | ");
const has = (app: App, part: string) => app.texts().some((t) => t.includes(part));

test("a topic is as long as a key, and each kind of phone has its way to it", () => {
  const topics = Array.from({ length: 50 }, newTopic);
  expect(topics.every((t) => /^[0-9a-f]{32}$/.test(t))).toBe(true);
  expect(new Set(topics).size).toBe(50);
  expect(["", " https://ntfy.example.com// ", "ntfy.example.com", "http://ntfy.example.com"].map(serverOf)).toEqual(["https://ntfy.sh", "https://ntfy.example.com", "https://ntfy.example.com", "http://ntfy.example.com"]);
  const at = "https://ntfy.example.com/abc";
  expect(topicOf(at)).toEqual({ server: "https://ntfy.example.com", topic: "abc" });
  expect([subscribeLink(at, "android"), subscribeLink(at, "iphone")]).toEqual(["ntfy://ntfy.example.com/abc?display=pa-home", at]);
});

test("without a center nothing can be added, and where to connect one is said", async () => {
  const app = await page("none");
  expect(has(app, "要先接上中心，才能让手机响")).toBe(true);
  expect(app.texts()).not.toContain("加一个手机提醒");
});

test("a phone is added with a topic of its own at ntfy.sh, and how to come to it is shown at once", async () => {
  const app = await page("center");
  await app.press("加一个手机提醒");
  await app.press("加上");
  const [, address, ...text] = sent(app)[0]!.split(" ");
  expect(address).toMatch(/^https:\/\/ntfy\.sh\/[0-9a-f]{32}$/);
  expect(text.join(" ")).toBe(PHONE_TEXT);
  expect(PHONE_TEXT).toContain("{count}");
  expect(app.texts()).toContain(address!);
  expect(has(app, "它会打开 ntfy，直接订阅上")).toBe(true);
  await app.press("iPhone");
  expect(has(app, "iPhone 上的 ntfy 不能扫码订阅")).toBe(true);
  expect(has(app, "主题名就是钥匙")).toBe(true);
  await app.press("收起");
  expect(app.texts()).not.toContain(address!);
});

test("another server is taken as it is typed; one that is none is said at the field, with nothing added", async () => {
  const app = await page("center");
  await app.press("加一个手机提醒");
  await app.clear("ntfy 服务器");
  await app.type("ntfy 服务器", "https://wrong/path");
  await app.press("加上");
  expect(has(app, "要一个 https:// 开头的地址")).toBe(true);
  await app.clear("ntfy 服务器");
  await app.type("ntfy 服务器", "NTFY.example.com/");
  await app.press("加上");
  expect(sent(app)[1]).toMatch(/^push_target_add https:\/\/NTFY\.example\.com\/[0-9a-f]{32} /);
  expect(has(app, "要一个 https:// 开头的地址")).toBe(false);
  // Shown as the daemon keeps it.
  expect(has(app, "https://ntfy.example.com/")).toBe(true);
  await app.press("iPhone");
  expect(has(app, "服务器填 https://ntfy.example.com")).toBe(true);
});

test("one is removed after five seconds, and can be kept until then", async () => {
  const app = await page("two");
  expect(has(app, "从「公司笔记本」加的，收回它时一起移除")).toBe(true);
  await app.press("移除 ntfy.sh · …0a1f");
  expect(app.texts()).toContain("5 秒后移除「ntfy.sh · …0a1f」");
  await app.press("撤回");
  expect(sent(app)).toEqual(["none"]);
  await app.press("移除 ntfy.sh · …0a1f");
  await app.wait(5200);
  expect(sent(app)).toEqual(["push_target_remove 1"]);
  expect(app.texts()).not.toContain("ntfy.sh · …0a1f");
  expect(app.texts()).toContain("ntfy.example.com · …7c2e");
});

test("without notices no phone rings either, and that is said", async () => {
  const app = await page("two");
  expect(has(app, "手机也不会响")).toBe(false);
  await app.press("不通知");
  expect(app.texts()).toContain("上面选了「不通知」，手机也不会响");
});

test("a token the center does not take for this is said, and what another needs, until it is taken", async () => {
  const app = await page("refused");
  expect(has(app, "这台的令牌不能发提醒")).toBe(true);
  expect(has(app, "push:wake 和 push:target")).toBe(true);
  await app.press("移除 ntfy.sh · …0a1f");
  await app.wait(5200);
  expect(has(app, "这台的令牌不能发提醒")).toBe(false);
});
