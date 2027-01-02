import { expect, open, test } from "nsh/test";
import { viaSettings } from "./ways";

import { SELF_WORD } from "../data/words";

const entry = "./Desk.app.tsx";
const desktop = { clock: {}, width: 1280, height: 900, platform: "macos" as const };
const sent = (app: { texts(): string[] }) => app.texts().find((t) => t.startsWith("sent:")) ?? "";

test("an approval is held five seconds, then sent to the daemon as the option's id", async () => {
  const app = await open(entry, desktop);
  expect(app.texts()).toContain("把第 52 周周报发到团队频道");
  await app.press("允许一次 · 推荐");
  expect(app.texts()).toContain("撤回");
  await app.wait(2000);
  expect(sent(app)).toBe("sent: none");
  await app.wait(3200);
  expect(sent(app)).toBe("sent: answer work chat 41 allow");
  expect(app.texts()).toContain("已允许，它会接着做");
});

test("undo inside the hold sends nothing", async () => {
  const app = await open(entry, desktop);
  await app.press("允许一次 · 推荐");
  await app.press("撤回");
  await app.wait(6000);
  expect(sent(app)).toBe("sent: none");
});

test("an answer in words goes as the words", async () => {
  const app = await open(entry, desktop);
  await app.type("用自己的话回答 >> nth=0", "改成周日");
  await app.press("发送");
  await app.wait(5200);
  expect(sent(app)).toContain("answer work t2 7 改成周日");
});

test("the sidebar opens tasks; a task opens its page; a note is sent", async () => {
  const app = await open(entry, desktop);
  await app.press("任务 >> nth=0");
  expect(app.texts()).toContain("最近 3 小时");
  await app.press("整理三家供应商的报价对比");
  expect(app.texts()).toContain("来往");
  expect(app.texts()).toContain("提取供应商 B 的报价和条款");
  await app.type("补充说明", "C 的也放进去");
  await app.press("发送");
  expect(sent(app)).toBe("sent: note_task work t1 C 的也放进去");
});

test("the chat sends what you type to the agent", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  await app.type("消息", "周报先别发");
  await app.press("发送");
  expect(sent(app)).toBe("sent: text work 周报先别发");
});

test("on a desktop Return sends; send waits until there is something to send, and what was said shows at once, on its way", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  expect(app.enabled("label:发送")).toBe(false);
  await app.type("消息", "周报先别发");
  expect(app.enabled("label:发送")).toBe(true);
  await app.submit("消息");
  expect(sent(app)).toBe("sent: text work 周报先别发");
  expect(app.value("消息")).toBe("");
  expect(app.enabled("label:发送")).toBe(false);
  expect(app.texts()).toContain("周报先别发");
  expect(app.texts()).toContain("正在送…");
});

test("the field is as tall as its words, with room to spare, up to eight lines; only past them do the words scroll inside", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  const tall = () => app.layout("消息")!.height;
  const one = tall();
  await app.type("消息", "一\n二\n三");
  expect(tall()).toBe(one + 2 * (one - 2));
  await app.type("消息", "\n四\n五\n六\n七\n八\n九\n十\n十一");
  expect(tall()).toBe(8 * (one - 2) + 2);
});

test("an agent's markdown is drawn, not shown as marks; a message under the pointer can be copied", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  expect(app.texts()).toContain("A：12.4 万，含税");
  expect(app.texts().some((t) => t.includes("**"))).toBe(false);
  expect(app.count("label:复制这条")).toBe(0);
  await app.hover("text:收好了，和 A 的放在一起");
  await app.press("label:复制这条");
  expect(app.texts()).toContain("已复制");
});

test("what a call the owner allowed came to is folded under the line that says it was done", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  expect(app.texts()).toContain("你允许的 用 Add a row 已经执行了");
  expect(app.texts().some((t) => t.includes("r_0001"))).toBe(false);
  await app.press("结果");
  expect(app.texts().some((t) => t.includes("r_0001"))).toBe(true);
  await app.press("收起结果");
  expect(app.texts().some((t) => t.includes("r_0001"))).toBe(false);
});

