import { expect, open, test } from "nsh/test";

const page = async (storage: Record<string, string> = {}) => {
  const app = await open("./Relay.app.tsx", { clock: {}, width: 1280, height: 2400, platform: "macos", storage });
  await app.waitFor("text:设置");
  await app.press("设置");
  await app.press("电脑");
  return app;
};
type App = Awaited<ReturnType<typeof page>>;
const after = (app: App, what: string) => (app.texts().find((t) => t.startsWith(`${what}: `)) ?? "").slice(what.length + 2);
const sent = (app: App) => after(app, "sent").split(" | ");
const has = (app: App, part: string) => app.texts().some((t) => t.includes(part));
const until = async (app: App, f: () => boolean, what: string) => {
  for (let i = 0; i < 60 && !f(); i++) await app.wait(100);
  if (!f()) throw new Error(`not there: ${what}\n${app.texts().join("\n")}`);
};
const form = async (app: App, line = after(app, "line")) => {
  await app.press("加一台电脑");
  await app.press("经中继");
  await app.type("那台电脑给的一行", line);
};
const add = async (app: App) => {
  await until(app, () => after(app, "line").length > 40, "the line");
  await form(app);
  await app.type("叫它什么", "书房");
  await app.type("它叫这台什么", "笔记本");
  await app.press("连上它");
  await until(app, () => has(app, "连着 2 台电脑"), "both computers");
};

test("a computer is added with its line, followed and told what to do, all through the relay", async () => {
  const app = await page();
  await add(app);
  expect(has(app, "连着 · 1 个 agent · 经中继 relay.example.com")).toBe(true);
  expect(sent(app)).toEqual(["pair 笔记本"]);
  const [h] = JSON.parse(after(app, "kept")) as { url: string; token: string; peer: string }[];
  expect(h).toMatchObject({ key: "h1", name: "书房", url: "wss://relay.example.com", token: "t-far" });
  expect(after(app, "line")).toBe(`wss://relay.example.com/#${h!.peer}.K7MW-Q2XF`);
  await app.press("家务 PA");
  await app.press("家务 PA · 设置");
  await app.press("暂停");
  await until(app, () => sent(app).length > 1, "the command");
  expect(sent(app).at(-1)).toBe("far: agent_pause work");
  // Nothing of it goes any other way.
  expect(app.requests().length).toBe(0);
});

test("a connection that is cut is made again, and which side is missing is said", async () => {
  const app = await page();
  await add(app);
  const before = Number(after(app, "dials"));
  await app.press("it leaves");
  await app.press("cut it");
  await until(app, () => has(app, "中继连上了，那台不在"), "that it is away");
  // Less and less often: the relay counts who knocks.
  // A second at a time: a minute of frames takes long on a busy machine.
  for (let i = 0; i < 60; i++) await app.clock!.fastForward(1000);
  expect(Number(after(app, "dials")) - before).toBeLessThan(12);
  await app.press("all is well");
  for (let i = 0; i < 20 && !has(app, "连着 2 台电脑"); i++) await app.clock!.fastForward(1000);
  expect(has(app, "连着 2 台电脑")).toBe(true);
});

for (const [how, said] of [["away", "中继连上了，那台不在"], ["relay", "连不上这一行里写的中继"], ["shut", "这个码过期了"]] as const)
  test(`not added, and why: ${how}`, async () => {
    const app = await page({ how });
    await until(app, () => after(app, "line").length > 40, "the line");
    await form(app);
    await app.press("连上它");
    await until(app, () => has(app, said), said);
    expect(after(app, "kept")).toBe("");
  });

test("a line that is not whole, one with a wrong code, and one that is followed already", async () => {
  const app = await page();
  await until(app, () => after(app, "line").length > 40, "the line");
  await form(app, "K7MW-Q2XF");
  await app.press("连上它");
  expect(has(app, "这不是完整的一行")).toBe(true);
  expect(after(app, "dials")).toBe("0");
  await app.clear("那台电脑给的一行");
  await app.type("那台电脑给的一行", after(app, "line").replace("K7MW-Q2XF", "AAAA-AAAA"));
  await app.press("连上它");
  await until(app, () => has(app, "码不对"), "that the code is wrong");
  await app.press("取消");
  await add(app);
  await app.press("再加一台");
  await app.press("经中继");
  await app.type("那台电脑给的一行", after(app, "line"));
  await app.press("连上它");
  expect(has(app, "这台已经连着了")).toBe(true);
});

