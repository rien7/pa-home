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
  await app.press("日志 >> nth=0");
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

test("a limit that will not last is told once, and its notification opens 用量", async () => {
  const app = await start();
  await app.press("limits run short");
  const told = did(app).filter((d) => d.startsWith("show limit:"));
  expect(told.length).toBe(2);
  expect(told[0]).toContain("Codex 的额度用完了: 每 30 天用了 100%");
  expect(told[1]).toContain("Claude Code 的额度快用完了: 每周用了 86%，照这个速度");
  await app.press("read again");
  expect(did(app).filter((d) => d.startsWith("show limit:")).length).toBe(2);
  await app.press("press limit");
  expect(app.texts().some((t) => t.startsWith("账号的额度"))).toBe(true);
});

test("what comes in quiet hours is told after them, if it still waits", async () => {
  const app = await start();
  await app.press("quiet begins");
  await app.press("ask comes");
  await app.press("second comes");
  await app.press("limits run short");
  expect(did(app)).toEqual(["badge 3", "badge 4", "badge 5"]);
  await app.press("answered elsewhere");
  await app.press("quiet ends");
  const told = did(app).filter((d) => d.startsWith("show"));
  expect(told.map((d) => d.split(" ")[1]!.split("/")[0])).toEqual(["life", "limit:codex", "limit:claude"]);
  expect(told[0]).toContain("新的问题 n2");
  // Once.
  await app.press("read again");
  expect(did(app).filter((d) => d.startsWith("show")).length).toBe(3);
});

test("turned off, nothing is told and the number stays", async () => {
  const app = await start();
  await app.press("no notices");
  await app.press("ask comes");
  await app.press("limits run short");
  expect(did(app)).toEqual(["badge 3", "badge 4"]);
});

test("the permission is asked for only when the owner turns it on", async () => {
  const app = await start();
  expect(did(app)).not.toContain("request");
  await app.press("打开通知");
  expect(did(app)).toContain("request");
  expect(app.texts()).not.toContain("打开通知");
});
