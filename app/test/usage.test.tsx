import { expect, open, test } from "nsh/test";
import { toUsage } from "./ways";

import { quotaShort, usual } from "../data/fixture";
import { lastDays, paceOf, quotaWarnings, short } from "../data/usage";
import { quotaAlert, warningWord, windowName } from "../data/words";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = usual.now;
const start = (entry: string) => open(entry, { clock: {}, width: 1280, height: 1600, platform: "macos" });
const has = (app: { texts(): string[] }, part: string) => app.texts().some((t) => t.includes(part));

test("a limit is told to run out only when its pace does not reach the restart", () => {
  const w = { label: "x", ms: 10 * HOUR };
  // Half its time gone, 40% used: it lasts.
  expect(paceOf({ ...w, used: 0.4, resetsAt: now + 5 * HOUR }, now)).toEqual({ level: "ok" });
  // 60% in 4 of 10 hours: the rest goes in 2 h 40.
  const soon = paceOf({ ...w, used: 0.6, resetsAt: now + 6 * HOUR }, now) as { level: string; at: number };
  expect(soon.level).toBe("soon");
  expect(Math.round((soon.at - now) / 60_000)).toBe(160);
  // Near the end it is said whatever the pace, also without a time.
  expect(paceOf({ label: "x", used: 0.93 }, now)).toEqual({ level: "soon" });
  expect(paceOf({ ...w, used: 1, resetsAt: now + HOUR }, now)).toEqual({ level: "out" });
  // What was read before it started again is past.
  expect(paceOf({ ...w, used: 1, resetsAt: now - 1 }, now)).toEqual({ level: "ok" });
});

test("only the runtimes the agents in view run on are warned of, the first to end first", () => {
  expect(quotaWarnings(usual)).toEqual([]);
  expect(quotaWarnings(quotaShort).map((q) => `${q.runtime.id} ${q.pace.level}`)).toEqual(["codex out", "claude soon"]);
  expect(quotaWarnings(quotaShort, (a) => a === "work").map((q) => q.runtime.id)).toEqual(["claude"]);
  const paused = { ...quotaShort, agents: quotaShort.agents.map((a) => (a.id === "life" ? { ...a, state: "paused" as const } : a)) };
  expect(quotaWarnings(paused).map((q) => q.runtime.id)).toEqual(["claude"]);
});

test("numbers and windows in a person's words", () => {
  expect([950, 12_000, 3_400_000, 99_996_000, 150_000_000].map(short)).toEqual(["950", "1.2 万", "340 万", "1 亿", "1.5 亿"]);
  expect([5 * HOUR, DAY, 7 * DAY, 30 * DAY].map((ms) => windowName({ label: "x", used: 0, ms }))).toEqual(["每 5 小时", "每天", "每周", "每 30 天"]);
  expect(windowName({ label: "Weekly", used: 0, ms: 7 * DAY, of: "Big" })).toBe("每周（Big）");
  expect(windowName({ label: "Premium", used: 0 })).toBe("Premium");
});

test("used up says what still works", () => {
  const out = { level: "out" } as const;
  const w = { label: "x", used: 1 };
  const quota = { at: now, limited: true, windows: [w] };
  expect(warningWord(out, w, quota, now)).toBe("用完了，重新开始前它干不了活");
  expect(warningWord(out, { ...w, of: "Big" }, quota, now)).toBe("用完了，重新开始前用不了 Big");
  expect(warningWord(out, w, { ...quota, credits: { available: true, balance: "12.50" } }, now)).toBe("用完了，接着用的是额外额度");
  expect(quotaAlert(quotaWarnings(quotaShort)[0], now).title).toBe("Codex 的额度用完了");
});

test("two weeks have every day, the empty ones too", () => {
  const days = lastDays(usual.usage.find((u) => u.agent === "work"), now);
  expect(days.length).toBe(14);
  expect(days.some((d) => d.total === 0)).toBe(true);
  expect(lastDays(undefined, now).every((d) => d.total === 0)).toBe(true);
});

test("a day picked in the chart is told in numbers, and the limits are read again on a press", async () => {
  const app = await start("./Desk.app.tsx");
  await toUsage(app);
  expect(has(app, "今天 51.4 万 token · 17 轮")).toBe(true);
  await app.press("昨天，90.4 万");
  expect(has(app, "昨天 90.4 万 token")).toBe(true);
  expect(has(app, "今天 51.4 万 token")).toBe(false);
  await app.press("再读一次");
  expect(app.texts()).toContain("sent: quota_check");
});

test("a limit that will not last is said on 现在, which leads to 用量", async () => {
  const app = await start("./Usage.app.tsx");
  expect(has(app, "Codex：每 30 天的额度用了 100%")).toBe(true);
  await app.press("看用量");
  expect(has(app, "照这个速度，明天")).toBe(true);
  expect(app.texts()).toContain("这次没读到，过一会会再读");
});
