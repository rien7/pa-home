import { expect, open, test } from "nsh/test";

const start = () => open("./Alerts.app.tsx", { clock: {}, width: 1280, height: 900, platform: "macos" });
const did = (app: { texts(): string[] }) => (app.texts().find((t) => t.startsWith("did:")) ?? "").slice(5).split(" | ");

test("what waits when the app opens is a number on its icon, not a notification", async () => {
  const app = await start();
  expect(did(app)).toEqual(["badge 3"]);
});

test("an ask that comes while you look elsewhere is told, and taken back once it is answered", async () => {
  const app = await start();
  await app.press("ask comes");
  expect(did(app)).toEqual(["badge 3", "show life/n1 生活 PA · 请你选: 新的问题 n1", "badge 4"]);
  await app.press("answered elsewhere");
  expect(did(app).slice(3)).toEqual(["close life/n1", "badge 3"]);
});

test("with the app in front only the number changes", async () => {
  const app = await start();
  await app.press("look");
  await app.press("second comes");
  expect(did(app)).toEqual(["badge 3", "badge 4"]);
});

test("pressing a notification opens its ask, on top of its agent's page", async () => {
  const app = await start();
  await app.press("日志");
  await app.press("ask comes");
  await app.press("press it");
  const texts = app.texts();
  expect(texts).toContain("新的问题 n1");
  expect(texts.indexOf("新的问题 n1")).toBeLessThan(texts.indexOf("周六晚饭订哪家？"));
  // The other agent's asks are not on this page.
  expect(texts).not.toContain("把第 52 周周报发到团队频道");
});

test("an ask answered since its notification still shows, with what was answered", async () => {
  const app = await start();
  await app.press("ask comes");
  await app.press("answered elsewhere");
  await app.press("press it");
  expect(app.texts()).toContain("新的问题 n1");
});

test("the permission is asked for only when the owner turns it on", async () => {
  const app = await start();
  expect(did(app)).not.toContain("request");
  await app.press("打开通知");
  expect(did(app)).toContain("request");
  expect(app.texts()).not.toContain("打开通知");
});
