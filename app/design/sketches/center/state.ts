// Synthetic state for the agent-center sketches. Every field mirrors something
// the agent packages give a host: `agent.activity()` (turn, calls, work,
// workers, next, held), asks and holds (kit approvals), crew tasks and their
// timelines, reminders, memory (notes, findings, upkeep), contacts and agent
// peers' budgets, lasting grants, inbox streams, the journal, bridges.
// Nothing here is real user data.

import type { AskAnswer, Mood, Status, Tone } from "../../../components";

export type { Mood, Status };
export type AgentId = "life" | "work" | "home";
/** The host gives each agent a colour; components only know the colour. */
export const toneOf = (a: AgentId): Tone => agents[a].tone;

/** The agents a host shows by default; the third appears only in the many-agents scene. */
export const roster: AgentId[] = ["work", "life"];
export const rosterMany: AgentId[] = ["work", "life", "home"];

export const agents: Record<AgentId, { name: string; short: string; host: string; tone: Tone }> = {
  life: { name: "生活 PA", short: "生活", host: "家里的 Mac mini", tone: "green" },
  work: { name: "工作 PA", short: "工作", host: "公司笔记本", tone: "blue" },
  home: { name: "家务 PA", short: "家务", host: "客厅的 NAS", tone: "violet" },
};

export type Clock = { date: string; weekday: string; time: string; lastSeen: string };

/** Now, and when the overview was last looked at. Every scene runs on this one
 * unless it says otherwise. */
export const clock: Clock = { date: "12 月 29 日", weekday: "周二", time: "14:20", lastSeen: "07:40" };

/** 下次打开: the overview opened again 25 minutes after the asks were answered
 * (you left at 14:21); what they became arrived while you were away. */
export const laterClock: Clock = { ...clock, time: "14:45", lastSeen: "14:21" };

/** `agent.activity()`, reduced to what a view shows. */
export const activity: Record<AgentId, { mood: Mood; turn?: { reason: string; stream: string; sinceSec: number }; call?: { tool: string; title: string; sinceSec: number }; next?: { at: string; why: string }; held: { stream: string; by: string }[]; workers: number; work: number }> = {
  work: {
    mood: "working",
    turn: { reason: "Ann 在飞书问报价进度", stream: "飞书 · Ann", sinceSec: 64 },
    call: { tool: "read_mail", title: "读取「项目往来」第 15 封", sinceSec: 8 },
    next: { at: "15:00", why: "跟进供应商 C 的回信" },
    held: [{ stream: "邮件 · 行业周刊", by: "筛选" }],
    workers: 2,
    work: 1,
  },
  home: {
    mood: "thinking",
    turn: { reason: "物业发来停水通知", stream: "邮件 · 物业", sinceSec: 12 },
    next: { at: "19:00", why: "看扫地机器人回没回充电座" },
    held: [],
    workers: 0,
    work: 0,
  },
  life: {
    mood: "idle",
    next: { at: "18:30", why: "提醒：取干洗的衣服" },
    held: [],
    workers: 1,
    work: 1,
  },
};

export type Ask = {
  id: string;
  agent: AgentId;
  kind: "approval" | "widening" | "runtime" | "question" | "parked";
  title: string;
  detail: string;
  options: { label: string; primary?: boolean; recommended?: boolean; stop?: boolean }[];
  free?: boolean;
  expires?: string;
  where: string;
  /** What the agent reports once an allowed answer has run (the sketches' stand-in for the call's receipt). */
  result: string;
  /** The call an allowed answer runs, while it runs. */
  call?: { tool: string; title: string };
  /** The crew task that stopped on this ask, if one did. */
  task?: string;
};

