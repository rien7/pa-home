import { expect, open, test } from "nsh/test";
import { toUsage } from "./ways";

const desktop = (width: number) => ({ clock: {}, width, height: 1600, platform: "macos" as const });
type App = Awaited<ReturnType<typeof open>>;
const at = (app: App, what: string) => app.layout(what)!;
const middle = (f: { y: number; height: number }) => f.y + f.height / 2;

/** A finished task of the usual day: its name, how far it came, and from when to when. */
const NAME = "text:把会议纪要发给 Ann";
const STEPS = "text:3/3";
const WHEN = "text:10:01–10:05";
/** How far each of three tasks came: one under the other, or not. */
const apart = (app: App) => new Set(["text:1/4", "text:2/5", STEPS].map((x) => Math.round(at(app, x).x))).size;

test("tasks are a table while the list has 720pt: what each has stands in columns", async () => {
  const app = await open("./Desk.app.tsx", desktop(1280));
  await app.press("任务 >> nth=0");
  expect(apart(app)).toBe(1);
  expect(at(app, STEPS).x).toBeGreaterThan(at(app, NAME).x + 400);
  expect(app.count("text:停止")).toBe(3);
});

test("and a list when it has less, though the window is wider than that: the time ends the first line, the rest is a sentence under it", async () => {
  // The sidebar leaves the list 594.
  const app = await open("./Desk.app.tsx", desktop(900));
  await app.press("任务 >> nth=0");
  expect(apart(app)).toBeGreaterThan(1);
  const name = at(app, NAME);
  expect(Math.abs(middle(at(app, WHEN)) - middle(name))).toBeLessThan(3);
  expect(at(app, STEPS).y).toBeGreaterThan(name.y + name.height);
  // On a desktop a row still ends with 停止, and nothing else.
  expect(app.count("text:停止")).toBe(3);
  // Wider again: columns again, on the page that is open.
  await app.setViewport(1280, 1600);
  expect(apart(app)).toBe(1);
});

test("a wide window with the detail pane open leaves 日志 616pt: a list; a wider one, a table", async () => {
  const app = await open("./Journal.app.tsx", desktop(1280));
  await app.press("日志 >> nth=0");
  expect(app.texts().some((t) => / · \d+ 步/.test(t) && t.startsWith("收到消息"))).toBe(true);
  expect(app.texts().some((t) => /^\d+ 步$/.test(t))).toBe(false);
  await app.setViewport(1440, 1600);
  expect(app.texts().some((t) => /^\d+ 步$/.test(t))).toBe(true);
});

test("a limit: name, bar, share and restart in columns; narrow, the bar runs under the words, as long as their line", async () => {
  const app = await open("./Usage.app.tsx", desktop(1280));
  await toUsage(app);
  const bar = () => at(app, "role:progressbar >> nth=0").width;
  expect(bar()).toBe(160);
  await app.setViewport(600, 1600);
  expect(bar()).toBeGreaterThan(400);
});

test("the week is seven columns by its own width, and a list by day in a narrower page", async () => {
  const app = await open("./Desk.app.tsx", desktop(1280));
  await app.press("提醒 >> nth=0");
  expect(app.texts().some((t) => t.endsWith(" 没有提醒"))).toBe(false);
  await app.setViewport(1100, 1600);
  expect(app.texts().some((t) => t.endsWith(" 没有提醒"))).toBe(true);
});