test("scrolled up from the newest, a round button leads back down", async () => {
  const app = await open(entry, { ...desktop, height: 560 });
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  expect(app.count("label:到最新")).toBe(0);
  await app.scroll("text:收好了，和 A 的放在一起", -600);
  await app.waitFor("label:到最新");
  await app.press("label:到最新");
  await app.waitUntil(() => app.count("label:到最新") === 0);
});

test("the list says where an agent is answering now", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  // 工作 PA's turn is about Ann.
  expect(app.texts().filter((t) => t === "正在回复…")).toHaveLength(1);
  expect(app.texts()).not.toContain("报价表今天能给吗？");
});

test("narrow: the sections are tabs under the top bar", async () => {
  const app = await open(entry, { clock: {} });
  await app.press("任务 >> nth=0");
  expect(app.texts()).toContain("最近 3 小时");
});

test("narrow: 对话 lists the conversations first; one opens as its own screen, and back returns to the list", async () => {
  const app = await open(entry, { clock: {}, width: 390, height: 844, platform: "macos" as const });
  await app.press("对话 >> nth=0");
  // Who each is with, the messenger beside; whose it is, by the agent's face and in what a screen reader says.
  expect(app.texts()).toContain("Ann");
  expect(app.texts()).toContain("房东的助手");
  expect(app.count("label:生活 PA · Telegram · 房东的助手")).toBe(1);
  await app.press("工作 PA · 和你的对话");
  expect(app.texts()).toContain("设计评审的纪要整理一下发给 Ann");
  await app.press("回到对话");
  expect(app.texts()).toContain("房东的助手");
  expect(app.texts()).not.toContain("设计评审的纪要整理一下发给 Ann");
});

test("a conversation says the agent is answering only when its turn is about that conversation", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  // 工作 PA's turn is about Ann, not about the owner's chat.
  expect(app.texts()).not.toContain("工作 PA · 正在回复");
  expect(app.texts()).not.toContain("正在想怎么回");
  await app.press("工作 PA · 飞书 · Ann");
  expect(app.texts()).toContain("工作 PA · 正在回复");
});

test("an ask in a conversation is answered under the message that asked", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  expect(app.texts()).toContain("第 52 周周报写好了，发到团队频道前要你点头");
  await app.press("允许一次 · 推荐");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: answer work chat 41 allow");
  expect(app.texts()).toContain("已允许，它会接着做");
});

test("someone else's conversation is read, not written in, and leads to your chat; a group names who said what", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  await app.press("工作 PA · 飞书 · Ann");
  expect(app.texts()).toContain("报价表今天能给吗？");
  expect(app.texts()).toContain("工作 PA 在这里替你说话，你在这里只看");
  expect(app.count("label:发送")).toBe(0);
  await app.press("工作 PA · 飞书 · 设计评审");
  expect(app.texts()).toContain("周予");
  expect(app.texts()).toContain("设计组助理");
  expect(app.texts()).toContain("评审纪要模板.docx");
  await app.press("去跟工作 PA 说");
  expect(app.texts()).toContain("设计评审的纪要整理一下发给 Ann");
  expect(app.count("label:发送")).toBe(1);
});