export const asks: Ask[] = [
  {
    id: "a1",
    agent: "work",
    kind: "approval",
    title: "把第 52 周周报发到团队频道",
    detail: "允许后立即发布，结果会告诉你",
    options: [{ label: "允许一次", primary: true }, { label: "拒绝" }, { label: "拒绝并停下", stop: true }],
    expires: "17:00",
    where: "飞书 · 团队频道",
    result: "已发到团队频道，3 人看过",
    call: { tool: "publish_feishu", title: "发布第 52 周周报" },
  },
  {
    id: "a2",
    agent: "work",
    kind: "runtime",
    title: "任务「供应商 C 资质核查」想访问 supplier-c.example",
    detail: "worker 用 curl 读取对方官网的资质页面",
    options: [{ label: "允许一次", primary: true }, { label: "拒绝" }],
    where: "任务 · 供应商 C 资质核查",
    task: "t2",
    result: "读到了资质页面，接着核查",
    call: { tool: "curl", title: "读取 supplier-c.example/about" },
  },
  {
    id: "a3",
    agent: "life",
    kind: "question",
    title: "周六晚饭订哪家？",
    detail: "你说想吃清淡些",
    options: [{ label: "山茶小馆 19:00", recommended: true }, { label: "鹿鸣 18:30" }, { label: "都不要" }],
    free: true,
    where: "微信 · 你",
    result: "订好了，两位，到时提醒你",
    call: { tool: "dianping.book", title: "预订周六 19:00 两位" },
  },
  {
    id: "a4",
    agent: "work",
    kind: "widening",
    title: "允许读取邮箱「项目往来」文件夹，用来整理三家供应商的报价对比表",
    detail: "这会扩大它能做的事，每次都要你本人同意",
    options: [{ label: "允许这一次", primary: true }, { label: "拒绝" }],
    expires: "23:00",
    where: "飞书 · Ann",
    result: "读了 23 封，报价表在做了",
    call: { tool: "read_mail", title: "读取「项目往来」文件夹" },
  },
  {
    id: "a5",
    agent: "life",
    kind: "parked",
    title: "和「房东的助手」的对话已暂停",
    detail: "60 轮额度用完了，你看过后它才会继续",
    options: [{ label: "让它继续", primary: true }, { label: "看对话" }],
    where: "Telegram · 房东的助手",
    result: "对话继续了，又给了 30 轮",
  },
];


/** One crew task in full, at one moment: its plan as steps, the worker's tool
 * calls (newest first), and the exchange between the agent and its worker. */
export type TaskBook = {
  plan: { text: string; status: Status }[];
  actions: { at: string; tool: string; text: string; status: Status }[];
  timeline: { at: string; kind: string; by: string; text: string }[];
};

const t1Brief = { at: "14:08", kind: "brief", by: "工作 PA", text: "把三家供应商的报价整理成一张表：单价、付款周期、质保。Ann 明天周会要用。" };
const t2Brief = { at: "14:08", kind: "brief", by: "工作 PA", text: "核查供应商 C 的资质：营业执照、ISO 证书和有效期。只读，不要联系对方。" };

/** The books at 14:20. Supplier C's check stops at its second step, on an ask. */
export const books: Record<string, TaskBook> = {
  t1: {
    plan: [
      { text: "找出「项目往来」里三家的报价邮件", status: "done" },
      { text: "提取供应商 A 的报价和条款", status: "done" },
      { text: "提取供应商 B 的报价和条款", status: "live" },
      { text: "对比付款周期与质保", status: "planned" },
      { text: "生成对比表发给你", status: "planned" },
    ],
    actions: [
      { at: "14:20:11", tool: "read_mail", text: "读取第 15 封：报价单 B（修订）", status: "live" },
      { at: "14:19:52", tool: "read_mail", text: "读取第 14 封：Re: 报价单 B", status: "done" },
      { at: "14:19:40", tool: "search_mail", text: "搜索「报价 B」，找到 6 封", status: "done" },
      { at: "14:17:05", tool: "read_file", text: "打开附件 报价单-A.pdf", status: "done" },
      { at: "14:15:30", tool: "note", text: "记下：A 的付款周期 60 天", status: "done" },
    ],
    timeline: [
      t1Brief,
      { at: "14:12", kind: "progress", by: "worker", text: "找到 A、B 两家的报价单，C 还没回信。" },
      { at: "14:14", kind: "instruction", by: "工作 PA", text: "C 先不等了，表里标「待回复」。" },
      { at: "14:18", kind: "progress", by: "worker", text: "A 的条款已提取，正在读 B。" },
    ],
  },
  t2: {
    plan: [
      { text: "查 C 的工商登记", status: "done" },
      { text: "读 C 官网的资质页", status: "waiting" },
      { text: "核对证书和有效期", status: "planned" },
      { text: "写核查结论", status: "planned" },
    ],
    actions: [
      { at: "14:14:02", tool: "curl", text: "想读取 supplier-c.example/about，不在允许的网站里", status: "waiting" },
      { at: "14:12:40", tool: "search_web", text: "搜索「供应商 C 工商登记」，找到 4 条", status: "done" },
      { at: "14:10:15", tool: "read_mail", text: "读取 Ann 转来的 C 的介绍邮件", status: "done" },
    ],
    timeline: [
      t2Brief,
      { at: "14:12", kind: "progress", by: "worker", text: "工商登记正常，成立 6 年。资质证书在对方官网上。" },
      { at: "14:14", kind: "waiting", by: "worker", text: "要读 supplier-c.example 的资质页，它不在允许的网站里，已经请你允许。" },
    ],
  },
  t3: {
    plan: [
      { text: "读设计评审的会议记录", status: "done" },
      { text: "整理成纪要", status: "done" },
      { text: "列出待办和负责人", status: "done" },
      { text: "存为 纪要.md", status: "done" },
      { text: "发到 Ann 邮箱", status: "done" },
    ],
    actions: [
      { at: "10:05:02", tool: "send_mail", text: "发给 Ann：设计评审纪要", status: "done" },
      { at: "10:04:31", tool: "write_file", text: "存为 纪要.md", status: "done" },
      { at: "10:01:20", tool: "read_message", text: "读取「设计评审」的会议记录", status: "done" },
    ],
    timeline: [
      { at: "10:01", kind: "brief", by: "工作 PA", text: "把设计评审整理成纪要发给 Ann，待办要写清谁负责。" },
      { at: "10:05", kind: "done", by: "worker", text: "纪要.md 已发到 Ann 邮箱，列了 4 条待办。" },
    ],
  },
  t4: {
    plan: [
      { text: "读今年的周报", status: "planned" },
      { text: "列出做成的事和数字", status: "planned" },
      { text: "写初稿", status: "planned" },
      { text: "发给你看", status: "planned" },
    ],
    actions: [],
    timeline: [],
  },
};