test("this computer is put at a relay, gives a line to come through it, and is taken off after a while", async () => {
  const app = await page();
  await app.press("给一个码");
  expect(has(app, "贴这一整行")).toBe(false);
  await app.press("接上中继");
  await app.type("中继的地址", "relay");
  await app.type("钥匙或令牌", "wrong-key");
  await app.press("接上");
  expect(has(app, "要一个 wss:// 开头的地址")).toBe(true);
  await app.clear("中继的地址");
  await app.type("中继的地址", "wss://relay.example.com");
  await app.press("接上");
  expect(has(app, "它不认这把钥匙")).toBe(true);
  await app.press("换中继");
  await app.type("钥匙或令牌", "right-key");
  await app.press("接上");
  expect(has(app, "凭中继的钥匙 · 连着。让进来的设备在哪儿都连得到这台")).toBe(true);
  // It went to the daemon, and is nowhere else.
  expect(app.texts().filter((t) => t.includes("right-key")).map((t) => t.slice(0, 5))).toEqual(["sent:"]);
  expect(app.texts()).toContain("wss://relay.example.com/#c3ludGhldGljLWtleS1ub3QtYS1yZWFsLW9uZS0wMDA.AB2C-DE3F");
  await app.press("复制这一行");
  await app.waitFor("text:复制了");
  await app.press("不用了 >> nth=1");
  await app.press("撤回");
  await app.wait(5500);
  expect(has(app, "让进来的设备在哪儿都连得到这台")).toBe(true);
  await app.press("不用了 >> nth=1");
  await app.wait(5500);
  expect(sent(app).at(-1)).toBe("here: relay_off");
  expect(app.texts()).toContain("接上中继");
});

test("with a hub's token it says so, and tells one the hub does not take from a place that is another's", async () => {
  const app = await page();
  const give = async (token: string) => {
    await app.press(has(app, "换中继") ? "换中继" : "接上中继");
    await app.clear("中继的地址");
    await app.type("中继的地址", "wss://relay.example.com");
    await app.type("钥匙或令牌", token);
    await app.press("接上");
  };
  await give("pac_wrong");
  expect(has(app, "凭 pa-hub 的令牌 · pa-hub 不认这个令牌")).toBe(true);
  await give("pac_taken");
  expect(has(app, "凭 pa-hub 的令牌 · 这台在 pa-hub 那边归了另一个令牌")).toBe(true);
  // Nobody is sent to a command line of the hub's here.
  expect(app.texts().some((t) => t.includes("channel:release"))).toBe(false);
  await give("pac_older");
  expect(has(app, "凭 pa-hub 的令牌 · pa-hub 太旧，还没有这台要用的东西。升级 pa-hub")).toBe(true);
  await give("pac_newer");
  expect(has(app, "凭 pa-hub 的令牌 · pa-hub 太新，这台要用的东西它已经去掉了。升级这台电脑上的应用")).toBe(true);
  await give("pac_right");
  expect(has(app, "凭 pa-hub 的令牌 · 连着。让进来的设备在哪儿都连得到这台")).toBe(true);
  expect(sent(app)).toEqual(["pac_wrong", "pac_taken", "pac_older", "pac_newer", "pac_right"].map((t) => `here: relay_set wss://relay.example.com ${t}`));
});

test("a hub with an address of its own is asked for only with a token, and is sent only then", async () => {
  const app = await page();
  await app.press("接上中继");
  await app.type("中继的地址", "wss://relay.example.com");
  await app.type("钥匙或令牌", "right-key");
  expect(app.texts()).not.toContain("pa-hub 的地址");
  await app.clear("钥匙或令牌");
  await app.type("钥匙或令牌", "pac_right");
  expect(app.texts()).toContain("pa-hub 的地址");
  await app.type("pa-hub 的地址", "http://hub.example.com");
  await app.press("接上");
  expect(has(app, "要一个 https:// 开头的地址")).toBe(true);
  await app.clear("pa-hub 的地址");
  await app.type("pa-hub 的地址", "https://hub.example.com");
  await app.press("接上");
  expect(sent(app).at(-1)).toBe("here: relay_set wss://relay.example.com pac_right https://hub.example.com");
  // It is there the next time; with a relay's key it does not go along.
  await app.press("换中继");
  await app.type("钥匙或令牌", "pac_right");
  await app.press("接上");
  expect(sent(app).at(-1)).toBe("here: relay_set wss://relay.example.com pac_right https://hub.example.com");
  await app.press("换中继");
  await app.type("钥匙或令牌", "right-key");
  await app.press("接上");
  expect(sent(app).at(-1)).toBe("here: relay_set wss://relay.example.com right-key");
});
