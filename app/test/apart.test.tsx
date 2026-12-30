import { expect, open, test } from "nsh/test";

import type { ApartView } from "../../protocol/src/index.ts";
import { apartWrong, usual } from "../data/fixture";
import { apartWord, grantWho, moodOf, statusOf } from "../data/words";

const desktop = { clock: {}, width: 1280, height: 1200, platform: "macos" as const };
const [work] = apartWrong.agents;

test("an agent's page tells of its conversations with others: what is wrong first, and that its runtime keeps its own tools there", async () => {
  const app = await open("./Apart.app.tsx", desktop);
  // Not on the overview of all, but for one that did not open.
  expect(app.texts()).not.toContain("和别人的对话");
  expect(app.texts()).toContain("Ann、周予 的群：对话没打开");
  await app.press("工作 PA >> nth=0");
  const all = app.texts();
  const from = all.indexOf("和别人的对话");
  expect(all.slice(from, from + 11)).toEqual([
    "和别人的对话",
    "联系人",
    "Ann、周予 的群",
    "没能打开，14:23 再试：codex exited with code 1",
    "Ann",
    "正在回复",
    "设计组助理",
    "有新消息，开着的对话太多，等空出一个",
    "周予",
    apartWord(work!.apart[3]!, apartWrong.now),
    "Codex 关不掉它自带的工具（命令行、读写文件），和别人说话时它也带着",
  ]);
  await app.press("和别人的对话：联系人");
  expect(app.texts()).toContain("它认识的人");
});

test("one that has none has no card of them, and nothing is said of a runtime that can do without its tools", async () => {
  const app = await open("./Desk.app.tsx", desktop);
  await app.press("工作 PA >> nth=0");
  expect(app.texts()).toContain("和别人的对话");
  expect(app.texts().some((t) => t.includes("关不掉"))).toBe(false);
  await app.press("生活 PA >> nth=0");
  expect(app.texts()).not.toContain("和别人的对话");
});

test("an agent that answers someone else is at it, and its line says whom", () => {
  expect(statusOf(work!, apartWrong)).toBe("正在回复：Ann · 2 个 worker 在做事");
  expect(moodOf(work!, apartWrong)).toBe("thinking");
  // The owner's comes first.
  expect(statusOf(usual.agents[0]!, usual)).toContain("正在回复：飞书 · Ann");
});

test("how each stands, in words", () => {
  expect(apartWord({ contact: "Ann", state: "open", since: usual.now - 600_000 }, usual.now)).toBe("都回完了，10 分钟前打开的");
  const word = (x: Partial<ApartView>) => apartWord({ contact: "Ann", state: "open", since: usual.now, ...x } as ApartView, usual.now);
  expect(word({ state: "opening" })).toBe("正在打开");
  expect(word({ state: "closing" })).toBe("正在关上，有新消息会再打开");
  expect(word({ state: "failed" })).toBe("没能打开，有新消息时再试");
});

test("a grant given in one of them is told as that one's", () => {
  const g = { agent: "work", principal: "work/run/c:Ann", what: "runtime:Bash", runtime: "Bash" };
  expect(grantWho({ ...g, apart: { contact: "Ann" } }, "工作 PA", usual)).toBe("工作 PA 在和「Ann」的对话里");
  expect(grantWho({ ...g, apart: { group: "design-review" } }, "工作 PA", usual)).toBe("工作 PA 在和「飞书 · 设计评审」的对话里");
  expect(grantWho(g, "工作 PA", usual)).toBe("工作 PA");
});
