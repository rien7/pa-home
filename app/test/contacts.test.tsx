import { expect, open, test } from "nsh/test";

import { qrCode } from "../data/qr";

const desktop = { clock: {}, width: 1280, height: 2400, platform: "macos" as const };
const sent = (app: { texts(): string[] }) => app.texts().find((t) => t.startsWith("sent:")) ?? "";
const page = async (entry = "./Contacts.app.tsx") => {
  const app = await open(entry, desktop);
  await app.press("联系人");
  return app;
};

test("a messenger says whose it is, whether it works and what did not go out", async () => {
  const app = await page("./Desk.app.tsx");
  expect(app.texts()).toContain("@work_pa_example_bot · 连着，和这里是同一段对话");
  expect(app.texts()).toContain("没接上。用微信扫个码就行");
  expect(app.texts()).toContain("13:05 有一条没发出去：要你先在微信里写一句，它才能回");
  await app.press("接上 >> nth=0");
  expect(sent(app)).toBe("sent: wechat_login work");
});

test("Telegram takes a token, and a refused one can be put right", async () => {
  const app = await page("./Desk.app.tsx");
  await app.press("接上 >> nth=2");
  await app.type("机器人的口令", "taken-0");
  await app.press("接上 >> nth=2");
  expect(app.texts()).toContain("另一个 agent 在用这个机器人，给它单独建一个");
  await app.clear("机器人的口令");
  await app.type("机器人的口令", "synthetic-1");
  await app.press("接上 >> nth=2");
  expect(sent(app)).toBe("sent: telegram_connect life taken-0 | telegram_connect life synthetic-1");
  expect(app.texts()).not.toContain("先不接");
});

test("Lark takes an app's id and secret on the platform it is on, and a refused one can be put right", async () => {
  const app = await page("./Desk.app.tsx");
  expect(app.texts()).toContain("没接上。要先建一个飞书应用");
  await app.press("接上 >> nth=1");
  await app.press("接上 >> nth=1");
  expect(app.texts()).toContain("先粘上 App ID");
  await app.type("App ID", "cli_taken");
  await app.type("App Secret", "synthetic-secret");
  await app.press("Lark");
  expect(app.texts().some((t) => t.includes("在Lark开放平台创建企业自建应用"))).toBe(true);
  await app.press("接上 >> nth=1");
  expect(app.texts()).toContain("另一个 agent 在用这个应用，给它单独建一个");
  await app.clear("App ID");
  await app.type("App ID", "cli_synthetic");
  await app.press("接上 >> nth=1");
  expect(sent(app)).toBe("sent: lark_connect work cli_taken synthetic-secret lark | lark_connect work cli_synthetic synthetic-secret lark");
  expect(app.texts()).not.toContain("先不接");
});

test("the owner is made known to the Lark bot by a code they send it, once the app has what it uses: one link asks for all of it", async () => {
  const app = await page();
  expect(app.texts()).toContain("还差两步：开通权限，再让它知道哪个是你");
  await app.press("一键开通");
  expect(app.openedUrls()).toEqual(["https://open.feishu.cn/page/launcher?clientID=cli_0000000000000001&addons=synthetic"]);
  expect(app.texts()).toContain("pa-synthetic0005");
  await app.press("拷贝");
  await app.waitFor("text:拷贝好了");
  await app.press("在飞书里打开");
  expect(app.openedUrls().at(-1)).toBe("https://applink.feishu.cn/client/bot/open?appId=cli_0000000000000001");
});

test("what Feishu said of a message it did not take is there to read, beside the link that turns on what the app lacks", async () => {
  const app = await page();
  expect(app.texts()).toContain("16:48 有一条没发出去：飞书不收这条");
  expect(app.texts().some((t) => t.includes("99991672") && t.includes("im:message:send_as_bot"))).toBe(true);
  await app.press("开通权限 >> nth=1");
  expect(app.openedUrls()).toEqual(["https://open.feishu.cn/page/launcher?clientID=cli_0000000000000002&addons=synthetic"]);
});

test("the owner is made known by a link that opens the bot", async () => {
  const app = await page();
  expect(app.texts()).toContain("还差一步：让它知道哪个是你");
  await app.press("在 Telegram 里打开");
  expect(app.openedUrls()).toEqual(["https://t.me/work_pa_example_bot?start=synthetic-code-0001"]);
});

test("a link that does not open leaves the code to scan", async () => {
  const app = await page();
  await app.failOpenUrls("https://t.me/work_pa_example_bot?start=synthetic-code-0001");
  await app.press("在 Telegram 里打开");
  await app.waitFor("text:打不开，用手机扫上面的码");
});