/** The books at 14:45. C wrote back with a quote, so the comparison takes it in;
 * the check resumed at 14:21 once its site was allowed, and is writing up. */
export const laterBooks: Record<string, TaskBook> = {
  ...books,
  t1: {
    plan: books.t1.plan.map((s, i) => ({ ...s, status: i < 3 ? "done" : i === 3 ? "live" : "planned" })),
    actions: [
      { at: "14:44:50", tool: "read_file", text: "打开附件 报价单-C.pdf", status: "live" },
      { at: "14:41:12", tool: "note", text: "记下：B 的质保 2 年", status: "done" },
      { at: "14:33:40", tool: "read_mail", text: "读取 C 的回信：报价单-C", status: "done" },
      { at: "14:26:05", tool: "note", text: "记下：B 的付款周期 45 天", status: "done" },
      ...books.t1.actions.map((x) => ({ ...x, status: "done" as const })),
    ],
    timeline: [
      ...books.t1.timeline,
      { at: "14:34", kind: "progress", by: "worker", text: "B 的条款已提取。C 刚回信带了报价单。" },
      { at: "14:35", kind: "instruction", by: "工作 PA", text: "那就把 C 也放进表里，去掉「待回复」。" },
    ],
  },
  t2: {
    plan: books.t2.plan.map((s, i) => ({ ...s, status: i < 3 ? "done" : "live" })),
    actions: [
      { at: "14:44:55", tool: "write_note", text: "写「供应商 C 资质核查」结论", status: "live" },
      { at: "14:38:20", tool: "read_file", text: "打开 ISO 证书.pdf：有效期到 2027 年 6 月", status: "done" },
      { at: "14:24:03", tool: "curl", text: "读取 supplier-c.example/about", status: "done" },
      ...books.t2.actions.slice(1),
    ],
    timeline: [
      ...books.t2.timeline,
      { at: "14:21", kind: "resumed", by: "工作 PA", text: "你允许读一次 supplier-c.example，接着做。" },
      { at: "14:24", kind: "progress", by: "worker", text: "资质页读到了：营业执照和 ISO 9001 证书都在。" },
      { at: "14:40", kind: "progress", by: "worker", text: "证书有效期到 2027 年 6 月，没发现问题，在写结论。" },
    ],
  },
};

export const reminders: { id: string; agent: AgentId; at: string; day: string; title: string; by: string; status: Status }[] = [
  { id: "r0", agent: "life", at: "12:00", day: "今天", title: "交房租", by: "你", status: "done" },
  { id: "r1", agent: "life", at: "18:30", day: "今天", title: "取干洗的衣服", by: "生活 PA", status: "planned" },
  { id: "r2", agent: "work", at: "09:00", day: "明天", title: "周会：带上报价对比", by: "你", status: "planned" },
  { id: "r3", agent: "life", at: "20:00", day: "周五", title: "给妈妈打电话", by: "生活 PA", status: "planned" },
];

export const memory: Record<AgentId, { notes: number; findings: { text: string; n: number }[]; upkeep: string; recent: { at: string; text: string; by: string }[] }> = {
  life: {
    notes: 128,
    findings: [
      { text: "可能过时（90 天没变也没确认）", n: 2 },
      { text: "重复的笔记", n: 1 },
    ],
    upkeep: "今天 03:00 整理过，改了 4 行",
    recent: [
      { at: "11:30", text: "你对花生过敏", by: "生活 PA · 来自你的消息" },
      { at: "昨天", text: "妈妈生日 3 月 12 日", by: "你改的" },
      { at: "周日", text: "常去的干洗店：楼下「洁家」", by: "生活 PA" },
    ],
  },
  home: { notes: 41, findings: [], upkeep: "今天 03:00 整理过，无需改动", recent: [] },
  work: {
    notes: 64,
    findings: [],
    upkeep: "今天 03:00 整理过，无需改动",
    recent: [
      { at: "10:05", text: "Ann 喜欢先看结论再看细节", by: "工作 PA" },
      { at: "昨天", text: "供应商 C 对接人：周先生", by: "工作 PA · 来自邮件" },
    ],
  },
};

