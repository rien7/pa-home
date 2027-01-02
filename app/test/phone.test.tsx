import { expect, open, test } from "nsh/test";

const page = async (storage: Record<string, string> = {}) => open("./Phone.app.tsx", { clock: {}, platform: "ios", storage });
type App = Awaited<ReturnType<typeof page>>;
const after = (app: App, what: string) => (app.texts().find((t) => t.startsWith(`${what}: `)) ?? "").slice(what.length + 2);
const sent = (app: App) => after(app, "sent").split(" | ");
const has = (app: App, part: string) => app.texts().some((t) => t.includes(part));
const until = async (app: App, f: () => boolean, what: string) => {
  for (let i = 0; i < 60 && !f(); i++) await app.wait(100);
  if (!f()) throw new Error(`not there: ${what}\n${app.texts().join("\n")}`);
};
/** Whose things are shown. The system's own menu is not in a headless run; the app's, for where there is none, has the same in it. */
/** An agent's settings: its card on 现在, then the way there on its card. */
const settingsOf = async (app: App, name: string) => {
  await app.press(name);
  await app.press(`${name} · 设置`);
};
/** What a phone keeps once it was given a computer. */
const PEER = "c3ludGhldGljLWtleS1ub3QtYS1yZWFsLW9uZS0wMDA";
const followed = (url = "wss://relay.example.com") => JSON.stringify([{ key: "h1", name: "书房", url, token: "t-far", peer: PEER }]);

test("a phone runs no daemon: it begins by being given a computer, through a relay, and then shows that one's agents", async () => {
  const app = await page();
  await app.waitFor("text:连上你的电脑");
  // Nothing here to start, to tunnel to, or to go back to.
  for (const none of ["启动 daemon", "用 SSH 通道", "取消", "这台电脑"]) expect(has(app, none)).toBe(false);
  await until(app, () => after(app, "line").length > 40, "the line");
  await app.type("那台电脑给的一行", after(app, "line"));
  await app.type("叫它什么", "书房");
  await app.type("它叫这台手机什么", "我的 iPhone");
  await app.press("连上它");
  await until(app, () => has(app, "家务 PA"), "the agents there");
  expect(sent(app)).toEqual(["pair 我的 iPhone"]);
  expect(JSON.parse(after(app, "kept"))).toMatchObject([{ key: "h1", name: "书房", url: "wss://relay.example.com", token: "t-far" }]);
  // It is the only one: not one among several.
  expect(has(app, "这台电脑")).toBe(false);
  await settingsOf(app, "家务 PA");
  await app.press("暂停");
  await until(app, () => sent(app).length > 1, "the command");
  expect(sent(app).at(-1)).toBe("far: agent_pause work");
  // Nothing goes any other way: there is no daemon here to ask.
  expect(app.requests().length).toBe(0);
});

test("a line that is not whole is said so on a phone too, and nothing is kept", async () => {
  const app = await page();
  await app.waitFor("text:连上你的电脑");
  await app.type("那台电脑给的一行", "K7MW-Q2XF");
  await app.press("连上它");
  expect(has(app, "这不是完整的一行")).toBe(true);
  expect(after(app, "kept")).toBe("");
});

test("while the computer it follows does not answer, it says which, and its list is there to change it", async () => {
  const app = await page({ how: "away", hosts: followed() });
  await until(app, () => has(app, "书房"), "the computer's name");
  expect(has(app, "中继连上了，那台不在")).toBe(true);
  expect(has(app, "启动 daemon")).toBe(false);
  await app.press("看连着的电脑");
  await app.waitFor("text:这个应用看着的");
  // Only what it follows: nobody comes to a phone, and it is at no relay of its own.
  expect(has(app, "能连到这台的")).toBe(false);
  expect(has(app, "接上中继")).toBe(false);
  // The row opens it; what can be done with it is at the foot of its screen.
  expect(has(app, "移除")).toBe(false);
  await app.press("书房");
  await app.press("移除");
  await app.wait(5500);
  await until(app, () => has(app, "连上你的电脑"), "the first screen again");
  expect(after(app, "kept")).toBe("[]");
});

/** An iPhone with a Dynamic Island. */
const insets = { top: 59, bottom: 34 };
const iphone = { clock: {}, platform: "ios" as const, safeArea: insets };
const height = (app: App) => app.layoutTree()[0]!.frame.height;
const foot = (app: App, what: string) => {
  const f = app.layout(what)!;
  return f.y + f.height;
};
const day = async () => {
  const app = await open("./Desk.app.tsx", iphone);
  await app.waitFor("id:tabs");
  return app;
};
const TABS = ["现在", "对话", "任务", "提醒", "更多"];
const tab = (app: App, label: string) => app.nativeEvent("id:tabs", "change", TABS.indexOf(label));
const props = (app: App) => app.nativeProps("id:tabs")!.props as { items: { title: string; badge?: string }[]; selectedIndex: number };

