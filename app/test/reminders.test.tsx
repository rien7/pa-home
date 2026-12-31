import { expect, open, test } from "nsh/test";
import { viaSettings } from "./ways";

import { didWord } from "../data/actions";
import { usual } from "../data/fixture";
import { judgedFrom, judgedWord, nextLook, ruleLine, ruleWhen, sourceLine, sourcesFor } from "../data/words";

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
  await viaSettings(app, "生活 PA", "规则");
  expect(app.texts()).toContain("房东来信");
  expect(app.texts()).not.toContain("早上说今天的会");
  const fresh = await open("./NoRules.app.tsx", desktop);
  await fresh.press("提醒 >> nth=0");
  expect(fresh.texts().some((t) => t.startsWith("还没有规则。"))).toBe(true);
});

test("what the judge made of what came in, and what changed of what an agent pays attention to, in words", () => {
  const [work] = usual.attention;
  expect(work!.recent.map((j) => judgedWord(j, work!))).toEqual(["没叫醒它，算它看过了", "叫醒了它：供应商报价 · 今天内", "没叫醒它，算它看过了", "没叫醒它，算它看过了"]);
  // Its own looks: of what was due, what it said it would look at again, and its round over the day.
  expect(work!.recent.map((j) => judgedFrom(usual, j, "work"))[0]).toBe("定时看一眼今天");
  expect(judgedFrom(usual, { at: 0, look: "due", source: { kind: "plugin", plugin: "mail", event: "bill" }, outcome: "woke" }, "work")).toBe("到点看插件「mail 的 bill」");
  expect(judgedFrom(usual, { at: 0, look: "watch", outcome: "woke" }, "work")).toBe("它说过要回头看的事");
  expect(work!.next.map((x) => nextLook(x, usual.now))).toEqual([
    { when: "15:30", what: "回头看：供应商下午说会回报价，没回就提醒 Ann" },
    { when: "16:00", what: "看一眼今天的情况" },
  ]);
  expect(nextLook({ at: usual.now + 86_400_000, look: "due", about: "电费", plugin: "mail" }, usual.now).what).toBe("mail：电费");
  expect(judgedWord({ at: 0, source: { kind: "plugin", plugin: "mail" }, outcome: "later", urgency: "today" }, work!)).toBe("不急，等安静时段过了");
  // What could be judged too: its plugin that tells of something is not on, its other contact is.
  expect(sourcesFor(usual, "work")).toEqual([{ kind: "contact", contact: "Ann" }]);
  // A plugin that tells of several kinds: all of it, or one kind; on the list for all of it, none of them is offered.
  const told = { ...usual, packages: usual.packages.map((p) => ({ ...p, events: [{ kind: "mail" }, { kind: "bill" }] })) };
  expect(sourcesFor(told, "work").map((x) => sourceLine(told, x, "work"))).toEqual(["插件「field-notes」", "插件「field-notes 的 mail」", "插件「field-notes 的 bill」", "联系人「Ann」"]);
  const all = { ...told, attention: told.attention.map((v) => (v.agent === "work" ? { ...v, sources: [...v.sources, { kind: "plugin" as const, plugin: "field-notes", by: "agent" as const }] } : v)) };
  expect(sourcesFor(all, "work")).toEqual([{ kind: "contact", contact: "Ann" }]);
  expect(didWord({ kind: "attention_set", self: true, level: "quiet", added: [{ kind: "concern", label: "快递" }, { kind: "group", stream: "group:telegram:-1001002:7" }] }, usual).text).toBe("它自己动手，把关注调成了「安静」，关注上了「快递」、群「供应商对接」");
  expect(didWord({ kind: "attention_set", on: false, removed: [{ kind: "contact", contact: "Ann" }] }, usual).text).toBe("停下了关注，不再关注联系人「Ann」");
  expect(didWord({ kind: "judge_set", provider: "openrouter" }, usual).text).toBe("让 OpenRouter 来判断要不要叫醒 agent");
  expect(didWord({ kind: "judge_set" }, usual).text).toBe("不再先判断要不要叫醒 agent");
});

test("提醒 says what wakes each agent; a concern is added and one taken off, a source put on and one taken off, the level and on or off changed, each held first", async () => {
  const app = await open("./Desk.app.tsx", desktop);
  await app.press("提醒 >> nth=0");
  expect(app.texts()).toContain("关注");
  expect(app.texts()).toContain("供应商报价");
  expect(app.texts()).toContain("报价、改价、截止时间");
  expect(app.texts()).toContain("它加的");
  expect(app.texts()).toContain("群「供应商对接」");
  expect(app.texts()).toContain("群「供应商对接」：叫醒了它：供应商报价 · 今天内");
  expect(app.texts()).toContain("定时看一眼今天：没叫醒它，算它看过了");
  expect(app.texts()).toContain("接下来会看");
  expect(app.texts()).toContain("回头看：供应商下午说会回报价，没回就提醒 Ann");
  expect(app.texts()).toContain("停着：什么都不先判断，来了就照常叫醒它");

  await app.type("工作 PA再关注一件事", "快递");
  await app.press("加上");
  await app.wait(5200);
  expect(sent(app)).toBe('sent: attention_set work {"concerns":[{"id":"c-bids","label":"供应商报价","about":"报价、改价、截止时间"},{"id":"c-ann","label":"Ann 等着的事"},{"label":"快递"}]}');
  await app.press("不再关注「Ann 等着的事」");
  await app.wait(5200);
  expect(sent(app)).toContain('attention_set work {"concerns":[{"id":"c-bids","label":"供应商报价","about":"报价、改价、截止时间"}]}');
  await app.press("联系人「设计组助理」不再先判断");
  await app.wait(5200);
  expect(sent(app)).toContain('attention_set work {"sources":[{"kind":"group","stream":"group:telegram:-1001002:7"}]}');
  await app.press("联系人「Ann」先判断再叫醒");
  await app.wait(5200);
  expect(sent(app)).toContain('attention_set work {"sources":[{"kind":"group","stream":"group:telegram:-1001002:7"},{"kind":"contact","contact":"设计组助理"},{"kind":"contact","contact":"Ann"}]}');
  await app.press("积极 >> nth=0");
  await app.wait(5200);
  expect(sent(app)).toContain('attention_set work {"level":"eager"}');
  await app.press("打开生活 PA的关注");
  await app.wait(5200);
  expect(sent(app)).toContain('attention_set life {"on":true}');
  expect(app.texts()).toContain("打开生活 PA的关注了：在日志里可以撤销");
});
