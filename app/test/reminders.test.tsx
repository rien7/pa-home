import { expect, open, test } from "nsh/test";

import { didWord } from "../data/actions";
import { usual } from "../data/fixture";
import { ruleLine, ruleWhen } from "../data/words";

const desktop = { clock: {}, width: 1280, height: 1600, platform: "macos" as const };
const sent = (app: { texts(): string[] }) => app.texts().find((t) => t.startsWith("sent:")) ?? "";

test("when a rule fires, in words, and under it how it stands", () => {
  const now = usual.now;
  expect(ruleWhen({ kind: "daily", at: "08:30", weekdays: [1, 2, 3, 4, 5] }, now)).toBe("工作日 08:30");
  expect(ruleWhen({ kind: "daily", at: "08:30" }, now)).toBe("每天 08:30");
  expect(ruleWhen({ kind: "daily", at: "21:00", weekdays: [1, 3] }, now)).toBe("每周一、周三 21:00");
  expect(ruleWhen({ kind: "hours", every: 2, from: now }, now)).toBe("每 2 小时");
  expect(ruleWhen({ kind: "times", at: [now + 60_000, now + 120_000] }, now)).toBe("2 个时间");
  expect(ruleWhen({ kind: "before", plugin: "calendar", event: "meeting", minutes: 15 }, now)).toBe("calendar 的 meeting 开始前 15 分钟");
  const [brief, meeting, landlord] = usual.rules;
  expect(ruleLine(brief!, usual)).toBe("工作日 08:30 · 下次 明天 08:30 · 做过 12 次");
  expect(ruleLine(meeting!, usual)).toBe("「供应商年审」 · calendar 的 meeting 开始前 15 分钟 · 下次 今天 15:45 · 做过 3 次");
  expect(ruleLine(landlord!, usual)).toBe("mail 有新的 mail 时，符合 1 个条件 · 做过 1 次");
  expect(didWord({ kind: "rule_set", title: "会前提醒", on: false }, usual).text).toBe("停下了规则「会前提醒」");
  expect(didWord({ kind: "rule_set", title: "会前提醒", on: true }, usual).text).toBe("让规则「会前提醒」继续了");
  expect(didWord({ kind: "rule_remove", title: "会前提醒" }, usual).text).toBe("删掉了规则「会前提醒」");
});

test("提醒 lists the rules, with their next times in the week; one is paused, another let go on, another removed, each held first", async () => {
  const app = await open("./Desk.app.tsx", desktop);
  await app.press("提醒 >> nth=0");
  expect(app.texts()).toContain("规则");
  expect(app.texts()).toContain("早上说今天的会");
  expect(app.texts()).toContain("会开始前提醒我，附上上次的纪要");
  expect(app.texts()).toContain("停着");
  expect(app.texts()).toContain("提醒你");
  // Its next time is a chip of the week too.
  expect(app.texts().filter((t) => t === "会前提醒").length).toBe(2);

  await app.press("停下规则「会前提醒」");
  expect(app.texts()).toContain("撤回");
  await app.press("撤回");
  expect(app.texts()).toContain("撤回了「停下规则「会前提醒」」，还没改");
  await app.press("继续规则「房东来信」");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: rule_set life rule-landlord true");
  expect(app.texts()).toContain("规则「房东来信」继续了");
  await app.press("删掉规则「早上说今天的会」");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: rule_set life rule-landlord true | rule_remove work rule-brief");
  expect(app.texts()).toContain("删掉了规则「早上说今天的会」：在日志里可以撤销");
});

test("an agent's own 提醒 has only its rules, and says how to have one when there are none", async () => {
  const app = await open("./Desk.app.tsx", desktop);
  await app.press("生活 PA");
  await app.press("提醒 >> nth=0");
  expect(app.texts()).toContain("房东来信");
  expect(app.texts()).not.toContain("早上说今天的会");
  const fresh = await open("./NoRules.app.tsx", desktop);
  await fresh.press("提醒 >> nth=0");
  expect(fresh.texts().some((t) => t.startsWith("还没有规则。"))).toBe(true);
});
