import { expect, open, test } from "nsh/test";

const entry = "./Desk.app.tsx";
const desktop = { clock: {}, width: 1280, height: 900, platform: "macos" as const };
const sent = (app: { texts(): string[] }) => app.texts().find((t) => t.startsWith("sent:")) ?? "";

test("what is written in one agent's chat stays there: another's opens with its own field, and nothing picked for the first goes with it", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  app.onPick(() => [{ name: "报价单-C.pdf", type: "application/pdf", data: new Uint8Array([1, 2, 3]) }]);
  await app.press("加文件");
  await app.type("消息", "周报先别发");
  expect(app.texts()).toContain("报价单-C.pdf");
  await app.press("生活 PA · 和你的对话");
  expect(app.value("消息")).toBe("");
  expect(app.count("label:移除报价单-C.pdf")).toBe(0);
  await app.press("工作 PA · 和你的对话");
  expect(app.value("消息")).toBe("周报先别发");
});

test("what the system wrote is a line of its own, with what the call came to behind 结果", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  expect(app.texts()).toContain("你允许的 用 Add a row 已经执行了");
  // Not anyone's: no mark for "approvals" beside it.
  expect(app.texts()).not.toContain("a");
  expect(app.texts().some((t) => t.includes("r_0001"))).toBe(false);
  await app.press("结果");
  expect(app.texts().some((t) => t.includes("r_0001"))).toBe(true);
});

test("a run says its time only when the next is a while later; under the pointer a message says its own, with 复制", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  // 10:05 is followed at 10:20: nearer than fifteen minutes.
  expect(app.texts()).not.toContain("10:05");
  // 10:30 is followed at 13:50.
  expect(app.texts()).toContain("10:30");
  await app.hover("text:纪要发给 Ann 了，列了 4 条待办");
  expect(app.texts()).toContain("10:05");
  expect(app.count("label:复制这条")).toBe(1);
});

test("an ask in a conversation does not name the conversation it is in", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  expect(app.texts()).toContain("请你批准");
  expect(app.texts().filter((t) => t === "和你的对话")).toHaveLength(0);
});

test("a long conversation shows its newest, and the ones before come as it is scrolled up", async () => {
  const app = await open("./LongChat.app.tsx", desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  expect(app.texts()).toContain("第 200 条");
  expect(app.texts()).not.toContain("第 100 条");
  for (let i = 0; i < 6 && !app.texts().includes("第 100 条"); i++) {
    await app.scroll("thread", -100000);
    await app.wait(100);
  }
  expect(app.texts()).toContain("第 100 条");
  for (let i = 0; i < 6 && !app.texts().includes("第 1 条"); i++) {
    await app.scroll("thread", -100000);
    await app.wait(100);
  }
  expect(app.texts()).toContain("第 1 条");
  expect(app.texts()).toContain("第 200 条");
});

test("led to a message further back than the newest, the thread fetches back to it", async () => {
  const app = await open("./LongChatAt.app.tsx", desktop);
  await app.waitFor("text:第 20 条");
  expect(app.texts()).toContain("第 200 条");
});

test("the list says which conversation waits on the owner, and what for", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  expect(app.texts()).toContain("请你批准：把第 52 周周报发到团队频道");
  expect(app.texts()).toContain("请你选：周六晚饭订哪家？");
});

test("the list is searched: conversations by who and what was said last, then the messages with the words, each leading to itself", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.type("搜对话和消息", "热水器");
  expect(app.texts()).toContain("房东的助手");
  expect(app.texts()).not.toContain("设计评审");
  await app.clear("搜对话和消息");
  await app.type("搜对话和消息", "三家的报价");
  await app.wait(400);
  expect(app.texts()).toContain("消息");
  expect(app.texts()).not.toContain("没有找到");
  await app.press("label:工作 PA：顺手对了一下三家的报价： A：12.4 万，含税 B：11.8 万，交期 6 周 C：还没回 建议先跟 B 谈交期。");
  expect(app.texts()).toContain("建议先跟 B 谈交期。");
});