test("files picked in your chat go to the daemon at once and with what you say; one can be taken out first, and files go without words too", async () => {
  const app = await open(entry, desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  app.onPick(() => [
    { name: "报价单-C.pdf", type: "application/pdf", data: new Uint8Array([1, 2, 3]) },
    { name: "旧的.txt", data: new Uint8Array([4]) },
  ]);
  await app.press("加文件");
  expect(app.picks()[0]).toMatchObject({ kind: "files", multiple: true, limit: 10, maxSize: 50 * 1024 * 1024 });
  expect(app.texts()).toContain("报价单-C.pdf");
  await app.press("移除旧的.txt");
  expect(app.texts()).not.toContain("旧的.txt");
  await app.type("消息", "这份也收好");
  await app.press("发送");
  expect(sent(app)).toBe("sent: text work 这份也收好 file-1");
  // Off the field, and in the thread at once with what was said, on its way.
  expect(app.count("label:移除报价单-C.pdf")).toBe(0);
  expect(app.texts()).toContain("正在送…");
  app.onPick(() => [{ name: "合同.docx", data: new Uint8Array([5]) }]);
  await app.press("加文件");
  await app.press("发送");
  expect(sent(app)).toBe("sent: text work 这份也收好 file-1 | text work  file-3");
});

test("narrow: a task in the list keeps its steps and start under its title, and still opens", async () => {
  const app = await open(entry, { clock: {}, width: 390, height: 844, platform: "macos" as const });
  await app.press("任务 >> nth=0");
  expect(app.texts()).toContain("2/5");
  expect(app.texts()).toContain("14:08 起");
  await app.press("整理三家供应商的报价对比");
  expect(app.texts()).toContain("来往");
});

test("memory: a line shows what it said before; an edit is held, then sent with what the line read", async () => {
  const app = await open(entry, desktop);
  await viaSettings(app, "工作 PA", "记忆");
  expect(app.texts()).toContain("要你看一眼");
  // The owner's lines, two of who it is, one here and one about a contact: the agent asks before it changes them.
  expect(app.texts().filter((t) => t === "固定")).toHaveLength(4);
  await app.press("报价对比用公司模板，放在共享盘「采购」");
  // The line before the owner's edit, struck through on the rail.
  expect(app.texts()).toContain("报价对比用公司模板");
  await app.press("改");
  // The field starts with the line as it reads.
  await app.type("改这一条", "（2026）");
  await app.press("保存");
  expect(app.texts()).toContain("撤回");
  await app.wait(2000);
  expect(sent(app)).toBe("sent: none");
  await app.wait(3200);
  expect(sent(app)).toBe("sent: memory_edit home:work MEMORY.md:2=- 报价对比用公司模板，放在共享盘「采购」（2026）");
});

test("memory: who it is comes first, a line opens as any other, and a line the owner writes there is held, then sent", async () => {
  const app = await open(entry, desktop);
  await viaSettings(app, "工作 PA", "记忆");
  expect(app.texts()).toContain(SELF_WORD.title);
  expect(app.texts()).toContain(SELF_WORD.about);
  await app.press("他忙的时候只回一句，细节等他问");
  expect(app.texts().some((t) => t.startsWith("它是谁 · 工作 PA 记下的"))).toBe(true);
  await app.type("给「它是谁」写一条", "回答控制在三句以内");
  await app.press("写下");
  expect(app.texts()).toContain("撤回");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: memory_edit home:work notes/self.md:0=- 回答控制在三句以内");
});

test("memory across agents is a list to pick one", async () => {
  const app = await open(entry, desktop);
  await app.press("记忆");
  expect(app.texts()).toContain("2 处要看一眼");
  await app.press("text:生活 PA");
  expect(app.texts()).toContain("说不清出处");
  expect(app.texts()).toContain("对花生过敏");
});

test("memory, narrow: a line opens as its own screen, and back returns to the list", async () => {
  const app = await open(entry, { clock: {}, width: 390, height: 844, platform: "macos" as const });
  await app.press("记忆 >> nth=0");
  await app.press("13 条 · 4 份笔记 · 最近改动 今天 14:07");
  expect(app.shows("回到记忆")).toBe(false);
  await app.press("Ann 喜欢先看结论，再看表");
  expect(app.shows("回到记忆")).toBe(true);
  expect(app.texts()).not.toContain("要你看一眼");
  await app.press("回到记忆");
  expect(app.texts()).toContain("要你看一眼");
});

test("grants: each lasting grant says how it came; 收回 is held, then sent", async () => {
  const app = await open(entry, desktop);
  await app.press("授权");
  expect(app.texts()).toContain("calendar_write");
  expect(app.texts().some((t) => t.includes("在「把周会挪到周三上午」时选了以后都允许"))).toBe(true);
  // A call held to run on the answer, with its window.
  expect(app.texts()).toContain("答应后才执行");
  expect(app.texts().some((t) => t.endsWith("过期"))).toBe(true);
  expect(app.texts()).toContain("给供应商 C 发催促邮件");
  await app.press("收回 >> nth=1");
  await app.press("撤回");
  await app.wait(5500);
  expect(sent(app)).toBe("sent: none");
  await app.press("收回 >> nth=1");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: revoke_grant work work tool:calendar_write");
  expect(app.texts().some((t) => t.startsWith("收回了 calendar_write"))).toBe(true);
  // One for a project alone says which.
  await app.press("收回 >> nth=3");
  await app.wait(5200);
  expect(app.texts()).toContain("收回了「供应商年审」的 tracker__add_row：下次要用时会再问你");
  expect(sent(app)).toContain("| revoke_grant work work tool:tracker__add_row@p-bids");
});

test("a line being taken out of one agent's notes is taken out of that one's when another is picked", async () => {
  const app = await open(entry, desktop);
  await viaSettings(app, "工作 PA", "记忆");
  await app.press("删掉 >> nth=0");
  expect(app.texts().some((t) => t.startsWith("5 秒后删掉"))).toBe(true);
  await app.press("生活 PA >> nth=0");
  expect(sent(app)).toMatch(/^sent: memory_edit home:work /);
});

test("a grant that is being taken back is taken back when the page is left", async () => {
  const app = await open(entry, desktop);
  await app.press("授权");
  await app.press("收回 >> nth=1");
  await app.press("联系人");
  expect(sent(app)).toBe("sent: revoke_grant work work tool:calendar_write");
});

test("an agent that cannot run says why, and takes no message", async () => {
  const app = await open("./Refused.app.tsx", desktop);
  expect(app.texts()).toContain("Claude Code 没装");
  await app.press("对话");
  await app.press("生活 PA · 和你的对话");
  expect(app.texts()).toContain("Claude Code 没装，现在收不到消息");
  expect(app.count("label:发送")).toBe(0);
});

test("a message that does not arrive stays where it was said and says why; it is sent again, or put back in the field", async () => {
  const app = await open("./Refused.app.tsx", desktop);
  await app.press("对话");
  await app.press("工作 PA · 和你的对话");
  await app.type("消息", "周报先别发");
  await app.press("发送");
  expect(app.texts()).toContain("没送到：它现在没在运行");
  expect(app.texts().filter((t) => t === "周报先别发")).toHaveLength(1);
  expect(app.texts()).not.toContain("正在送…");
  await app.press("重发");
  expect(app.texts()).toContain("没送到：它现在没在运行");
  expect(app.texts().filter((t) => t === "周报先别发")).toHaveLength(1);
  // Back in the field, off the thread, to change and send.
  await app.press("编辑");
  expect(app.texts()).not.toContain("没送到：它现在没在运行");
  expect(app.texts()).not.toContain("周报先别发");
  await app.press("发送");
  expect(app.texts()).toContain("没送到：它现在没在运行");
});

test("narrow, in the app's own title bar: what the bar says starts past the window's buttons, and whose things are shown is at its right end", async () => {
  const app = await open(entry, { clock: {}, width: 600, height: 800, platform: "macos" as const, modules: { "nsh/desktop": { titleBar: { height: 52, left: 78, right: 0 } } } });
  // What is drawn in the bar, its own ground left out.
  const inBar: { x: number; width: number }[] = [];
  const walk = (n: { frame: { x: number; y: number; width: number; height: number }; children: any[] }) => {
    if (n.frame.y < 52 && n.frame.height < 52 && n.frame.width < 300) inBar.push(n.frame);
    n.children.forEach(walk);
  };
  app.layoutTree().forEach(walk);
  expect(Math.min(...inBar.map((f) => f.x))).toBeGreaterThanOrEqual(78);
  const add = app.layout("新 agent")!;
  expect(add.x + add.width).toBe(600 - 16);
});

test("wide, in the app's own title bar: whose things are shown sits at the strip's right end, clear of the window's buttons", async () => {
  const app = await open(entry, { clock: {}, width: 1280, height: 900, platform: "macos" as const, modules: { "nsh/desktop": { titleBar: { height: 40, left: 78, right: 0 } } } });
  const all = app.layout("工作 PA >> nth=0")!;
  const add = app.layout("新 agent >> nth=0")!;
  expect(all.y).toBeLessThan(40);
  expect(all.x).toBeGreaterThan(78);
  expect(add.x + add.width).toBe(1280 - 12);
});