export const contacts: { name: string; kind: "person" | "agent"; agent: AgentId; via: string; budget?: [number, number] }[] = [
  { name: "Ann", kind: "person", agent: "work", via: "飞书" },
  { name: "周先生（供应商 C）", kind: "person", agent: "work", via: "邮件" },
  { name: "妈妈", kind: "person", agent: "life", via: "微信" },
  { name: "房东的助手", kind: "agent", agent: "life", via: "Telegram", budget: [60, 60] },
  { name: "Ann 的助手", kind: "agent", agent: "work", via: "飞书", budget: [12, 60] },
];

export const grants: { agent: AgentId; tool: string; what: string; by: string; since: string }[] = [
  { agent: "work", tool: "calendar_write", what: "改你的日历", by: "你", since: "12 月 20 日" },
  { agent: "work", tool: "send_feishu", what: "在飞书给 Ann 发消息", by: "你", since: "12 月 18 日" },
  { agent: "life", tool: "send_wechat", what: "在微信给妈妈发消息", by: "你", since: "11 月 30 日" },
];

export const streams: { name: string; agent: AgentId; last: string; at: string; unread: number; held?: string }[] = [
  { name: "飞书 · Ann", agent: "work", last: "Ann：报价表今天能出吗？", at: "14:19", unread: 0 },
  { name: "飞书 · 团队频道", agent: "work", last: "工作 PA：周报草稿已准备好", at: "13:58", unread: 0 },
  { name: "邮件 · 行业周刊", agent: "work", last: "本周 AI 动态汇总", at: "13:40", unread: 1, held: "筛选判断不值得一轮" },
  { name: "微信 · 你", agent: "life", last: "生活 PA：周六晚饭订哪家？", at: "12:40", unread: 0 },
  { name: "Telegram · 房东的助手", agent: "life", last: "房东的助手：维修时间改到周四？", at: "11:02", unread: 2, held: "额度用完，已暂停" },
];

/** The journal: newest first. `ms` is how long the turn took; `outcome` how it ended. */
export type Turn = { agent: AgentId; at: string; reason: string; outcome: "done" | "failed" | "live" | "waiting"; steps: number; ms: number; result: string };
export const turns: Turn[] = [
  { agent: "work", at: "14:19", reason: "Ann 在飞书问报价进度", outcome: "live", steps: 3, ms: 64000, result: "进行中" },
  { agent: "work", at: "14:08", reason: "Ann 要三家报价对比", outcome: "done", steps: 4, ms: 21000, result: "开了 2 个任务" },
  { agent: "work", at: "13:50", reason: "周报草稿到时间了", outcome: "waiting", steps: 6, ms: 38000, result: "发布等你批准" },
  { agent: "life", at: "12:40", reason: "你在微信说周六想吃饭", outcome: "waiting", steps: 3, ms: 12000, result: "问你订哪家" },
  { agent: "life", at: "12:00", reason: "提醒到了：交房租", outcome: "done", steps: 1, ms: 3000, result: "提醒了你" },
  { agent: "life", at: "11:30", reason: "你说自己对花生过敏", outcome: "done", steps: 2, ms: 6000, result: "记进了记忆" },
  { agent: "work", at: "10:05", reason: "设计评审会议结束", outcome: "done", steps: 5, ms: 29000, result: "纪要发给了 Ann" },
  { agent: "work", at: "09:12", reason: "日历变更：周四评审取消", outcome: "done", steps: 2, ms: 5000, result: "取消了提醒" },
  { agent: "life", at: "08:10", reason: "房东的助手来消息", outcome: "failed", steps: 1, ms: 2000, result: "额度用完，没有回复" },
];

export const bridges: { agent: AgentId; name: string; ok: boolean }[] = [
  { agent: "work", name: "飞书", ok: true },
  { agent: "life", name: "微信", ok: true },
  { agent: "life", name: "Telegram", ok: true },
];

/** Memory notes, with where each came from and how it has been kept. */
export type Note = { id: string; text: string; source: string; at: string; versions: number; confirmed?: string; finding?: "stale" | "duplicate" | "unsourced" };

