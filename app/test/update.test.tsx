import { expect, open, test } from "nsh/test";
import manifest from "../nsh.json";

const page = async (how: string) => {
  const app = await open("./Update.app.tsx", { clock: {}, width: 1280, height: 2400, platform: "macos", storage: { how } });
  // It is shown once its storage is read, which the clock does not know of.
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("asked: ")));
  await app.wait(50);
  return app;
};
type App = Awaited<ReturnType<typeof page>>;
const asked = (app: App) => app.texts().find((t) => t.startsWith("asked: "))!.slice(7);
const has = (app: App, part: string) => app.texts().some((t) => t.includes(part));

test("a newer one is said on 现在, and got and put in only when asked", async () => {
  const app = await page("");
  expect(app.texts()).toContain("应用有新的：1.1.0");
  expect(asked(app)).toBe("look");
  await app.press("去设置");
  expect(app.texts()).toContain("提醒可以按周重复了");
  await app.press("更新");
  await app.wait(100);
  expect(app.texts()).toContain("正在下载 1.1.0，25%");
  await app.wait(1000);
  expect(app.texts()).toContain("1.1.0 下载好了，重启应用就换上");
  await app.press("重启换上");
  await app.wait(100);
  expect(app.texts()).toContain("正在换成 1.1.0，马上重启");
  expect(asked(app)).toBe("look get restart");
});

test("it can go in when the app is closed", async () => {
  const app = await page("");
  await app.press("去设置");
  await app.press("更新");
  await app.wait(1100);
  await app.press("退出时再换");
  await app.wait(50);
  expect(app.texts()).toContain("1.1.0 会在你退出应用时换上");
  expect(asked(app)).toBe("look get onquit");
  // It waits: nothing is looked for over it.
  await app.wait(5000);
  expect(asked(app)).toBe("look get onquit");
});

test("getting it can be stopped, and a broken one is tried again", async () => {
  const app = await page("broken");
  await app.press("去设置");
  await app.press("更新");
  await app.press("不下了");
  await app.wait(1100);
  expect(app.texts()).toContain("有新的：1.1.0");
  const other = await page("broken");
  await other.press("去设置");
  await other.press("更新");
  await other.wait(1100);
  expect(other.texts()).toContain("没下载下来");
  expect(other.texts()).toContain("connection reset");
  await other.press("再试一次");
  await other.wait(1100);
  expect(other.texts()).toContain("1.1.0 下载好了，重启应用就换上");
});

test("one that does not go in leaves this one", async () => {
  const app = await page("stuck");
  await app.press("去设置");
  await app.press("更新");
  await app.wait(1100);
  await app.press("重启换上");
  await app.wait(600);
  expect(app.texts()).toContain("没换成，还是现在这个");
  expect(app.texts()).toContain("the directory is locked");
});

test("it looks again by itself, and keeps quiet when that fails", async () => {
  const app = await page("later");
  expect(has(app, "应用有新的")).toBe(false);
  await app.wait(5000);
  expect(app.texts()).toContain("应用有新的：1.1.0");
  const down = await page("unreachable");
  await down.press("设置");
  expect(down.texts()).toContain("还没查过有没有新的");
  await down.press("查一下");
  await down.wait(50);
  expect(down.texts()).toContain("没查成");
  expect(down.texts()).toContain("could not reach the update source");
});

test("where the app cannot be replaced, its page is opened", async () => {
  const app = await page("fixed");
  await app.press("去设置");
  await app.press("去下载");
  expect(app.openedUrls()).toEqual(["https://example.com/pa-home.tar.gz"]);
});

test("a daemon ahead of the app: the update is right there", async () => {
  const app = await page("ahead");
  expect(app.texts()).toContain("应用该升级了");
  await app.press("更新");
  await app.wait(1100);
  expect(app.texts()).toContain("1.1.0 下载好了，重启应用就换上");
});

test("a daemon left behind by an update is said on 现在", async () => {
  const app = await page("none");
  // The app says the version it was built as.
  expect(app.texts()).toContain(`应用是 ${manifest.version}，在运行的 daemon 是 0.9.0`);
  await app.press("去设置");
  await app.press("换成应用这边的");
  expect(asked(app)).toBe("look replace");
});

test("an app that says nowhere to look does not look", async () => {
  const app = await page("off");
  expect(asked(app)).toBe("");
  await app.press("设置");
  expect(app.texts()).toContain("这一份应用没写从哪里更新，有新的要自己装");
});