test("on a phone with a notch and a home indicator, nothing the app draws is under the indicator: the first screen, and a conversation's field", async () => {
  const app = await open("./Phone.app.tsx", iphone);
  await app.waitFor("text:连上你的电脑");
  await until(app, () => after(app, "line").length > 40, "the line");
  await app.type("那台电脑给的一行", after(app, "line"));
  await app.press("连上它");
  await until(app, () => has(app, "家务 PA"), "the agents there");
  await tab(app, "对话");
  await app.press("家务 PA · 和你的对话");
  await app.waitFor("label:发送");
  expect(foot(app, "label:发送")).toBeLessThanOrEqual(height(app) - insets.bottom);
});

test("the sections opened many times a day are the system's tabs, with what waits in each; one keeps its screens while another shows", async () => {
  const app = await day();
  expect(props(app).items.map((x) => [x.title, x.badge])).toEqual([["现在", "3"], ["对话", "1"], ["任务", "3"], ["提醒", undefined], ["更多", undefined]]);
  expect(props(app).selectedIndex).toBe(0);
  await tab(app, "提醒");
  expect(props(app).selectedIndex).toBe(3);
  await app.waitFor("text:规则");
  await tab(app, "任务");
  await app.press("把会议纪要发给 Ann");
  await app.waitFor("text:计划");
  await tab(app, "提醒");
  await tab(app, "任务");
  expect(has(app, "worker 在做")).toBe(true);
  // The one that is open, again: its first screen.
  await tab(app, "任务");
  await until(app, () => !has(app, "worker 在做"), "the list of tasks");
});

test("更多 has every other section, in the sidebar's groups; one opens over it, and back is the system's", async () => {
  const app = await day();
  await tab(app, "更多");
  for (const x of ["它记着的", "项目", "记忆", "联系人", "授权", "插件", "运行时", "设置"]) expect(has(app, x)).toBe(true);
  // What is looked back on is each agent's record, on its page.
  for (const x of ["回头看", "日志", "用量"]) expect(has(app, x)).toBe(false);
  // A finger high, each.
  expect(app.layout("text:记忆")!.y - app.layout("text:项目")!.y).toBeGreaterThanOrEqual(52);
  await app.press("授权");
  await app.waitFor("text:calendar_write");
  // Nothing of the app's own to go back with.
  expect(app.texts().some((t) => t.startsWith("‹"))).toBe(false);
  await app.back();
  await until(app, () => !has(app, "calendar_write"), "更多 again");
  expect(has(app, "它记着的")).toBe(true);
});

test("a task's row opens it, and it is stopped there, at the foot of its screen", async () => {
  const app = await day();
  await tab(app, "任务");
  expect(app.count("text:停止")).toBe(0);
  await app.press("整理三家供应商的报价对比");
  await app.waitFor("text:停止任务");
  const stop = app.layout("text:停止任务")!;
  expect(stop.y + stop.height).toBeLessThanOrEqual(height(app) - insets.bottom);
  expect(stop.y).toBeGreaterThan(height(app) - insets.bottom - 80);
  await app.press("停止任务");
  await until(app, () => has(app, "stop_task"), "the command");
});

test("a conversation takes the whole screen: the bars are the system's, the field is at the very end", async () => {
  const app = await day();
  await tab(app, "对话");
  await app.press("工作 PA · 和你的对话");
  await app.waitFor("label:发送");
  const gap = height(app) - insets.bottom - foot(app, "label:发送");
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(40);
  await app.back();
  await app.waitFor("label:工作 PA · 和你的对话");
});

test("while the keyboard is up, a conversation's field rides on it and the messages above make room, and it goes back down with it", async () => {
  const app = await day();
  await tab(app, "对话");
  await app.press("工作 PA · 和你的对话");
  await app.waitFor("label:发送");
  const keyboard = 336;
  await app.setKeyboardHeight(keyboard);
  const gap = height(app) - keyboard - foot(app, "label:发送");
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(40);
  await app.setKeyboardHeight(0);
  expect(height(app) - insets.bottom - foot(app, "label:发送")).toBeLessThan(40);
});