export const notes: Note[] = [
  { id: "n1", text: "你对花生过敏", source: "来自你的消息", at: "今天 11:30", versions: 1, confirmed: "今天" },
  { id: "n2", text: "妈妈生日 3 月 12 日", source: "你改的", at: "昨天", versions: 2, confirmed: "昨天" },
  { id: "n3", text: "常去的干洗店：楼下「洁家」，周日不营业", source: "生活 PA 从对话里记下", at: "周日", versions: 1 },
  { id: "n4", text: "健身房会员 9 月到期", source: "来自邮件", at: "9 月 2 日", versions: 1, finding: "stale" },
  { id: "n5", text: "物业电话 0571-8800 1234", source: "来自你的消息", at: "8 月 14 日", versions: 1, finding: "stale" },
  { id: "n6", text: "喜欢靠窗的座位", source: "生活 PA 推断", at: "11 月 3 日", versions: 1, finding: "duplicate" },
  { id: "n7", text: "订座时优先选靠窗", source: "来自你的消息", at: "12 月 1 日", versions: 1, finding: "duplicate" },
];

export const noteHistory: { at: string; text: string; by: string; status: Status }[] = [
  { at: "昨天 21:04", text: "妈妈生日 3 月 12 日", by: "你改的", status: "done" },
  { at: "11 月 20 日", text: "妈妈生日 3 月 21 日", by: "生活 PA 从微信里记下", status: "done" },
];

/** Calls held until you answer: they run on your answer, and expire. */
export const onAnswer: { agent: AgentId; tool: string; what: string; asked: string; expires: string; left: number }[] = [
  { agent: "work", tool: "publish_feishu", what: "把第 52 周周报发到团队频道", asked: "13:50", expires: "17:00", left: 0.84 },
  { agent: "work", tool: "read_mail", what: "读取邮箱「项目往来」文件夹", asked: "14:08", expires: "23:00", left: 0.98 },
];

export const lasting: { agent: AgentId; tool: string; what: string; since: string; used: number; last: string }[] = [
  { agent: "work", tool: "calendar_write", what: "改你的日历", since: "12 月 20 日", used: 14, last: "今天 09:12" },
  { agent: "work", tool: "send_feishu", what: "在飞书给 Ann 发消息", since: "12 月 18 日", used: 31, last: "今天 10:05" },
  { agent: "life", tool: "send_wechat", what: "在微信给妈妈发消息", since: "11 月 30 日", used: 6, last: "周日" },
  { agent: "life", tool: "reminder_add", what: "替你加提醒", since: "11 月 2 日", used: 22, last: "今天 12:40" },
];

export const denied: { agent: AgentId; tool: string; what: string; at: string; how: string }[] = [
  { agent: "work", tool: "send_mail", what: "给供应商 C 发催促邮件", at: "昨天 17:20", how: "你拒绝了，并让它停下" },
  { agent: "life", tool: "pay", what: "替你付物业费 380 元", at: "12 月 26 日", how: "你拒绝了" },
];

/** Contacts in full: who handles them, what memory knows, when you last talked. */
export const people: { id: string; name: string; kind: "person" | "agent"; agent: AgentId; via: string; last: string; notes: number; of?: string; budget?: [number, number]; parked?: string }[] = [
  { id: "p1", name: "Ann", kind: "person", agent: "work", via: "飞书", last: "14:19", notes: 9 },
  { id: "p2", name: "周先生（供应商 C）", kind: "person", agent: "work", via: "邮件", last: "昨天", notes: 3 },
  { id: "p3", name: "妈妈", kind: "person", agent: "life", via: "微信", last: "周日", notes: 14 },
  { id: "p4", name: "房东", kind: "person", agent: "life", via: "微信", last: "12 月 20 日", notes: 4 },
  { id: "p5", name: "房东的助手", kind: "agent", agent: "life", via: "Telegram", last: "11:02", notes: 2, of: "房东", budget: [60, 60], parked: "08:10" },
  { id: "p6", name: "Ann 的助手", kind: "agent", agent: "work", via: "飞书", last: "13:12", notes: 1, of: "Ann", budget: [12, 60] },
];

/** Today's exchanges with an agent peer: each is one turn spent from the budget. */
export const peerLog: { at: string; who: "them" | "us"; text: string }[] = [
  { at: "07:58", who: "them", text: "房东想确认热水器维修时间，周三上午可以吗？" },
  { at: "07:59", who: "us", text: "周三上午不在家，周四或周五上午可以。" },
  { at: "08:04", who: "them", text: "维修师傅周四只有下午，周五上午可以吗？" },
  { at: "08:05", who: "us", text: "周五上午可以，9 点以后。" },
  { at: "08:09", who: "them", text: "好的。另外房东问下季度房租是否可以提前到 25 号转？" },
  { at: "08:10", who: "us", text: "（额度用完，没有回复）" },
];