test("WeChat's number goes to the daemon, and the sign-in can be stopped", async () => {
  const app = await page();
  expect(app.texts()).toContain("数字不对，再看一眼手机上的");
  await app.type("手机上显示的数字", "42");
  await app.press("继续");
  await app.press("先不接 >> nth=0");
  expect(sent(app)).toBe("sent: wechat_code life 42 | wechat_cancel work");
});

test("unreachable is tried again; disconnecting is held and can be taken back", async () => {
  const app = await page();
  expect(app.texts()).toContain("@life_pa_example_bot · 从 14:02 起连不上，试了 19 次，一直在重试");
  expect(app.texts()).toContain("Telegram answered getUpdates with HTTP 502 and no JSON");
  await app.press("马上重试");
  await app.press("断开 >> nth=2");
  await app.wait(2000);
  await app.press("撤回");
  await app.wait(6000);
  expect(sent(app)).toBe("sent: bridge_retry life telegram");
  await app.press("断开 >> nth=2");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: bridge_retry life telegram | bridge_disconnect life telegram");
});

test("someone who wrote in becomes a contact where they are shown", async () => {
  const app = await page();
  await app.press("加为联系人");
  await app.type("是谁、为什么事", "供应商 B 的报价");
  await app.press("加上");
  expect(sent(app)).toBe('sent: contact_save work {"name":"周予","description":"供应商 B 的报价","kind":"person","identities":[{"bridge":"telegram","id":"telegram:100200302"}]}');
  expect(app.texts()).not.toContain("有人写过来");
  expect(app.texts()).toContain("供应商 B 的报价");
});

test("a contact needs a name of its own and a Telegram ID in digits", async () => {
  const app = await page();
  await app.press("添加 >> nth=0");
  await app.press("加上");
  expect(app.texts()).toContain("要有个名字");
  await app.type("名字", "Ann");
  await app.press("加上");
  expect(app.texts()).toContain("已经有人叫这个名字了");
  await app.type("名字", " Lee");
  await app.type("Telegram ID", "@ann");
  await app.press("加上");
  expect(app.texts()).toContain("是一串数字，不是 @用户名");
  expect(sent(app)).toBe("sent: none");
});

test("another agent's bot is added by its @username; one Telegram does not know is said so in the field", async () => {
  const app = await page();
  await app.press("添加 >> nth=0");
  await app.type("名字", "设计组");
  await app.press("别人的 agent");
  expect(app.texts()).toContain("对方 bot 的 @用户名，或一串数字。两边的 bot 都要在 @BotFather 打开 Bot-to-Bot Communication Mode");
  await app.type("Telegram ID", "a b");
  await app.press("加上");
  expect(app.texts()).toContain("是一串数字，或者对方 bot 的 @用户名");
  await app.clear("Telegram ID");
  await app.type("Telegram ID", "@nobody_bot");
  await app.press("加上");
  expect(app.texts()).toContain("Telegram 上没有这个用户名");
  await app.clear("Telegram ID");
  await app.type("Telegram ID", "design_bot");
  await app.press("加上");
  expect(sent(app)).toBe(
    'sent: contact_save work {"name":"设计组","description":"","kind":"agent","identities":[{"bridge":"telegram","id":"telegram:@nobody_bot"}]} | contact_save work {"name":"设计组","description":"","kind":"agent","identities":[{"bridge":"telegram","id":"telegram:@design_bot"}]}',
  );
});

test("a contact is changed, and removed after a hold; a second removal does not lose the first", async () => {
  const app = await page();
  await app.press("修改 >> nth=0");
  await app.clear("是谁、为什么事");
  await app.type("是谁、为什么事", "周会");
  await app.press("存下");
  expect(sent(app)).toBe('sent: contact_save work {"name":"Ann","description":"周会","kind":"person","identities":[{"bridge":"telegram","id":"telegram:100200300"}]}');
  await app.press("移除 >> nth=0");
  await app.press("移除 >> nth=1");
  expect(app.texts()).toContain("5 秒后移除「Ann」和记下的关于对方的事");
  await app.wait(5200);
  expect(sent(app)).toContain("| contact_remove work 设计组助理 | contact_remove work Ann");
});

