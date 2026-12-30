// Synthetic conversations for the bubble sketches: the owner's chat is the
// fixture's; the rest are made up for the states it does not have.
import type { Message } from "../../../../../../protocol/src/index.ts";
import { messages } from "../../../../../data/fixture";

const day = new Date(2026, 11, 29);
const at = (h: number, m: number, s = 0) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m, s).getTime();

/** A message as the sketch draws it: the protocol's, and how sending it went. */
export type Said = Message & { sending?: "sending" | "failed" };

export const chat: Said[] = messages["work/chat"]!;

/** One long answer in paragraphs, as agents write them. */
export const long: Said[] = [
  { seq: 50, at: at(14, 50), author: "owner", person: true, text: "Lody 那边接好了吗？" },
  {
    seq: 51,
    at: at(14, 51, 20),
    author: "work",
    person: false,
    text: "接好了。用的是它自带的命令行，能同步工作区的会话列表，也能读本地历史：同步前本地有 396 个没归档的会话，抽查的一条有 66 条记录。\n\n以后可以直接说「看看 Lody 最近在做什么」或「找一下首页背景色那条会话，看看最后怎么定的」。\n\n这次只验证了读取，没有建会话、也没有发任务；全局配置没改。",
  },
  { seq: 52, at: at(14, 52), author: "owner", person: true, text: "好" },
];

/** 飞书 · Ann: the agent answers a contact for the owner. */
export const dm: Said[] = [
  { seq: 10, at: at(9, 40), author: "Ann", person: true, text: "早，周会的纪要整理好了吗？", via: "lark" },
  { seq: 11, at: at(10, 6), author: "work", person: false, text: "整理好了，刚发到你邮箱，列了 4 条待办。" },
  { seq: 12, at: at(14, 18, 40), author: "Ann", person: true, text: "收到，谢谢", via: "lark" },
  { seq: 13, at: at(14, 19, 10), author: "Ann", person: true, text: "报价表今天能给吗？", via: "lark" },
];

/** 飞书 · 设计评审: several people, one of them another agent. */
export const group: Said[] = [
  { seq: 20, at: at(10, 2), author: "Ann", person: true, text: "周四的评审挪到下午三点，大家看下时间", via: "lark" },
  { seq: 21, at: at(10, 4), author: "周予", person: true, text: "可以", via: "lark" },
  { seq: 22, at: at(10, 5), author: "设计组助理", person: false, text: "已更新日历，会议室换成 4F 小会议室。", via: "lark" },
  { seq: 23, at: at(10, 18), author: "work", person: false, text: "我这边也可以。纪要模板我放在共享盘「评审」里了。", files: ["评审纪要模板.docx"] },
  { seq: 24, at: at(10, 20), author: "Ann", person: true, text: "纪要收到了", via: "lark" },
];

/** The owner's last two: one on its way, one that did not go. */
export const sending: Said[] = [
  ...chat.slice(-2),
  { seq: 41, at: at(14, 20), author: "owner", person: true, text: "周报先别发，我改一下第三段", sending: "failed" },
  { seq: 42, at: at(14, 20, 20), author: "owner", person: true, text: "改好了告诉你", sending: "sending" },
];