/** Reminders for the week, and the agents' own scheduled wake-ups. */
export const week: { day: string; date: string; items: { at: string; title: string; agent: AgentId; by: string; status: Status; repeat?: string }[] }[] = [
  { day: "今天", date: "29", items: [
    { at: "12:00", title: "交房租", agent: "life", by: "你", status: "done", repeat: "每月 29 日" },
    { at: "18:30", title: "取干洗的衣服", agent: "life", by: "生活 PA", status: "planned" },
  ] },
  { day: "周三", date: "30", items: [
    { at: "09:00", title: "周会：带上报价对比", agent: "work", by: "你", status: "planned" },
    { at: "19:00", title: "健身", agent: "life", by: "你", status: "planned", repeat: "每周三、六" },
  ] },
  { day: "周四", date: "31", items: [
    { at: "17:00", title: "年终总结交给 Ann", agent: "work", by: "Ann 通过工作 PA", status: "planned" },
  ] },
  { day: "周五", date: "1", items: [
    { at: "09:00", title: "热水器维修，在家等师傅", agent: "life", by: "生活 PA", status: "planned" },
    { at: "20:00", title: "给妈妈打电话", agent: "life", by: "生活 PA", status: "planned", repeat: "每周五" },
  ] },
  { day: "周六", date: "2", items: [
    { at: "19:00", title: "健身", agent: "life", by: "你", status: "planned", repeat: "每周三、六" },
  ] },
  { day: "周日", date: "3", items: [] },
  { day: "周一", date: "4", items: [
    { at: "10:00", title: "续签合同的材料", agent: "work", by: "工作 PA", status: "planned" },
  ] },
];

export const missed: { at: string; title: string; agent: AgentId; why: string }[] = [
  { at: "昨天 21:00", title: "提醒你吃维生素", agent: "life", why: "微信连接断了 12 分钟，恢复后补发了" },
];

export const wakeups: { at: string; day: string; agent: AgentId; why: string; from: string }[] = [
  { at: "15:00", day: "今天", agent: "work", why: "跟进供应商 C 的回信", from: "14:08 那一轮约的" },
  { at: "03:00", day: "每天", agent: "life", why: "整理记忆", from: "每日任务" },
  { at: "03:00", day: "每天", agent: "work", why: "整理记忆", from: "每日任务" },
  { at: "08:00", day: "工作日", agent: "work", why: "看一遍邮箱，挑出要你处理的", from: "你设的" },
];

/** One stream in full: messages and the turns they caused, interleaved. */
export const thread: ({ kind: "day"; text: string } | { kind: "msg"; at: string; from: string; text: string; mine?: boolean } | { kind: "turn"; at: string; status: Status; text: string; steps: number; ms: number })[] = [
  { kind: "day", text: "昨天 · 12 月 28 日" },
  { kind: "msg", at: "16:40", from: "Ann", text: "周四的评审改到周五上午了，帮我同步一下日历。" },
  { kind: "turn", at: "16:41", status: "done", text: "改了日历，通知了 3 位参会人", steps: 3, ms: 9000 },
  { kind: "msg", at: "16:41", from: "工作 PA", text: "已改到周五 10:00，参会的人都收到了。", mine: true },
  { kind: "msg", at: "18:02", from: "Ann", text: "供应商 C 一直没回邮件，要不要催一下？" },
  { kind: "turn", at: "18:03", status: "failed", text: "想发催促邮件，你拒绝了并让它停下", steps: 2, ms: 4000 },
  { kind: "msg", at: "18:03", from: "工作 PA", text: "这封要先问过主人，我明天再跟进。", mine: true },
  { kind: "day", text: "今天 · 12 月 29 日" },
  { kind: "msg", at: "10:01", from: "Ann", text: "设计评审的纪要整理好了吗？" },
  { kind: "turn", at: "10:05", status: "done", text: "读会议录音转写，写纪要，发给 Ann", steps: 5, ms: 29000 },
  { kind: "msg", at: "10:05", from: "工作 PA", text: "纪要已发你邮箱，三个待办我标了负责人。", mine: true },
  { kind: "msg", at: "14:07", from: "Ann", text: "能帮我把三家供应商的报价整理成一张表吗？明天周会要用。" },
  { kind: "turn", at: "14:08", status: "done", text: "开了 2 个任务：报价对比、供应商 C 资质核查", steps: 4, ms: 21000 },
  { kind: "msg", at: "14:08", from: "工作 PA", text: "好的，今天下班前给你。C 还没回信，表里会先标「待回复」。", mine: true },
  { kind: "msg", at: "14:19", from: "Ann", text: "报价表今天能出吗？" },
  { kind: "turn", at: "14:19", status: "live", text: "正在查任务进度", steps: 3, ms: 64000 },
];

/** Every crew task today, with when it ran. `end` is absent while it runs. */
export type TaskRun = { id: string; agent: AgentId; title: string; profile: string; origin: string; status: Status; start: string; end?: string; waitFrom?: string; waitTo?: string; steps: [number, number]; workers: number; note: string };