test("what the agent keeps of a contact is read where they are; the owner's lines are fixed, and each is changed or removed after a hold", async () => {
  const app = await page("./Desk.app.tsx");
  expect(app.texts()).not.toContain("报价表要 PDF，不要在线表格");
  await app.press("Ann 的记忆");
  expect(app.texts()).toContain("报价表要 PDF，不要在线表格");
  // Nothing of the agent's other notes, and which line is whose.
  expect(app.texts()).not.toContain("A：报价最低，交期三周");
  expect(app.texts().filter((t) => /^(你写的|工作 PA 记下的) · /.test(t))).toEqual(["你写的 · 今天 10:12", "工作 PA 记下的 · 今天 14:07"]);
  expect(app.texts().filter((t) => t === "固定")).toHaveLength(1);
  await app.press("修改「报价表要 PDF，不要在线表格」");
  await app.type("改这一条", "，也不要截图");
  await app.press("保存");
  await app.press("撤回");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: none");
  await app.press("修改「报价表要 PDF，不要在线表格」");
  await app.type("改这一条", "，也不要截图");
  await app.press("保存");
  await app.wait(5200);
  await app.press("删掉「只在工作日回消息，周五下午不找对方」");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: memory_edit home:work notes/c-Ann.md:2=- 报价表要 PDF，不要在线表格，也不要截图 | memory_edit home:work notes/c-Ann.md:1=-");
  await app.press("Ann 收起记忆");
  expect(app.texts()).not.toContain("报价表要 PDF，不要在线表格");
});

test("the owner adds what the agent should know of a contact; the first line begins the note with their name, and what was refused is in the field again", async () => {
  const app = await page();
  await app.press("设计组助理的记忆");
  expect(app.texts()).toContain("还没有记下什么。工作 PA 跟对方来往时知道的事会写在这里");
  await app.type("写一条关于设计组助理", "太晚了");
  await app.press("写下");
  await app.wait(5200);
  expect(app.texts().some((t) => t.startsWith("没改成："))).toBe(true);
  await app.type("写一条关于设计组助理", "，先别约");
  await app.press("写下");
  await app.wait(5200);
  await app.press("Ann 的记忆");
  await app.type("写一条关于 Ann", "- 叫 Ann 就行");
  await app.press("写下 >> nth=0");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: memory_edit home:work notes/c-设计组助理.md:0=# 设计组助理,notes/c-设计组助理.md:0=- 太晚了 | memory_edit home:work notes/c-设计组助理.md:0=# 设计组助理,notes/c-设计组助理.md:0=- 太晚了，先别约 | memory_edit home:work notes/c-Ann.md:0=- 叫 Ann 就行");
});

test("two agents that talked too long go on when the owner says so", async () => {
  const app = await page();
  expect(app.texts()).toContain("它们自己聊了 40 轮，先停下了");
  await app.press("让它们继续");
  expect(sent(app)).toBe("sent: peer_continue work 设计组助理");
});

test("a message says which messenger it came through and what came with it", async () => {
  const app = await open("./Desk.app.tsx", desktop);
  await app.press("对话");
  expect(app.texts()).toContain("从 Telegram");
  expect(app.texts()).toContain("报价单-B.pdf");
  expect(app.texts()).toContain("PDF");
});

// The three finders and the two timing lines, and the size for the length.
test("a QR code has its fixed parts, and none for a text too long", () => {
  const q = qrCode("https://example.com/")!;
  expect(q.length).toBe(25);
  const finder = ["1111111", "1000001", "1011101", "1011101", "1011101", "1000001", "1111111"];
  const n = q.length;
  for (const [x, y] of [[0, 0], [n - 7, 0], [0, n - 7]] as const) expect(finder.map((_, r) => q[y + r]!.slice(x, x + 7).map(Number).join(""))).toEqual(finder);
  for (let i = 8; i < n - 8; i++) expect(q[6]![i]).toBe(i % 2 === 0);
  expect(qrCode("x".repeat(700))).toBeNull();
});

test("the groups it reads say who is there; how it answers in each is chosen there, and it stops reading one after a hold", async () => {
  const app = await page();
  expect(app.texts()).toContain("它在的群");
  expect(app.texts()).toContain("Telegram · Ann、郑工 · 今天 13:20");
  expect(app.texts()).toContain("Telegram · 话题 · 李经理 · 今天 11:40");
  await app.press("自己看着回 >> nth=0");
  expect(sent(app)).toBe("sent: group_mode work group:telegram:-1001001 self");
  await app.press("不再读 >> nth=1");
  await app.press("撤回");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: group_mode work group:telegram:-1001001 self");
  await app.press("不再读 >> nth=1");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: group_mode work group:telegram:-1001001 self | group_mode work group:telegram:-1001002:7 off");
});
