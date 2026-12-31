// The daemon an update of the app left behind: replaced by itself once, with
// what is waited for, what went wrong, and the link that comes back.
import { expect, open, test } from "nsh/test";

const page = async (how = "") => {
  const app = await open("./Replace.app.tsx", { clock: {}, width: 1280, height: 2400, platform: "macos", storage: { how } });
  // It is shown once its storage is read, which the clock does not know of.
  await app.waitUntil(() => app.texts().some((t) => t.startsWith("did: ")));
  await app.wait(100);
  return app;
};
type App = Awaited<ReturnType<typeof page>>;
const did = (app: App) => app.texts().find((t) => t.startsWith("did: "))!.slice(5);
const has = (app: App, part: string) => app.texts().some((t) => t.includes(part));

test("an older daemon is replaced by itself: what it waits for, the gap, and the new one followed", async () => {
  const app = await page();
  expect(did(app)).toBe("restart");
  // One that cannot say what it is at.
  expect(app.texts()).toContain("正在换成新的 daemon，手上的事做完就换");
  await app.press("it waits");
  expect(app.texts()).toContain("要换成新的 daemon，在等工作 PA、备份做完，最晚 14:25 换。新消息换好以后再处理");
  await app.press("现在就换");
  expect(did(app)).toBe("restart | restart_prepare 0");
  await app.press("it stops");
  await app.wait(50);
  expect(app.texts()).toContain("正在换 daemon，几秒就好");
  expect(has(app, "正在换 daemon（http://127.0.0.1:4319）")).toBe(true);
  // Nothing to press meanwhile, and nothing started beside it.
  expect(app.texts()).not.toContain("启动它");
  await app.wait(5000);
  expect(did(app)).toBe("restart | restart_prepare 0");
  await app.press("it comes up");
  await app.wait(100);
  expect(has(app, "正在换")).toBe(false);
  expect(app.texts()).toContain("已连上 daemon");
  await app.press("设置");
  expect(app.texts().filter((t) => t === "4.9.0").length).toBe(1);
});

test("it fails: said with why on 现在, not tried again by itself, and again on a press", async () => {
  const app = await page();
  await app.press("it fails");
  expect(app.texts()).toContain("daemon 没换成新的，还是旧的在运行。它是这么说的：it did not come up; see daemon.log");
  await app.press("it stops");
  await app.wait(3000);
  expect(has(app, "daemon 没换成新的，现在没有在运行的。")).toBe(true);
  expect(did(app)).toBe("restart");
  await app.press("再试一次");
  expect(did(app)).toBe("restart | restart");
  await app.press("it is not there");
  expect(has(app, "没找到应用自带的那一个")).toBe(true);
  // It came up after all, by whoever: there is nothing left to say.
  await app.press("it comes up");
  await app.wait(3000);
  expect(has(app, "没换成")).toBe(false);
});

test("one that is as old again is said, not replaced over and over", async () => {
  const app = await page();
  await app.press("it stops");
  await app.press("it is as old");
  await app.wait(3000);
  expect(has(app, "换过了，在运行的还是旧的那一版")).toBe(true);
  expect(did(app)).toBe("restart");
});

test("the same version stays, and so does a newer one, whose data this app's may not read", async () => {
  for (const how of ["same", "newer"]) {
    const app = await page(how);
    await app.wait(3000);
    expect(did(app)).toBe("");
    expect(has(app, "正在换")).toBe(false);
  }
});

test("one that speaks an older protocol is replaced too", async () => {
  const app = await page("protocol");
  expect(did(app)).toBe("restart");
  expect(app.texts()).toContain("正在换 daemon");
  await app.press("it fails");
  expect(app.texts()).toContain("没换成。它是这么说的：");
  await app.press("换成新的");
  expect(did(app)).toBe("restart | restart");
  await app.press("it comes up");
  await app.wait(3000);
  expect(app.texts()).toContain("已连上 daemon");
});

test("another computer's daemon is not this app's to replace, and stays connected", async () => {
  const app = await page("two");
  expect(did(app)).toBe("restart");
  await app.press("it stops");
  await app.press("it comes up");
  await app.wait(3000);
  expect(did(app)).toBe("restart");
  expect(app.texts()).toContain("far: live");
  expect(app.texts()).toContain("连着 2 台电脑");
});