export const taskRuns: TaskRun[] = [
  { id: "t2", agent: "work", title: "供应商 C 资质核查", profile: "研究（只读）", origin: "飞书 · Ann", status: "waiting", start: "14:08", waitFrom: "14:14", steps: [1, 4], workers: 1, note: "停在第 2 步：想访问 supplier-c.example" },
  { id: "t1", agent: "work", title: "整理三家供应商的报价对比", profile: "研究", origin: "飞书 · Ann", status: "live", start: "14:08", steps: [2, 5], workers: 1, note: "第 3 步：提取供应商 B 的报价和条款" },
  { id: "t7", agent: "life", title: "把 2025 年的账单归档", profile: "整理", origin: "微信 · 你", status: "live", start: "11:40", steps: [6, 9], workers: 1, note: "第 7 步：归档 10 月的水电账单" },
  { id: "t4", agent: "work", title: "年终总结初稿", profile: "写作", origin: "你设的提醒", status: "planned", start: "15:30", end: "16:30", steps: [0, 4], workers: 0, note: "排在报价对比后面，预计 15:30 开始" },
  { id: "t3", agent: "work", title: "把会议纪要发给 Ann", profile: "写作", origin: "飞书 · 设计评审", status: "done", start: "10:01", end: "10:05", steps: [5, 5], workers: 1, note: "纪要.md，已发到 Ann 邮箱" },
  { id: "t5", agent: "life", title: "整理 11 月的发票", profile: "整理", origin: "微信 · 你", status: "failed", start: "09:30", end: "09:41", steps: [2, 4], workers: 1, note: "邮箱里少了 3 张发票，停在第 3 步" },
  { id: "t6", agent: "life", title: "查热水器维修师傅的评价", profile: "研究（只读）", origin: "Telegram · 房东的助手", status: "done", start: "07:20", end: "07:28", steps: [3, 3], workers: 1, note: "两位师傅都在 4.6 分以上，记进了记忆" },
];

/** One turn in full: its steps as tool calls, and what it left behind. */
export const turnDetail = {
  at: "14:08",
  agent: "work" as AgentId,
  reason: "Ann 在飞书要三家报价对比",
  stream: "飞书 · Ann",
  outcome: "done" as Status,
  ms: 21000,
  tokens: "1.8 万",
  steps: [
    { at: "14:07:52", tool: "read_message", text: "读 Ann 的消息" },
    { at: "14:07:55", tool: "memory_search", text: "查「供应商」，找到 3 条" },
    { at: "14:07:58", tool: "search_mail", text: "搜「报价」，找到 6 封" },
    { at: "14:08:06", tool: "crew_start", text: "开任务：整理三家供应商的报价对比" },
    { at: "14:08:09", tool: "crew_start", text: "开任务：供应商 C 资质核查" },
    { at: "14:08:13", tool: "reply", text: "回 Ann：今天下班前给你" },
  ],
  left: [
    { icon: "tasks", text: "开了 2 个任务" },
    { icon: "reminders", text: "约了 15:00 跟进供应商 C" },
  ] as { icon: "tasks" | "reminders" | "memory"; text: string }[],
};

export const turnTokens: Record<string, string> = { "14:44": "0.4 万", "14:19": "0.9 万", "14:08": "1.8 万", "13:50": "2.4 万", "12:40": "0.7 万", "12:00": "0.1 万", "11:30": "0.3 万", "10:05": "2.1 万", "09:12": "0.2 万", "08:10": "0.1 万" };

/** Background work an agent runs in its own turn, outside crew tasks. */
export const background: { agent: AgentId; title: string; sub: string }[] = [
  { agent: "work", title: "生成第 52 周周报 PDF", sub: "3 分钟" },
  { agent: "life", title: "比较周末去杭州的高铁车次", sub: "等 12306 返回" },
];

/** The third agent's turns, shown only in the many-agents scene. */
export const homeTurns: { at: string; outcome: Status }[] = [
  { at: "07:05", outcome: "done" },
  { at: "09:40", outcome: "done" },
  { at: "13:05", outcome: "done" },
  { at: "14:20", outcome: "live" },
];

/** The 等你 list a moment after answering, for the 刚答完 scene: one held
 * before it is sent, one running, one done, one undone and open again. */
export const answeredScene: Record<string, { answer?: AskAnswer; note?: string }> = {
  a1: { answer: { state: "sending", choice: "允许一次", left: 0.6, seconds: 3 } },
  a2: { answer: { state: "running", choice: "允许一次", call: { tool: "curl", title: "读取 supplier-c.example/about", since: "2s" } } },
  a3: { answer: { state: "done", choice: "山茶小馆 19:00", at: "14:19", note: "订好了，两位，到时提醒你" } },
  a4: { note: "撤回了「允许这一次」，还没发出，可以重新选" },
};