test("a conversation scrolls only up and down: nothing in it reaches past its column, so the thread is never wider than the screen", async () => {
  const app = await day();
  await tab(app, "对话");
  await app.press("工作 PA · 和你的对话");
  await app.waitFor("label:发送");
  type Node = ReturnType<App["layoutTree"]>[number];
  const find = (n: Node): Node | undefined => (n.testID === "thread" ? n : n.children.map(find).find(Boolean));
  const thread = app.layoutTree().map(find).find(Boolean)!;
  const column = thread.children[0]!.children[0]!;
  expect(column.frame.x).toBeGreaterThanOrEqual(thread.frame.x);
  expect(column.frame.x + column.frame.width).toBeLessThanOrEqual(thread.frame.x + thread.frame.width);
  const out: string[] = [];
  const walk = (n: Node) => {
    for (const c of n.children) {
      if (c.frame.width && (c.frame.x < column.frame.x - 0.5 || c.frame.x + c.frame.width > column.frame.x + column.frame.width + 0.5)) out.push(`${c.type} ${JSON.stringify(c.frame)}`);
      if (c.type !== "scroll") walk(c);
    }
  };
  walk(column);
  expect(out).toEqual([]);
});

test("an agent's card on 现在 opens its page, over 现在; its record and its settings open over that, and the other tabs keep every agent's", async () => {
  const app = await day();
  await app.press("生活 PA");
  await app.waitFor("label:生活 PA · 设置");
  expect(has(app, "把 2025 年的账单归档")).toBe(true);
  expect(has(app, "整理三家供应商的报价对比")).toBe(false);
  await app.press("生活 PA · 记录");
  await app.waitFor("text:活动");
  await app.back();
  await app.press("生活 PA · 设置");
  expect(has(app, "运行时与模型")).toBe(true);
  await tab(app, "任务");
  expect(has(app, "把会议纪要发给 Ann")).toBe(true);
  expect(has(app, "把 2025 年的账单归档")).toBe(true);
});

test("a rule's row has nothing small to press: it opens the rule, and what is done there is said on the list", async () => {
  const app = await day();
  await tab(app, "提醒");
  expect(app.count("text:停下")).toBe(0);
  await app.press("role:button >> text:早上说今天的会");
  await app.press("停下");
  await app.waitFor("text:撤回");
  await app.wait(5500);
  await until(app, () => has(app, "rule_set"), "the command");
});

test("what wakes an agent is a row of its own on a phone: it opens all of it, and it is stopped at the foot of that screen", async () => {
  const app = await day();
  await tab(app, "提醒");
  await app.waitFor("text:关注");
  expect(app.count("text:移出")).toBe(0);
  await app.press("role:button >> text:工作 PA");
  await app.waitFor("text:先判断再叫醒");
  const stop = app.layout("text:停下")!;
  expect(height(app) - insets.bottom - (stop.y + stop.height)).toBeLessThan(40);
  await app.press("停下");
  await app.waitFor("text:撤回");
  await app.wait(5500);
  await until(app, () => has(app, "attention_set"), "the command");
});

test("on a phone a list has no columns, however wide it is held", async () => {
  const app = await day();
  await tab(app, "任务");
  const steps = ["text:1/4", "text:2/5", "text:3/3"];
  const columns = () => new Set(steps.map((x) => Math.round(app.layout(x)!.x))).size;
  expect(columns()).toBeGreaterThan(1);
  await app.setViewport(844, 390);
  expect(columns()).toBeGreaterThan(1);
});

test("a remembered line opens on a screen of its own, and is changed or taken away at its foot", async () => {
  const app = await day();
  await tab(app, "更多");
  await app.press("记忆");
  await app.press("13 条 · 4 份笔记 · 最近改动 今天 14:07");
  await app.press("水电单单独一个文件夹 >> nth=1");
  await app.waitFor("text:这条记忆");
  await app.press("改");
  await app.press("取消");
  expect(foot(app, "text:删掉")).toBeLessThanOrEqual(height(app) - insets.bottom);
  await app.press("删掉");
  // Back on the list, which says it and has the way to take it back.
  await until(app, () => !has(app, "这条记忆"), "the list");
  expect(has(app, "撤回")).toBe(true);
  await app.wait(5500);
  await until(app, () => has(app, "memory_edit"), "the command");
});

test("while the agent answers in your chat, the bar says so, as a messenger says someone is typing", async () => {
  const app = await open("./BusyChat.app.tsx", iphone);
  await app.waitFor("id:tabs");
  await tab(app, "对话");
  await app.press("工作 PA · 和你的对话");
  await app.waitFor("label:停下");
  expect(app.texts()).toContain("正在回复…");
});

test("a phone's field: its first line is in the middle of send, as the words are in a messenger's capsule", async () => {
  const app = await day();
  await tab(app, "对话");
  await app.press("工作 PA · 和你的对话");
  await app.waitFor("label:发送");
  const field = app.layout("label:消息")!;
  const send = app.layout("label:发送")!;
  // A line on a phone is 22pt (`leading-read`).
  expect(Math.abs(field.y + 11 - (send.y + send.height / 2))).toBeLessThan(0.5);
});