test("in a conversation the owner only reads, a message is asked about in the agent's chat, quoted above its field", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 飞书 · Ann");
  await app.hover("text:报价表今天能给吗？");
  await app.press("问工作 PA");
  // Above the words, not among them: it can be taken off, and goes before them.
  expect(app.value("消息")).toBe("");
  expect(app.texts()).toContain("Ann：报价表今天能给吗？");
  await app.type("消息", "今天能给吗");
  await app.press("发送");
  expect(sent(app)).toBe("sent: text work 关于「飞书 · Ann」里 Ann 说的「报价表今天能给吗？」：今天能给吗");
  expect(app.texts()).not.toContain("Ann：报价表今天能给吗？");
  await app.press("对话");
  await app.press("工作 PA · 飞书 · Ann");
  await app.hover("text:报价表今天能给吗？");
  await app.press("问工作 PA");
  await app.press("移除引用");
  expect(app.texts()).not.toContain("Ann：报价表今天能给吗？");
});

test("the agent answering is stopped: from the head of a conversation it speaks in, and from send in your chat while nothing is typed", async () => {
  const there = await open(entry, desktop);
  await there.press("对话");
  await there.press("工作 PA · 飞书 · Ann");
  await there.press("停下");
  expect(sent(there)).toBe("sent: turn_stop work feishu-ann");
  expect(there.texts()).toContain("正在停下");

  const chat = await open("./BusyChat.app.tsx", desktop);
  await chat.press("对话");
  await chat.press("工作 PA · 和你的对话");
  expect(chat.count("label:发送")).toBe(0);
  await chat.press("label:停下");
  expect(sent(chat)).toBe("sent: turn_stop work chat");
  expect(chat.count("label:正在停下")).toBe(1);
  // Something typed goes as ever: it is told to the agent as it answers.
  await chat.type("消息", "先别发周报");
  await chat.press("发送");
  expect(sent(chat)).toBe("sent: turn_stop work chat | text work 先别发周报");
});

test("a file a message came with opens: on a desktop it is kept where the owner says and opened there; on a phone one that is no image is for a computer", async () => {
  const saved: string[] = [];
  const opened: string[] = [];
  const app = await open(entry, { ...desktop, modules: { "nsh/desktop": { "FileDialog.saveFile": () => "/home/owner/报价单-B.pdf", openPath: (p: string) => void opened.push(p) }, "fs/promises": { writeFile: (p: string) => void saved.push(p) } } });
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  await app.press("打开报价单-B.pdf");
  await app.waitUntil(() => opened.length > 0);
  expect([saved, opened]).toEqual([["/home/owner/报价单-B.pdf"], ["/home/owner/报价单-B.pdf"]]);

  const phone = await open(entry, { clock: {}, width: 390, height: 844, platform: "macos" as const });
  await phone.press("对话 >> nth=0");
  await phone.press("工作 PA · 和你的对话");
  expect(phone.count("label:打开报价单-B.pdf")).toBe(1);
});

const here = (name: string) => new URL(`./files/${name}`, import.meta.url).href;

test("files come into your chat the ways a desktop gives them: dropped on the thread, or copied in a file manager and pasted; words pasted are words", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  await app.dropFiles("id:thread", [here("清单.txt")]);
  await app.waitFor("label:移除清单.txt");
  // Copied in a file manager: the file, and not its name among the words.
  await app.paste("消息", { text: "截图.png", uris: [here("截图.png")] });
  await app.waitFor("label:移除截图.png");
  expect(app.value("消息")).toBe("");
  // The same picture again is another file, by another name.
  await app.paste("消息", { files: [here("截图.png")] });
  await app.waitFor("label:移除截图 2.png");
  // A picture shows itself small in its chip, not its kind.
  expect(app.texts().filter((t) => t === "PNG")).toEqual([]);
  expect(app.texts().filter((t) => t === "TXT")).toEqual(["TXT"]);
  await app.paste("消息", { text: "看这三个" });
  expect(app.value("消息")).toBe("看这三个");
  await app.press("发送");
  expect(sent(app)).toBe("sent: text work 看这三个 file-1,file-2,file-3");
  // The words keep the keyboard after send is pressed: what is typed next goes on in the field.
  await app.keyboard.press("a");
  expect(app.value("消息")).toBe("a");
});

test("what is begun in a field is kept while the app is closed, and comes back when it opens", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  await app.type("消息", "周报先别发");
  await app.wait(500);
  const kept = app.storage()["pa.drafts"]!;
  expect(JSON.parse(kept).drafts).toEqual({ "work/chat": "周报先别发" });

  const again = await open(entry, { ...desktop, storage: { "pa.drafts": kept } });
  await again.press("对话");
  await again.press("工作 PA · 和你的对话");
  expect(again.value("消息")).toBe("周报先别发");
});
