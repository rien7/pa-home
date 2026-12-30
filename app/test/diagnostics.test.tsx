import { expect, open, test } from "nsh/test";

import { contactsWrong, lifeDown, usual } from "../data/fixture";
import { troublesOf } from "../data/words";

test("what is wrong with an agent: its state, its plugins and messengers, then its failed turns", () => {
  expect(troublesOf(usual, "work")).toEqual([]);
  expect(troublesOf(contactsWrong, "life").find((t) => t.id === "bridge/telegram")).toMatchObject({ status: "held", said: "Telegram answered getUpdates with HTTP 502 and no JSON" });
  // A message it did not send: what the platform said of it.
  const lark = troublesOf(contactsWrong, "life").find((t) => t.id === "bridge/lark");
  expect(lark).toMatchObject({ status: "failed", text: "飞书：16:48 有一条没发出去：飞书不收这条" });
  expect(lark?.said?.includes("im:message:send_as_bot")).toBe(true);
  expect(troublesOf(lifeDown, "life").map((t) => t.text)).toEqual(["Claude Code 没装", "微信：13:05 有一条没发出去：要你先在微信里写一句，它才能回", "有人找它的一轮没做成"]);
});

const page = async () => {
  const app = await open("./Diagnostics.app.tsx", { clock: {}, width: 1280, height: 2400, platform: "macos" });
  await app.press("设置");
  await app.press("诊断");
  await app.waitFor("text:新的在上");
  return app;
};

test("the log has the newest line first; one agent's page has its own lines and the daemon's", async () => {
  const app = await page();
  const at = (t: string) => app.texts().findIndex((x) => x.includes(t));
  expect(at("mcp notes: did not start")).toBeLessThan(at("limits: the account's page"));
  expect(at("telegram: cannot be reached")).toBeGreaterThan(0);
  await app.press("工作 PA");
  await app.waitFor("text:limits: the account's page did not answer");
  expect(at("telegram: cannot be reached")).toBe(-1);
});

test("the report is seen before it goes anywhere, copied and saved", async () => {
  const app = await page();
  expect(app.texts().some((t) => t.includes('"agent": "agent-1"'))).toBe(false);
  await app.press("看看里面");
  expect(app.texts().some((t) => t.includes('"agent": "agent-1"'))).toBe(true);
  await app.press("拷贝");
  await app.waitFor("text:拷贝好了");
  await app.press("存成文件");
  await app.waitFor("text:存在 /home/owner/.pa-home/exports/diagnostics-1.json");
  expect(app.texts()).toContain("sent: diagnostics_save");
  await app.press("回设置");
  expect(app.texts()).toContain("数据和隐私");
});
