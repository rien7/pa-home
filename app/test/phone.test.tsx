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
  await app.press("家务 PA");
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
  await app.press("移除");
  await app.wait(5500);
  await until(app, () => has(app, "连上你的电脑"), "the first screen again");
  expect(after(app, "kept")).toBe("[]");
});

test("on a phone with a notch and a home indicator, nothing is under either: the first screen, the top bar, and a conversation's field", async () => {
  const insets = { top: 59, bottom: 34 };
  const app = await open("./Phone.app.tsx", { clock: {}, platform: "ios", safeArea: insets });
  await app.waitFor("text:连上你的电脑");
  const height = app.layoutTree()[0]!.frame.height;
  expect(app.layout("text:连上你的电脑")!.y).toBeGreaterThanOrEqual(insets.top);
  await until(app, () => after(app, "line").length > 40, "the line");
  await app.type("那台电脑给的一行", after(app, "line"));
  await app.press("连上它");
  await until(app, () => has(app, "家务 PA"), "the agents there");
  expect(app.layout("text:12 月 29 日 周二")!.y).toBeGreaterThanOrEqual(insets.top + 52);
  await app.press("对话");
  await app.press("家务 PA · 和你的对话");
  await app.waitFor("text:发送");
  const send = app.layout("text:发送")!;
  expect(send.y + send.height).toBeLessThanOrEqual(height - insets.bottom);
});