/** The next time the overview opens (`laterClock`): the asks answered last time
 * have left 等你 and read as what happened, in 刚才, at the time each result came. */
export const answeredEarlier: { id: string; agent: AgentId; at: string; title: string; choice: string; note: string; refused?: boolean; source: "grants" | "streams" }[] = [
  { id: "a3", agent: "life", at: "14:31", title: "周六晚饭订哪家？", choice: "山茶小馆 19:00", note: "订好了，两位，到时提醒你", source: "streams" },
  { id: "a2", agent: "work", at: "14:24", title: "任务「供应商 C 资质核查」想访问 supplier-c.example", choice: "允许一次", note: "读到了资质页面，接着核查", source: "grants" },
  { id: "a1", agent: "work", at: "14:23", title: "把第 52 周周报发到团队频道", choice: "允许一次", note: "已发到团队频道，3 人看过", source: "grants" },
];

export type Activity = (typeof activity)[AgentId];
export type RunCall = { tool: string; title: string; since: string };

/** One moment of the whole state, for screens that show more than one moment
 * (scenes): the clock, each agent's live state, the journal, what still waits
 * on you and what answers came back since, the tasks and background work under
 * way, and the call each running task is making. */
export type Scene = {
  clock: Clock;
  activity: Record<AgentId, Activity>;
  turns: Turn[];
  asks: Ask[];
  answers: typeof answeredEarlier;
  runs: TaskRun[];
  background: typeof background;
  runCalls: Record<string, RunCall>;
  books: Record<string, TaskBook>;
};

/** A run's worker number at this moment: workers are numbered per agent among
 * the tasks still under way, in task order; one that ended frees its number. */
export const workerOf = (scene: Scene, run: TaskRun) => {
  const on = scene.runs.filter((t) => t.agent === run.agent && (t.status === "live" || t.status === "waiting")).sort((x, y) => x.id.localeCompare(y.id));
  return Math.max(1, on.findIndex((t) => t.id === run.id) + 1);
};

export const usual: Scene = {
  clock,
  activity,
  turns,
  asks,
  answers: [],
  runs: taskRuns,
  background,
  runCalls: { t1: { tool: "read_mail", title: "读取第 15 封：报价单 B（修订）", since: "8s" } },
  books,
};

/** 下次打开 (14:45): the weekly report went out at 14:23 and its PDF is done;
 * supplier C's check resumed once its site was allowed and is writing up; the
 * dinner is booked; the train comparison still waits on 12306. The answers ran
 * as held calls, not turns, so they come in as answers, not journal lines. */
export const later: Scene = {
  clock: laterClock,
  activity: {
    work: {
      mood: "working",
      turn: { reason: "资质核查做完了，在写结论给 Ann", stream: "任务 · 供应商 C 资质核查", sinceSec: 40 },
      call: { tool: "write_note", title: "写「供应商 C 资质核查」结论", sinceSec: 5 },
      next: { at: "15:00", why: "跟进供应商 C 的回信" },
      held: [{ stream: "邮件 · 行业周刊", by: "筛选" }],
      workers: 2,
      work: 0,
    },
    home: activity.home,
    life: {
      mood: "idle",
      next: { at: "18:30", why: "提醒：取干洗的衣服" },
      held: [],
      workers: 1,
      work: 1,
    },
  },
  turns: [
    { agent: "work", at: "14:44", reason: "资质核查做完了，在写结论给 Ann", outcome: "live", steps: 2, ms: 40000, result: "进行中" },
    ...turns.map((t) => (t.at === "14:19" && t.agent === "work" ? { ...t, outcome: "done" as const, ms: 71000, result: "答复了 Ann：报价表今天下班前给" } : t)),
  ],
  asks: asks.filter((a) => !answeredEarlier.some((x) => x.id === a.id)),
  answers: answeredEarlier,
  runs: taskRuns.map((t) =>
    t.id === "t2"
      ? { ...t, status: "live" as const, waitTo: "14:21", steps: [3, 4] as [number, number], note: "第 4 步：写核查结论" }
      : t.id === "t1"
        ? { ...t, steps: [3, 5] as [number, number], note: "第 4 步：对比付款周期与质保" }
        : t.id === "t7"
          ? { ...t, steps: [7, 9] as [number, number], note: "第 8 步：归档 11 月的燃气账单" }
          : t,
  ),
  background: background.filter((b) => b.agent === "life"),
  runCalls: {
    t1: { tool: "read_file", title: "打开附件 报价单-C.pdf", since: "12s" },
    t2: { tool: "write_note", title: "写「供应商 C 资质核查」结论", since: "5s" },
  },
  books: laterBooks,
};
