// Synthetic snapshots for design frames and tests: the protocol's shapes,
// invented content, a fixed clock (29 Dec, 14:20, local time). Nothing here
// is anyone's real data.
import { type ActionView, type BackupView, type BridgeView, type DiagnosticsView, type MemoryLine, type MemoryNote, type MemoryView, type MemoryWriter, type Message, type ModelsView, type MountView, type OwnValues, type TodoBy, type TodoView, type PackageView, type PartView, type PluginView, type ProjectView, PROTOCOL, type RuntimeView, SELF_NOTE, type UsageDay, type Snapshot, type TurnView } from "../../protocol/src/index.ts";

const at = (h: number, m: number, s = 0, day = 29) => new Date(2026, 11, day, h, m, s).getTime();
/** Days after the 29th, across the year end. */
const later = (days: number, h: number, m: number) => new Date(2026, 11, 29 + days, h, m).getTime();
const NOW = at(14, 20);

const can = (over: Partial<RuntimeView["can"]> = {}): RuntimeView["can"] => ({ install: false, login: false, logout: false, upgrade: false, ...over });
const none = (id: string, name: string): RuntimeView => ({ id, name, install: { state: "not_found" }, can: can({ install: true }) });
const claude: RuntimeView = {
  id: "claude",
  name: "Claude Code",
  install: { state: "available", version: "2.1.296" },
  auth: { state: "logged_in", email: "owner@example.com", plan: "max" },
  can: can({ login: true, logout: true, upgrade: true }),
  quota: {
    at: at(14, 12),
    limited: false,
    windows: [
      { id: "five_hour", label: "Current session", used: 0.34, resetsAt: at(16, 0), ms: 5 * 3_600_000 },
      { id: "seven_day", label: "Current week (all models)", used: 0.41, resetsAt: later(3, 9, 0), ms: 7 * 86_400_000 },
      { id: "model_scoped:Big", label: "Current week (Big)", used: 0.12, resetsAt: later(3, 9, 0), ms: 7 * 86_400_000, of: "Big" },
    ],
  },
};
const codex: RuntimeView = {
  id: "codex",
  name: "Codex",
  install: { state: "available", version: "0.162.1" },
  auth: { state: "logged_out" },
  update: { installed: "0.162.1", latest: "0.163.0" },
  can: can({ login: true, upgrade: true }),
};
const pi: RuntimeView = { id: "pi", name: "Pi", install: { state: "available", bundled: true }, can: can() };
const opencode: RuntimeView = {
  ...none("opencode", "OpenCode"),
  lines: [
    { line: "v1", description: "OpenCode 1: the opencode-ai 1.x releases" },
    { line: "v2", description: "OpenCode 2: the @opencode/cli 2.x releases" },
  ],
};

/** Days up to the 29th: thousands of tokens the agent and its workers read anew. */
const spent = (own: number[], workers: number[]): UsageDay[] =>
  own.flatMap((k, i) => {
    const d = new Date(2026, 11, 29 - (own.length - 1 - i));
    const count = (n: number) => ({ input: n * 1000, output: n * 130, cached: n * 9000 });
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return k + workers[i]! ? [{ day, own: count(k), workers: count(workers[i]!), turns: Math.ceil(k / 9) }] : [];
  });

const off = (agent: string, bridge: BridgeView["bridge"]): BridgeView => ({ agent, bridge, state: "none", linked: false });

/** An installed plugin, with everything one can have. */
function fieldNotes(): PackageView {
  return {
    id: "field-notes",
    name: "field-notes",
    version: "1.2.0",
    description: "野外笔记：记一条、按地方找、周末归成一篇",
    at: at(18, 22, 0, 26),
    from: "/home/owner/plugins/field-notes",
    servers: [
      { name: "web", kind: "url", at: "https://mcp.example.com/field-notes" },
      { name: "local", kind: "command", at: "node ./server.js --store ${PLUGIN_DATA}" },
    ],
    skills: ["sorting", "summary"],
    instructions: true,
    needs: ["FIELD_KEY"],
    settings: [{ name: "FIELD_KEY", kind: "secret", required: true }],
    problems: [],
  };
}

/** One with code of its own and settings its code lists the options of. `trusted`: its code was approved. */
export function codePlugin(trusted = false): PackageView {
  return {
    id: "lody",
    name: "lody",
    version: "0.1.0",
    description: "Hand work to Lody sessions on your computers and go on: the agent is told when a session is done, with its reply.",
    at: at(20, 11, 0, 27),
    from: "https://plugins.example.com/index.json",
    servers: [],
    skills: [],
    instructions: true,
    needs: [],
    settings: [
      { name: "LODY_WORKSPACE", label: "Lody workspace", description: "Where sessions are started and watched.", kind: "choice", required: true, options: "code" },
      { name: "LODY_MACHINE", label: "Default computer", description: "Where a session runs when the agent names none.", kind: "choice", options: "code" },
    ],
    code: { entry: "daemon/index.ts", hash: "9d2c41f07ab35e8816c0de5f4b7a2913e6f08d4c5b1a7e3f29c60b8d4e1f7a52", files: ["INSTRUCTIONS.md", "daemon/cli.ts", "daemon/index.ts", "daemon/watch.ts", "plugin.json"], ...(trusted ? { trusted: { by: "owner", at: at(20, 12, 0, 27) } } : {}) },
    problems: [],
  };
}
function part(over: Partial<PartView>): PartView {
  return { agent: "work", plugin: "field-notes", id: "server:web", kind: "mcp", state: "ready", since: at(14, 2), ...over };
}

/** An agent's own project: its notes. */
const home = (id: string, name: string, more: MountView[] = []): ProjectView => ({ id: `home:${id}`, kind: "home", name, agents: [id], open: true, mounts: [{ plugin: "memory", private: false, notes: 0, lines: 0, updatedAt: null, findings: 0 }, ...more] });
/** `who` does it: the owner, or an agent by its id. */
const todo = (id: string, text: string, who: string, when: number, over: Partial<TodoView> = {}): TodoView => ({ id, text, ...(who === "owner" ? { by: "owner" } : { by: "agent", agent: who }), at: when, version: 1, ...over });
const todos = (...items: TodoView[]): MountView => ({ plugin: "todo", private: false, items, more: 0 });
/** What hangs on the project about the owner is private, until they say otherwise. */
const ownerOnly = (all: MountView[]): MountView[] => all.map((m) => ({ ...m, private: true }));
const on = (...projects: string[]) => projects.map((project) => ({ project, private: false }));

export const usual: Snapshot = {
  protocol: PROTOCOL,
  now: NOW,
  owner: { id: "owner", name: "我" },
  settings: { notify: true, approvals: "ask", keepRemoved: 7 },
  setAt: {},
  pushTargets: [],
  host: { versions: { daemon: "1.0.0", kit: "0.8.3", oar: "0.159.1" }, startedAt: at(8, 2), home: "/home/owner/.pa-home", timeZone: "Asia/Shanghai", service: { kind: "systemd", on: true } },
  agents: [
    {
      id: "work",
      name: "工作 PA",
      tone: "blue",
      runtime: "claude",
      model: "opus",
      effort: "xhigh",
      serviceTier: "fast",
      version: 1,
      state: "running",
      up: true,
      turn: { id: "u9", reason: "person", focus: ["feishu-ann"], startedAt: at(14, 19, 16), ending: false },
      calls: [{ id: "c1", tool: "read_mail", title: "读取「项目往来」第 15 封", startedAt: at(14, 19, 52) }],
      next: null,
      held: [{ stream: "邮件 · 行业周刊", by: "screen_later" }],
      background: null,
      workers: 2,
      apart: [{ contact: "Ann", state: "open", since: at(14, 2) }],
      projects: [],
    },
    {
      id: "life",
      name: "生活 PA",
      tone: "green",
      runtime: "claude",
      version: 1,
      state: "running",
      up: true,
      turn: null,
      calls: [],
      next: { reason: "follow_up", at: at(18, 0) },
      held: [],
      background: { name: "比较周末去杭州的高铁车次", startedAt: at(14, 12) },
      workers: 1,
      apart: [],
      projects: ["p-move"],
    },
  ],
  projects: [
    { id: "owner", kind: "owner", name: "我", agents: ["work", "life"], open: true, mounts: ownerOnly([{ plugin: "memory", private: false, notes: 1, lines: 3, updatedAt: at(9, 40), findings: 0 }, todos(todo("t-fee", "交物业费", "owner", at(9, 10)), todo("t-suit", "西装送去干洗，周五要穿", "owner", at(18, 40, 0, 28), { from: "life" }), todo("t-rail", "看看高铁会员怎么换", "life", at(9, 12)), todo("t-cake", "给小林订生日蛋糕", "owner", at(10, 0, 0, 27), { doneAt: at(20, 5, 0, 28), version: 2 }))]) },
    home("work", "工作 PA", [{ plugin: "server", private: false, agent: "work", name: "notes" }, { plugin: "server", private: false, agent: "work", name: "tracker" }, { plugin: "package", private: false, agent: "work", name: "field-notes" }]),
    home("life", "生活 PA", [{ plugin: "server", private: false, agent: "life", name: "maps" }, todos(todo("t-tidy", "把旧的行程笔记并成一份", "life", at(21, 0, 0, 28), { from: "life" }))]),
    { id: "p-move", kind: "project", name: "老房翻新", agents: ["life", "work"], open: true, mounts: [{ plugin: "memory", private: false, notes: 3, lines: 9, updatedAt: at(12, 20), findings: 0 }, todos(todo("t-tile", "定下瓷砖的颜色", "owner", at(12, 20), { from: "life" }), todo("t-visit", "约监理周四上午来验收", "life", at(12, 21), { from: "life" }), todo("t-quote", "再问一家橱柜的报价", "work", at(10, 30, 0, 28)), todo("t-size", "量厨房的尺寸", "work", at(9, 0, 0, 26), { from: "work", doneAt: at(16, 0, 0, 27), version: 2 }))], status: { text: "水电改完，等周四验收", at: at(12, 20) } },
    { id: "p-bids", kind: "project", name: "供应商年审", agents: ["work"], cwd: "~/work/bids", open: false, mounts: [{ plugin: "memory", private: false, notes: 0, lines: 0, updatedAt: null, findings: 0 }, { plugin: "server", private: true, agent: "work", name: "tracker" }] },
    { id: "p-trip", kind: "project", name: "国庆去云南", agents: ["life"], open: false, archivedAt: at(20, 0, 0, 10), mounts: [{ plugin: "memory", private: false, notes: 2, lines: 6, updatedAt: at(19, 0, 0, 8), findings: 0 }], status: { text: "回来了，报销也交了", at: at(19, 0, 0, 8) } },
  ],
  removed: [],
  bridges: [
    { agent: "work", bridge: "telegram", state: "open", connection: { state: "connected", since: at(9, 12) }, account: { name: "工作 PA", username: "work_pa_example_bot" }, linked: true },
    off("work", "wechat"),
    off("work", "lark"),
    off("life", "telegram"),
    { agent: "life", bridge: "wechat", state: "open", connection: { state: "connected", since: at(8, 2) }, linked: true, unsent: { at: at(13, 5), why: "window_closed" } },
    off("life", "lark"),
  ],
  contacts: [
    { agent: "work", name: "Ann", description: "一起做供应商项目，报价和周会的事", kind: "person", identities: [{ bridge: "telegram", id: "telegram:100200300" }], note: "notes/c-Ann.md" },
    { agent: "work", name: "设计组助理", description: "设计组的 agent，约评审时间", kind: "agent", identities: [{ bridge: "telegram", id: "telegram:100200301" }], budget: { turns: 6, notice: 20, limit: 40, parked: false }, note: "notes/c-设计组助理.md" },
  ],
  strangers: [{ agent: "work", bridge: "telegram", id: "telegram:100200302", name: "周予", text: "你好，我是供应商 B 的周予，报价单改了一版，发给你可以吗？", at: at(13, 41), times: 2 }],
  groups: [
    { agent: "work", stream: "group:telegram:-1001001", bridge: "telegram", name: "设计评审", mode: "called", people: ["Ann", "郑工"], at: at(13, 20) },
    { agent: "work", stream: "group:telegram:-1001002:7", bridge: "telegram", name: "供应商对接", topic: true, mode: "self", people: ["李经理"], at: at(11, 40) },
  ],
  plugins: [
    { agent: "work", name: "notes", kind: "command", at: "npx -y @example/notes-server ~/Notes", values: ["NOTES_KEY"], ask: "writes", on: true, state: "ready", since: at(14, 2), tools: 12, mounts: on("home:work") },
    { agent: "work", name: "tracker", kind: "url", at: "https://mcp.example.com/tracker", values: [], ask: "always", on: true, state: "idle", since: at(13, 40), tools: 23, login: "done", mounts: [...on("home:work"), { project: "p-bids", private: true }] },
    { agent: "life", name: "maps", kind: "url", at: "https://mcp.example.com/maps", values: [], ask: "never", on: true, state: "ready", since: at(13, 50), tools: 4, mounts: on("home:life") },
  ],
  packages: [fieldNotes()],
  uses: [{ agent: "work", package: "field-notes", on: true, ask: "writes", mounts: on("home:work"), values: ["FIELD_KEY"] }],
  parts: [
    part({ id: "skill:sorting", kind: "skill", name: "sorting" }),
    part({ id: "skill:summary", kind: "skill", name: "summary" }),
    part({ id: "instructions", kind: "instructions" }),
    part({ id: "server:web", name: "web", state: "idle", tools: 9, login: "done", fetchable: true }),
    part({ id: "server:local", name: "local", tools: 3, trustable: true }),
  ],
  actions: 1,
  templates: [],
  devices: [],
  backup: { making: false, last: { at: at(9, 15, 0, 27), path: "/home/owner/.pa-home/backups/pa-home-20261227-011500.tar" } },
  usage: [
    { agent: "work", days: spent([120, 180, 95, 0, 12, 210, 160, 175, 240, 130, 0, 8, 260, 145], [300, 420, 80, 0, 0, 610, 380, 290, 720, 200, 0, 0, 540, 310]) },
    { agent: "life", days: spent([40, 25, 60, 80, 75, 20, 35, 44, 18, 52, 90, 66, 30, 41], [0, 0, 110, 0, 60, 0, 0, 0, 0, 0, 140, 0, 0, 25]) },
  ],
  runtimes: [claude, codex, pi, opencode, none("kimi", "Kimi Code"), none("qwen", "Qwen Code")],
  asks: [
    {
      agent: "work",
      stream: "chat",
      seq: 41,
      id: "k1",
      kind: "tool",
      title: "把第 52 周周报发到团队频道",
      options: [
        { id: "allow", label: "允许一次" },
        { id: "always", label: "以后都允许", lasting: true },
        { id: "deny", label: "拒绝" },
        { id: "stop", label: "拒绝并停下" },
      ],
      recommended: "allow",
      tool: "publish_post",
      apply: true,
      expiresAt: at(13, 50) + 86_400_000,
      at: at(13, 50),
      decision: { state: "open" },
    },
    {
      agent: "work",
      stream: "t2",
      seq: 7,
      id: "k2",
      kind: "worker",
      title: "官网的资质页要不要也读？它不在允许的网站里",
      options: [
        { id: "1", label: "读" },
        { id: "2", label: "不用，先写结论" },
      ],
      recommended: "1",
      task: { ref: "task:t2", title: "供应商 C 资质核查" },
      text: true,
      at: at(14, 14),
      decision: { state: "open" },
    },
    {
      agent: "life",
      stream: "chat",
      seq: 18,
      id: "k3",
      kind: "agent",
      title: "周六晚饭订哪家？",
      options: [
        { id: "1", label: "山茶小馆 19:00" },
        { id: "2", label: "旧时光 18:30" },
      ],
      recommended: "1",
      text: true,
      at: at(12, 40),
      decision: { state: "open" },
    },
    {
      agent: "life",
      stream: "chat",
      seq: 12,
      id: "k0",
      kind: "agent",
      title: "热水器维修约哪天？",
      options: [
        { id: "1", label: "周四上午" },
        { id: "2", label: "周五下午" },
      ],
      at: at(11, 2),
      decision: { state: "answered", choice: "1", by: "owner", at: at(12, 5) },
    },
    {
      agent: "work",
      stream: "chat",
      seq: 33,
      id: "k5",
      kind: "tool",
      title: "给供应商 C 发催促邮件",
      options: [
        { id: "allow", label: "允许一次" },
        { id: "always", label: "以后都允许", lasting: true },
        { id: "deny", label: "拒绝" },
        { id: "stop", label: "拒绝并停下" },
      ],
      tool: "send_mail",
      at: at(17, 12, 0, 28),
      decision: { state: "answered", choice: "stop", by: "owner", at: at(17, 20, 0, 28) },
    },
    {
      agent: "life",
      stream: "chat",
      seq: 9,
      id: "k6",
      kind: "tool",
      title: "替你付物业费 380 元",
      options: [
        { id: "allow", label: "允许一次" },
        { id: "deny", label: "拒绝" },
      ],
      tool: "pay_bill",
      at: at(9, 30, 0, 26),
      decision: { state: "answered", choice: "deny", by: "owner", at: at(9, 41, 0, 26) },
    },
  ],
  tasks: [
    {
      agent: "work",
      id: "t1",
      ref: "task:t1",
      title: "整理三家供应商的报价对比",
      status: "running",
      worker: "work-w1",
      startedAt: at(14, 8),
      lastAt: at(14, 18),
      last: "A 的条款已提取，正在读 B",
      profile: "研究",
      origin: "飞书 · Ann",
      project: "p-bids",
      plan: [
        { text: "找出「项目往来」里三家的报价邮件", state: "done" },
        { text: "提取供应商 A 的报价和条款", state: "done" },
        { text: "提取供应商 B 的报价和条款", state: "active" },
        { text: "对比付款周期与质保", state: "pending" },
        { text: "生成对比表发给你", state: "pending" },
      ],
      actions: [
        { at: at(14, 20, 11), tool: "read_mail", detail: "读取第 15 封：报价单 B（修订）", running: true },
        { at: at(14, 19, 52), tool: "read_mail", detail: "读取第 14 封：Re: 报价单 B" },
        { at: at(14, 19, 40), tool: "search_mail", detail: "搜索「报价 B」，找到 6 封" },
        { at: at(14, 17, 5), tool: "read_file", detail: "打开附件 报价单-A.pdf" },
        { at: at(14, 15, 30), tool: "note", detail: "记下：A 的付款周期 60 天" },
      ],
      lines: [
        { seq: 1, at: at(14, 8), kind: "brief", text: "把三家供应商的报价整理成一张表：单价、付款周期、质保。明天周会要用。", by: "work" },
        { seq: 3, at: at(14, 12), kind: "progress", text: "找到 A、B 两家的报价单，C 还没回信。", by: "work-w1" },
        { seq: 4, at: at(14, 14), kind: "instruction", text: "C 先不等了，表里标「待回复」。", by: "work" },
        { seq: 6, at: at(14, 18), kind: "progress", text: "A 的条款已提取，正在读 B。", by: "work-w1" },
      ],
    },
    {
      agent: "work",
      id: "t2",
      ref: "task:t2",
      title: "供应商 C 资质核查",
      status: "question",
      worker: "work-w2",
      startedAt: at(14, 8, 30),
      lastAt: at(14, 14),
      last: "在问：官网的资质页要不要也读",
      profile: "研究（只读）",
      origin: "飞书 · Ann",
      plan: [
        { text: "查 C 的工商登记", state: "done" },
        { text: "读 C 官网的资质页", state: "active" },
        { text: "核对证书和有效期", state: "pending" },
        { text: "写核查结论", state: "pending" },
      ],
      actions: [
        { at: at(14, 12, 40), tool: "search_web", detail: "搜索「供应商 C 工商登记」，找到 4 条" },
        { at: at(14, 10, 15), tool: "read_mail", detail: "读取转来的 C 的介绍邮件" },
      ],
      lines: [
        { seq: 1, at: at(14, 8, 30), kind: "brief", text: "核查供应商 C 的资质：营业执照、ISO 证书和有效期。只读，不要联系对方。", by: "work" },
        { seq: 4, at: at(14, 12), kind: "progress", text: "工商登记正常，成立 6 年。资质证书在对方官网上。", by: "work-w2" },
        { seq: 7, at: at(14, 14), kind: "question", text: "官网的资质页要不要也读？它不在允许的网站里", by: "work-w2" },
      ],
    },
    {
      agent: "life",
      id: "t7",
      ref: "task:t7",
      title: "把 2025 年的账单归档",
      status: "running",
      worker: "life-w1",
      startedAt: at(11, 40),
      lastAt: at(14, 16),
      profile: "整理",
      origin: "微信 · 你",
      plan: Array.from({ length: 9 }, (_, i) => ({ text: `归档 ${i + 3} 月的账单`, state: i < 6 ? ("done" as const) : i === 6 ? ("active" as const) : ("pending" as const) })),
      actions: [{ at: at(14, 16), tool: "move_file", detail: "移动 水电-10月.pdf 到 2025/10", running: true }],
      lines: [{ seq: 1, at: at(11, 40), kind: "brief", text: "把 2025 年的账单按月归档到「账单/2025」。", by: "life" }],
    },
    {
      agent: "work",
      id: "t3",
      ref: "task:t3",
      title: "把会议纪要发给 Ann",
      status: "done",
      worker: "work-w0",
      startedAt: at(10, 1),
      lastAt: at(10, 5),
      last: "纪要.md 已发到 Ann 邮箱，列了 4 条待办",
      profile: "写作",
      origin: "飞书 · 设计评审",
      plan: [
        { text: "读会议记录", state: "done" },
        { text: "整理成纪要", state: "done" },
        { text: "发到 Ann 邮箱", state: "done" },
      ],
      actions: [{ at: at(10, 5), tool: "send_mail", detail: "发给 Ann：设计评审纪要" }],
      lines: [
        { seq: 1, at: at(10, 1), kind: "brief", text: "把设计评审整理成纪要发给 Ann，待办写清谁负责。", by: "work" },
        { seq: 3, at: at(10, 5), kind: "done", text: "纪要.md 已发到 Ann 邮箱，列了 4 条待办。", by: "work-w0" },
      ],
    },
    {
      agent: "life",
      id: "t5",
      ref: "task:t5",
      title: "整理 11 月的发票",
      status: "failed",
      worker: "life-w0",
      startedAt: at(9, 30),
      lastAt: at(9, 41),
      last: "邮箱里少了 3 张发票，停在第 3 步",
      profile: "整理",
      origin: "微信 · 你",
      plan: [
        { text: "搜出 11 月的发票邮件", state: "done" },
        { text: "下载附件", state: "done" },
        { text: "按类别归档", state: "active" },
        { text: "汇总金额", state: "pending" },
      ],
      actions: [{ at: at(9, 41), tool: "search_mail", detail: "搜索「发票 11月」，少了 3 封", failed: true }],
      lines: [
        { seq: 1, at: at(9, 30), kind: "brief", text: "把 11 月的发票整理好，汇总金额。", by: "life" },
        { seq: 4, at: at(9, 41), kind: "failed", text: "邮箱里少了 3 张发票，停在第 3 步。", by: "life-w0" },
      ],
    },
  ],
  turns: [
    { agent: "work", id: "u9", reason: "person", focus: ["feishu-ann"], startedAt: at(14, 19, 16), read: [{ stream: "feishu-ann", from: 21, to: 21 }], posted: [], steps: [{ kind: "tool", tool: "read_message", outcome: "ok", summary: "读 Ann 的消息", ms: 300 }] },
    {
      agent: "work",
      id: "u8",
      reason: "person",
      focus: ["feishu-ann"],
      startedAt: at(14, 7, 52),
      endedAt: at(14, 8, 13),
      outcome: "completed",
      ms: 21000,
      firstOutputMs: 2400,
      read: [{ stream: "feishu-ann", from: 18, to: 19 }],
      posted: [{ stream: "feishu-ann", seq: 20, text: "好，今天下班前给你" }],
      tokens: 18000,
      steps: [
        { kind: "tool", tool: "read_message", outcome: "ok", summary: "读 Ann 的消息", ms: 210 },
        { kind: "tool", tool: "memory_search", outcome: "ok", summary: "查「供应商」，找到 3 条", ms: 640 },
        { kind: "tool", tool: "task_start", outcome: "ok", summary: "开任务：整理三家供应商的报价对比", ms: 120 },
        { kind: "tool", tool: "task_start", outcome: "ok", summary: "开任务：供应商 C 资质核查", ms: 110 },
        { kind: "tool", tool: "message_post", outcome: "ok", summary: "回 Ann：今天下班前给你", ms: 400 },
      ],
    },
    {
      agent: "work",
      id: "u7",
      reason: "auto",
      focus: ["chat"],
      startedAt: at(13, 50),
      endedAt: at(13, 50, 38),
      outcome: "completed",
      ms: 38000,
      firstOutputMs: 5200,
      read: [],
      posted: [{ stream: "chat", seq: 40, text: "第 52 周周报写好了，发到团队频道前要你点头" }],
      tokens: 24000,
      steps: [
        { kind: "tool", tool: "write_file", outcome: "ok", summary: "写好第 52 周周报", ms: 9000 },
        { kind: "tool", tool: "publish_post", outcome: "held", summary: "发第 52 周周报", ms: 40 },
      ],
    },
    {
      agent: "life",
      id: "l4",
      reason: "person",
      focus: ["chat"],
      startedAt: at(12, 40),
      endedAt: at(12, 40, 12),
      outcome: "completed",
      ms: 12000,
      firstOutputMs: 1800,
      read: [{ stream: "chat", from: 8, to: 8 }],
      posted: [{ stream: "chat", seq: 9, text: "周六晚饭订哪家？", ask: true }],
      tokens: 7000,
      steps: [{ kind: "tool", tool: "ask_person", outcome: "ok", summary: "问你周六晚饭订哪家", ms: 200 }],
    },
    {
      agent: "life",
      id: "l3",
      reason: "person",
      focus: ["chat"],
      startedAt: at(12, 5),
      endedAt: at(12, 5, 6),
      outcome: "completed",
      ms: 6000,
      firstOutputMs: 1500,
      read: [{ stream: "chat", from: 5, to: 5 }],
      posted: [{ stream: "chat", seq: 6, text: "约了周四上午修热水器" }],
      tokens: 3000,
      steps: [{ kind: "tool", tool: "message_post", outcome: "ok", summary: "约了周四上午修热水器", ms: 300 }],
    },
    { agent: "work", id: "u6b", reason: "person", focus: ["chat"], startedAt: at(10, 20, 6), endedAt: at(10, 20, 41), outcome: "completed", ms: 35000, firstOutputMs: 2200, tokens: 16000, read: [{ stream: "chat", from: 36, to: 36 }], posted: [{ stream: "chat", seq: 37, text: "收好了，和 A 的放在一起" }], steps: [{ kind: "tool", tool: "save_file", outcome: "ok", summary: "把报价单-B 放进供应商目录", ms: 900 }] },
    { agent: "work", id: "u6", reason: "person", focus: ["chat"], startedAt: at(10, 0, 30), endedAt: at(10, 1), outcome: "completed", ms: 29000, firstOutputMs: 3100, read: [{ stream: "chat", from: 30, to: 30 }], posted: [{ stream: "chat", seq: 31, text: "好，交给一个 worker 去做，做完告诉你" }], tokens: 21000, steps: [{ kind: "tool", tool: "task_start", outcome: "ok", summary: "开任务：把会议纪要发给 Ann", ms: 100 }] },
    { agent: "life", id: "l2", reason: "person", focus: ["landlord"], startedAt: at(8, 10), endedAt: at(8, 10, 2), outcome: "failed", failure: "额度用完", errorShape: "failed: 额度用完", ms: 2000, read: [{ stream: "landlord", from: 3, to: 3 }], posted: [], steps: [] },
  ],
  reminders: [
    { agent: "work", id: "r1", at: at(15, 0), text: "跟进供应商 C 的回信", stream: "chat", project: "p-bids" },
    { agent: "life", id: "r2", at: at(18, 30), text: "取干洗的衣服", stream: "chat" },
    { agent: "work", id: "r3", at: later(1, 9, 0), text: "周会：带上报价对比", stream: "chat" },
    { agent: "life", id: "r4", at: later(4, 20, 0), text: "给妈妈打电话", stream: "chat", project: "owner" },
  ],
  rules: [
    { agent: "work", id: "rule-brief", title: "早上说今天的会", do: "看一眼今天的日历，把会和要准备的东西说给我", when: { kind: "daily", at: "08:30", weekdays: [1, 2, 3, 4, 5] }, fired: 12, lastAt: at(8, 30), nextAt: later(1, 8, 30), state: "on", createdAt: later(-20, 9, 0) },
    { agent: "work", id: "rule-meeting", title: "会前提醒", do: "会开始前提醒我，附上上次的纪要", when: { kind: "before", plugin: "calendar", event: "meeting", minutes: 15 }, remind: true, fired: 3, lastAt: at(9, 45), nextAt: at(15, 45), state: "on", project: "p-bids", createdAt: later(-6, 10, 0) },
    { agent: "life", id: "rule-landlord", title: "房东来信", do: "房东来信就把要点和要我做的事告诉我", when: { kind: "event", plugin: "mail", event: "mail" }, match: [{ path: "from", op: "contains", value: "landlord" }], fired: 1, lastAt: later(-2, 19, 0), state: "off", createdAt: later(-9, 21, 0) },
  ],
  attention: [
    {
      agent: "work",
      on: true,
      level: "normal",
      concerns: [
        { id: "c-bids", label: "供应商报价", about: "报价、改价、截止时间", by: "owner" },
        { id: "c-ann", label: "Ann 等着的事", by: "agent" },
      ],
      sources: [
        { kind: "group", stream: "group:telegram:-1001002:7", by: "owner" },
        { kind: "contact", contact: "设计组助理", by: "agent" },
      ],
      recent: [
        { at: at(14, 0), look: "round", outcome: "skipped" },
        { at: at(13, 52), source: { kind: "group", stream: "group:telegram:-1001002:7" }, outcome: "woke", concern: "c-bids", urgency: "today" },
        { at: at(11, 41), source: { kind: "group", stream: "group:telegram:-1001002:7" }, outcome: "skipped" },
        { at: at(9, 5), source: { kind: "contact", contact: "设计组助理" }, outcome: "skipped" },
      ],
      next: [
        { at: at(15, 30), look: "watch", about: "供应商下午说会回报价，没回就提醒 Ann" },
        { at: at(16, 0), look: "round", about: "A look over how the owner's day stands." },
      ],
    },
    { agent: "life", on: false, level: "quiet", concerns: [], sources: [], recent: [], next: [] },
  ],
  judge: { provider: "openrouter", model: "jev-latest" },
  streams: [
    { agent: "work", id: "chat", kind: "chat", unread: 0, waiting: false, latest: { text: "好，今天下班前给你", at: at(14, 8, 13), author: "work" } },
    { agent: "work", id: "feishu-ann", kind: "dm", title: "飞书 · Ann", unread: 1, waiting: true, latest: { text: "报价表今天能给吗？", at: at(14, 19, 10), author: "ann" } },
    { agent: "work", id: "design-review", kind: "group", title: "飞书 · 设计评审", unread: 0, waiting: false, latest: { text: "纪要收到了", at: at(10, 20), author: "ann" } },
    { agent: "life", id: "landlord", kind: "dm", title: "Telegram · 房东的助手", unread: 0, waiting: false, latest: { text: "热水器周四上午可以", at: at(12, 4), author: "landlord-bot" } },
    { agent: "life", id: "chat", kind: "chat", unread: 0, waiting: false, latest: { text: "周六晚饭订哪家？", at: at(12, 40, 10), author: "life" } },
  ],
  grants: [
    { agent: "work", principal: "work/crew/research", what: "tool:web_fetch", tool: "web_fetch", worker: "research", by: "owner", at: at(16, 2, 0, 26), ask: { stream: "t0", seq: 4, title: "读供应商 A 的官网报价页" } },
    { agent: "work", principal: "work", what: "tool:calendar_write", tool: "calendar_write", by: "owner", at: at(9, 15, 0, 20), ask: { stream: "chat", seq: 3, title: "把周会挪到周三上午" } },
    { agent: "work", principal: "work", what: "tool:send_message", tool: "send_message", by: "owner", at: at(10, 2, 0, 18), ask: { stream: "feishu-ann", seq: 12, title: "回 Ann：报价表下午给你" } },
    { agent: "work", principal: "work", what: "tool:tracker__add_row@p-bids", tool: "tracker__add_row", project: "p-bids", by: "owner", at: at(11, 5, 0, 17), ask: { stream: "chat", seq: 9, title: "记下供应商 B 的资质" } },
    { agent: "life", principal: "life", what: "runtime:Bash", runtime: "Bash" },
  ],
  memory: [
    { agent: "work", notes: 4, lines: 13, updatedAt: at(14, 7), findings: 3 },
    { agent: "life", notes: 1, lines: 5, updatedAt: at(11, 30), findings: 1 },
  ],
};

export const messages: Record<string, Message[]> = {
  "work/chat": [
    { seq: 30, at: at(9, 58), author: "owner", person: true, text: "设计评审的纪要整理一下发给 Ann" },
    { seq: 31, at: at(10, 1), author: "work", person: false, text: "好，交给一个 worker 去做，做完告诉你" },
    { seq: 35, at: at(10, 5, 30), author: "work", person: false, text: "纪要发给 Ann 了，列了 4 条待办" },
    { seq: 36, at: at(10, 20), author: "owner", person: true, text: "这份也归到供应商那边", via: "telegram", files: ["报价单-B.pdf"] },
    { seq: 37, at: at(10, 20, 40), author: "work", person: false, text: "收好了，和 A 的放在一起" },
    { seq: 38, at: at(10, 21, 10), author: "work", person: false, text: "顺手对了一下三家的报价：\n\n- **A**：12.4 万，含税\n- **B**：11.8 万，交期 6 周\n- **C**：还没回\n\n建议先跟 B 谈交期。" },
    { seq: 39, at: at(10, 30), author: "approvals", person: false, text: "你允许的 用 Add a row 已经执行了", result: '{"ok":true,"row":{"id":"r_0001","title":"报价对比","cells":["A","B","C"]}}' },
    { seq: 40, at: at(13, 50, 30), author: "work", person: false, text: "第 52 周周报写好了，发到团队频道前要你点头" },
  ],
  "work/feishu-ann": [
    { seq: 18, at: at(13, 58), author: "Ann", person: true, text: "周会的纪要收到了，谢谢", via: "lark" },
    { seq: 19, at: at(13, 59, 20), author: "Ann", person: true, text: "供应商 B 的报价表你那边有吗？", via: "lark" },
    { seq: 20, at: at(14, 8, 13), author: "work", person: false, text: "好，今天下班前给你" },
    { seq: 21, at: at(14, 19, 10), author: "Ann", person: true, text: "报价表今天能给吗？", via: "lark" },
  ],
  "work/design-review": [
    { seq: 4, at: at(10, 2), author: "Ann", person: true, text: "周四的评审挪到下午三点，大家看下时间", via: "lark" },
    { seq: 5, at: at(10, 4), author: "周予", person: true, text: "可以", via: "lark" },
    { seq: 6, at: at(10, 5), author: "设计组助理", person: false, text: "已更新日历，会议室换成 4F 小会议室。", via: "lark" },
    { seq: 7, at: at(10, 18), author: "work", person: false, text: "我这边也可以。纪要模板放在共享盘「评审」里了。", files: ["评审纪要模板.docx"] },
    { seq: 8, at: at(10, 20), author: "Ann", person: true, text: "纪要收到了", via: "lark" },
  ],
};

/** The daemon just started: no turns, tasks or asks yet. */
export const fresh: Snapshot = {
  ...usual,
  agents: usual.agents.map((a) => ({ ...a, turn: null, calls: [], next: null, held: [], background: null, workers: 0, apart: [], projects: [] })),
  projects: usual.projects.filter((p) => p.kind !== "project").map((p) => ({ ...p, mounts: [{ plugin: "memory", private: p.kind === "owner", notes: 0, lines: 0, updatedAt: null, findings: 0 }] })),
  removed: [],
  backup: { making: false },
  bridges: usual.bridges.map((b) => off(b.agent, b.bridge)),
  contacts: [],
  strangers: [],
  groups: [],
  plugins: [],
  packages: [],
  uses: [],
  parts: [],
  usage: [],
  asks: [],
  tasks: [],
  turns: [],
  reminders: [],
  rules: [],
  attention: [],
  judge: undefined,
  streams: usual.streams.filter((s) => s.id === "chat").map((s) => ({ ...s, latest: undefined })),
  memory: usual.memory.map((m) => ({ ...m, notes: 0, lines: 0, updatedAt: null, findings: 0 })),
  grants: [],
};

function fresh0(): Snapshot {
  return { ...fresh, agents: [], projects: fresh.projects.filter((p) => p.kind === "owner").map((p) => ({ ...p, agents: [] })), streams: [], memory: [] };
}

const running = (job: Partial<RuntimeView["job"]> & { kind: "install" | "login" | "upgrade" | "logout" }): RuntimeView["job"] => ({ state: "running", startedAt: at(14, 19), ...job });

/** Runtimes with things going on: one installing, one signing in with a code, one that asks for a key. */
/** No messenger yet, and nobody known. */
export const contactsNone: Snapshot = { ...usual, bridges: usual.bridges.map((b) => off(b.agent, b.bridge)), contacts: [], strangers: [], groups: [] };

/** One bot that does not know its owner yet, one code to scan. */
export const contactsLinking: Snapshot = {
  ...contactsNone,
  bridges: [
    { agent: "work", bridge: "telegram", state: "open", account: { name: "工作 PA", username: "work_pa_example_bot" }, linked: false, link: "https://t.me/work_pa_example_bot?start=synthetic-code-0001" },
    { ...off("work", "wechat"), login: { state: "waiting", qr: "https://example.com/wechat/synthetic-code-0002", code: null, problem: null } },
    off("life", "telegram"),
    { agent: "work", bridge: "lark", state: "open", connection: { state: "connected", since: at(9, 30) }, account: { name: "工作 PA", region: "feishu" }, linked: false, link: "https://applink.feishu.cn/client/bot/open?appId=cli_0000000000000001", code: "pa-synthetic0005", setup: "https://open.feishu.cn/page/launcher?clientID=cli_0000000000000001&addons=synthetic" },
    { ...off("life", "wechat"), login: { state: "scanned", qr: "https://example.com/wechat/synthetic-code-0003", code: "wrong", problem: null } },
    off("life", "lark"),
  ],
};

/** Everything that can be wrong with a messenger, and two agents that talked too long. */
export const contactsWrong: Snapshot = {
  ...usual,
  bridges: [
    { agent: "work", bridge: "telegram", state: "expired", account: { name: "工作 PA", username: "work_pa_example_bot" }, linked: true, unsent: { at: at(13, 5), why: "disconnected" } },
    { ...off("work", "wechat"), login: { state: "expired", qr: "https://example.com/wechat/synthetic-code-0004", code: null, problem: null } },
    { agent: "life", bridge: "telegram", state: "open", connection: { state: "down", since: at(14, 19, 40), downSince: at(14, 2), failures: 19, error: "Telegram answered getUpdates with HTTP 502 and no JSON", retryAt: at(14, 20, 40) }, account: { username: "life_pa_example_bot" }, linked: true, unsent: { at: at(14, 3), why: "unavailable" } },
    { agent: "work", bridge: "lark", state: "expired", account: { name: "工作 PA", region: "feishu" }, linked: true },
    { agent: "life", bridge: "wechat", state: "expired", linked: true },
    { agent: "life", bridge: "lark", state: "open", connection: { state: "connected", since: at(8, 0) }, account: { name: "生活 PA", region: "feishu" }, linked: true, setup: "https://open.feishu.cn/page/launcher?clientID=cli_0000000000000002&addons=synthetic", unsent: { at: at(16, 48), why: "refused", said: "Feishu answered POST /open-apis/im/v1/messages with 99991672 Access denied. One of the following scopes is required: [im:message:send, im:message, im:message:send_as_bot]." } },
  ],
  contacts: usual.contacts.map((c) => (c.budget ? { ...c, budget: { ...c.budget, turns: 40, parked: true } } : c)),
};

/** Conversations with others, in every state, on a runtime that keeps its own tools there. */
export const apartWrong: Snapshot = {
  ...usual,
  agents: usual.agents.map((a) =>
    a.id === "work"
      ? {
          ...a,
          runtime: "codex",
          turn: null,
          calls: [],
          apart: [
            { contact: "Ann", state: "open" as const, since: at(14, 2), busy: true as const, unlimited: true as const },
            { group: "contact:telegram:-100200303", name: "Ann、周予", state: "failed" as const, since: at(14, 15), error: "codex exited with code 1", retryAt: at(14, 23), unlimited: true as const },
            { contact: "设计组助理", state: "waiting" as const, since: at(14, 19) },
            { contact: "周予", state: "open" as const, since: at(13, 48), unlimited: true as const },
          ],
        }
      : a,
  ),
};

/** Turns that went wrong the same way again and again, one its process left in the middle, and a runtime that says what it costs. */
export const journalWrong: Snapshot = {
  ...usual,
  agents: usual.agents.map((a) => (a.id === "life" ? { ...a, runtime: "pi" } : a)),
  turns: ([
    ...[at(14, 11), at(13, 32), at(11, 2)].map((startedAt, i): TurnView => ({
      agent: "life",
      id: `l${9 - i}`,
      reason: i ? "auto" : "retry",
      focus: ["landlord"],
      startedAt,
      endedAt: startedAt + 31_000,
      outcome: "failed",
      failure: `connect ETIMEDOUT 192.0.2.${10 + i}:443`,
      errorShape: "failed: connect ETIMEDOUT <n>",
      ms: 31000,
      read: [{ stream: "landlord", from: 4, to: 4 }],
      posted: [],
      steps: [],
    })),
    { agent: "work", id: "u8b", reason: "person", focus: ["chat"], startedAt: at(12, 58), abandoned: true, firstOutputMs: 1900, read: [{ stream: "chat", from: 38, to: 39 }], posted: [], steps: [{ kind: "tool", tool: "read_file", outcome: "ok", summary: "读供应商 B 的合同", ms: 700 }] },
    ...usual.turns.map((t) => (t.agent === "life" && t.outcome === "completed" ? { ...t, cost: (t.tokens ?? 0) / 220_000 } : t)),
  ] satisfies TurnView[]).sort((a, b) => b.startedAt - a.startedAt),
  usage: usual.usage.map((u) => (u.agent === "life" ? { ...u, days: u.days.map((d) => ({ ...d, cost: (d.own.input + d.workers.input) / 280_000 })) } : u)),
};

/** One account whose week will not last, and one that is used up; a read that failed. */
export const quotaShort: Snapshot = {
  ...usual,
  agents: usual.agents.map((a) => (a.id === "life" ? { ...a, runtime: "codex" } : a)),
  runtimes: usual.runtimes.map((r) =>
    r.id === "claude"
      ? { ...r, quota: { at: at(14, 12), limited: false, windows: [{ id: "five_hour", label: "Current session", used: 0.34, resetsAt: at(16, 0), ms: 5 * 3_600_000 }, { id: "seven_day", label: "Current week (all models)", used: 0.86, resetsAt: later(3, 9, 0), ms: 7 * 86_400_000 }] } }
      : r.id === "codex"
        ? { ...r, quota: { at: at(11, 40), limited: true, windows: [{ id: "codex:primary", label: "Codex · 30 days", used: 1, resetsAt: later(6, 20, 0), ms: 30 * 86_400_000 }], credits: { available: false, balance: "0" }, problem: "failed" } }
        : r,
  ),
};

const plugin = (over: Partial<PluginView>): PluginView => ({ agent: "work", name: "notes", kind: "command", at: "npx -y @example/notes-server ~/Notes", values: [], ask: "writes", on: true, state: "ready", since: at(14, 2), mounts: on(`home:${over.agent ?? "work"}`), ...over });

/** Every way a server can stand that asks something of the owner, or will not work. */
export const pluginsWrong: Snapshot = {
  ...usual,
  plugins: [
    plugin({ state: "failed", detail: "MCP error -32000: Connection closed\nError: cannot open ~/Notes: no such directory", since: at(14, 5) }),
    plugin({ name: "tracker", kind: "url", at: "https://mcp.example.com/tracker", state: "needs_login", login: "none", signIn: { url: "https://example.com/authorize?state=synthetic-1", expiresAt: at(14, 29) } }),
    plugin({ name: "calendar", kind: "url", at: "https://mcp.example.com/calendar", state: "needs_login", login: "none" }),
    plugin({ name: "ledger", state: "failed", late: true, at: "uvx ledger-server" }),
    plugin({ agent: "life", name: "home", state: "needs_setup", values: ["HOME_TOKEN"], missing: ["HOME_TOKEN"], at: "npx -y @example/home-server" }),
    plugin({ agent: "life", name: "photos", state: "starting", at: "npx -y @example/photos-server" }),
    plugin({ agent: "life", name: "music", state: "off", on: false, at: "npx -y @example/music-server" }),
    plugin({ agent: "life", name: "maps", kind: "url", at: "https://mcp.example.com/maps", state: "disconnected", tools: 4, ask: "never", unusable: ["save_place", "list_places"] }),
    plugin({ agent: "life", name: "recipes", state: "idle", tools: 6, at: "npx -y @example/recipes-server", mounts: on("p-trip") }),
    plugin({ agent: "work", name: "ledger-old", state: "idle", tools: 3, at: "uvx old-ledger-server", mounts: on("p-bids") }),
  ],
  packages: [
    { ...fieldNotes(), problems: [{ id: "hooks", kind: "hooks", state: "unsupported", reason: "unsupported" }, { id: "server:old", kind: "mcp", name: "old", state: "failed", reason: "transport_unsupported", detail: "mcp.json: old: transport sse is not supported" }] },
    { id: "reading-list", name: "reading-list", at: at(20, 10, 0, 27), from: "/home/owner/plugins/reading-list", servers: [], skills: ["reading"], needs: [], settings: [], problems: [] },
    codePlugin(),
  ],
  uses: [
    { agent: "work", package: "field-notes", on: true, ask: "writes", mounts: on("home:work"), values: ["FIELD_KEY"] },
    { agent: "life", package: "field-notes", on: true, ask: "always", mounts: on("home:life"), values: [] },
    { agent: "life", package: "lost-plugin", on: true, ask: "writes", mounts: on("home:life"), values: [], problem: "gone" },
    { agent: "life", package: "reading-list", on: false, ask: "writes", mounts: on("home:life"), values: [] },
    { agent: "work", package: "lody", on: true, ask: "writes", mounts: on("home:work"), values: [] },
  ],
  parts: [
    part({ plugin: "lody", id: "instructions", kind: "instructions" }),
    part({ id: "skill:sorting", kind: "skill", name: "sorting" }),
    part({ id: "instructions", kind: "instructions" }),
    part({ id: "server:web", name: "web", state: "needs_login", login: "none" }),
    part({ id: "server:local", name: "local", state: "needs_approval", trustable: true }),
    part({ agent: "life", id: "skill:sorting", kind: "skill", name: "sorting" }),
    part({ agent: "life", id: "server:web", name: "web", state: "needs_setup", missing: ["FIELD_KEY"] }),
    part({ agent: "life", id: "server:local", name: "local", state: "failed", trustable: true, retryAt: at(14, 25), detail: "MCP error -32000: Connection closed\nError: the ledger is in use" }),
  ],
};

/** What some plugins are given on 供应商年审 alone. */
const given = (tracker: OwnValues["own"], field: OwnValues["own"], parts: PartView[]): Snapshot => {
  const at = (own: OwnValues["own"]) => [...on("home:work"), { project: "p-bids", private: true, own }];
  return {
    ...usual,
    projects: usual.projects.map((p) => (p.id === "p-bids" ? { ...p, mounts: [...p.mounts.filter((m) => m.plugin === "memory"), { plugin: "server", private: true, agent: "work", name: "tracker", own: tracker }, { plugin: "package", private: true, agent: "work", name: "field-notes", own: field }] } : p)),
    plugins: [plugin({ private: true }), plugin({ name: "tracker", kind: "url", at: "https://mcp.example.com/tracker", tools: 7, values: ["X-Key", "X-Team"], mounts: at(tracker) })],
    packages: [{ ...fieldNotes(), private: true }],
    uses: [{ agent: "work", package: "field-notes", on: true, ask: "writes", mounts: at(field), values: ["FIELD_KEY"] }],
    parts: [part({ name: "web", tools: 3 }), ...parts],
  };
};
export const ownValues = given({ names: ["x-key"], state: "ready" }, undefined, []);
/** They do not do, or have to be given again. */
export const ownValuesWrong = given({ names: ["X-Key"], state: "failed", detail: "HTTP 403: this key is of another team" }, { names: ["FIELD_KEY"] }, [part({ id: "server:local@p-bids", name: "local", project: "p-bids", state: "needs_approval", trustable: true })]);
export const ownValuesLost = given({ names: ["X-Key"], lost: true }, undefined, []);

export const runtimesBusy: Snapshot = {
  ...usual,
  runtimes: [
    claude,
    { ...codex, job: running({ kind: "login", url: "https://example.com/device", code: "ABCD-1234" }) },
    { ...none("kimi", "Kimi Code"), job: running({ kind: "install", step: { index: 1, of: 3, label: "Download Kimi Code", done: 42, total: 100 } }) },
    { ...claude, id: "grok", name: "Grok Build", auth: { state: "logged_out" }, can: can({ login: true }), job: running({ kind: "login", ask: { id: 3, kind: "secret", message: "Paste your API key" } }) },
  ],
};

/** Runtimes with things wrong: too old, an install that failed, one signed out that only signs in by itself. */
export const runtimesWrong: Snapshot = {
  ...usual,
  agents: usual.agents.map((a) => (a.id === "life" ? { ...a, runtime: "codex", state: "error" as const, up: false, problem: { kind: "runtime_unsupported" as const }, turn: null, calls: [], next: null, held: [], background: null, workers: 0, apart: [] } : a)),
  runtimes: [
    claude,
    { ...codex, install: { state: "unsupported", reason: "too old", installed: "0.90.0", required: "0.120.0" }, auth: undefined, can: can({ upgrade: true }) },
    { ...none("kimi", "Kimi Code"), job: { kind: "install", state: "failed", startedAt: at(14, 10), endedAt: at(14, 12), reason: "download_failed", detail: "curl: (6) Could not resolve host: example.com" } },
    { ...pi, id: "qwen", name: "Qwen Code", install: { state: "available", version: "0.9.2" }, auth: { state: "logged_out" } },
  ],
};

/** A machine with nothing on it. */
export const runtimesNone: Snapshot = { ...usual, agents: [], runtimes: [none("claude", "Claude Code"), none("codex", "Codex"), opencode, none("kimi", "Kimi Code")] };

/** The first run: nothing here yet, not even what to call the owner. */
export const firstRun: Snapshot = { ...fresh0(), owner: { id: "owner" }, runtimes: runtimesNone.runtimes };

/** The first run, up to the first agent. */
export const firstAgent: Snapshot = { ...fresh0(), runtimes: usual.runtimes };

/** Two templates to start an agent from. */
export const templated: Snapshot = {
  ...usual,
  templates: [
    { id: "1", name: "查资料的", at: at(9, 30, 0, 12), spec: { tone: "violet", runtime: "claude", model: "sonnet", maxWorkers: 4 }, lines: 6, plugins: ["notes"] },
    { id: "2", name: "空手的", at: at(18, 5, 0, 20), spec: { tone: "green", runtime: "codex", approvals: "allow" }, lines: 0, plugins: [] },
  ],
};
/** One agent was removed two days ago. */
export const oneRemoved: Snapshot = { ...usual, removed: [{ id: "read", name: "读书 PA", tone: "violet", removedAt: at(9, 30, 0, 27), purgeAt: later(5, 9, 30), export: "/home/owner/.pa-home/exports/read-20261227.tar.gz" }] };

const levels = (...ids: string[]) => ids.map((id) => ({ id }));
export const models: Record<string, ModelsView> = {
  claude: {
    ok: true,
    models: [
      { id: "opus", name: "Opus", default: true, efforts: levels("low", "medium", "high", "xhigh", "max"), effort: "high", tiers: [{ id: "fast" }] },
      { id: "sonnet", name: "Sonnet", efforts: levels("low", "medium", "high", "xhigh"), effort: "medium" },
      { id: "haiku", name: "Haiku", efforts: levels("low", "medium", "high") },
      { id: "old", name: "Old", disabled: "retired" },
    ],
  },
  pi: { ok: true, models: Array.from({ length: 24 }, (_, i) => ({ id: `lab/model-${i + 1}`, provider: i % 2 ? "Lab" : "Other" })) },
};

/** The home host could not start its agent. */
export const lifeDown: Snapshot = {
  ...usual,
  runtimes: usual.runtimes.map((r) => (r.id === "claude" ? none("claude", "Claude Code") : r)),
  agents: usual.agents.map((a) => (a.id === "life" ? { ...a, state: "error" as const, up: false, problem: { kind: "runtime_missing" as const }, turn: null, calls: [], next: null, held: [], background: null, workers: 0, apart: [] } : a)),
};

// Memory: notes line by line, each with the write that brought it in.

type Row = string | [text: string, by: MemoryWriter, when: number, extra?: Partial<MemoryLine>];
let lineNo = 0;
function note(key: string, title: string, version: number, rows: Row[], revisions: [MemoryWriter, number][]): MemoryNote {
  const lines: MemoryLine[] = rows.map((r, index) => {
    const [text, by, when, extra] = typeof r === "string" ? [r] : r;
    const kind = text === "" ? "blank" : text.startsWith("#") ? "heading" : "text";
    const id = kind === "blank" ? null : `${key}#${++lineNo}`;
    return { index, text, kind, id, ...(by && when ? { via: { kind: by, id: by === "turn" ? `t${lineNo}` : `${by}${lineNo}`, at: when } } : {}), ...(by === "owner" && key !== "notes/status.md" ? { protected: true as const } : {}), heard: [], was: [], ...extra };
  });
  return {
    key,
    entry: key === "MEMORY.md",
    title,
    version,
    updatedAt: revisions[0]?.[1] ?? NOW,
    lines,
    revisions: revisions.map(([by, when], i) => ({ version: version - i, at: when, by, deleted: false })),
  };
}

const workNotes = [
  note(
    "MEMORY.md",
    "工作",
    6,
    [
      "# 工作",
      ["- 周会每周二 10:00，周报周一发", "turn", at(9, 10, 0, 21), { heard: [at(9, 8, 0, 21)], confirmedAt: at(3, 0, 0, 28), verdict: "verified" }],
      ["- 报价对比用公司模板，放在共享盘「采购」", "owner", at(17, 40, 0, 26), { was: [{ text: "- 报价对比用公司模板", by: "turn", at: at(11, 2, 0, 22) }] }],
      ["- Ann 喜欢先看结论，再看表", "turn", at(10, 5, 0, 29), { heard: [at(10, 4, 0, 29)] }],
      ["- 供应商 C 的联系人是王经理，只回邮件", "turn", at(14, 7)],
    ],
    [
      ["turn", at(14, 7)],
      ["turn", at(10, 5, 0, 29)],
      ["owner", at(17, 40, 0, 26)],
    ],
  ),
  note(
    "notes/suppliers.md",
    "供应商",
    4,
    [
      "# 供应商",
      ["- A：报价最低，交期三周", "turn", at(16, 20, 0, 24), { heard: [at(16, 18, 0, 24)] }],
      ["- B：上次交货延期了两次", "turn", at(15, 2, 0, 18), { heard: [at(15, 0, 0, 18)] }],
      ["- C：资质还在核查", "turn", at(14, 8)],
      ["- B 的交期经常拖", "turn", at(11, 40, 0, 27)],
    ],
    [
      ["turn", at(14, 8)],
      ["turn", at(11, 40, 0, 27)],
    ],
  ),
  note(
    "notes/billing-2025.md",
    "账单归档规则",
    1,
    ["# 账单归档规则", ["- 按月份放进 2025/MM", "turn", at(9, 0, 0, 1)], ["- 水电单单独一个文件夹", "turn", at(9, 0, 0, 1)]],
    [["turn", at(9, 0, 0, 1)]],
  ),
  note(
    "notes/c-Ann.md",
    "Ann",
    2,
    ["# Ann", ["- 只在工作日回消息，周五下午不找对方", "owner", at(10, 12, 0, 29)], ["- 报价表要 PDF，不要在线表格", "turn", at(14, 7)]],
    [
      ["turn", at(14, 7)],
      ["owner", at(10, 12, 0, 29)],
    ],
  ),
  note(
    SELF_NOTE,
    "它是谁",
    3,
    [["- 说话简短，先给结论，不用感叹号", "owner", at(9, 30, 0, 20)], ["- 报价、合同这类正事，口气正式一点", "owner", at(9, 30, 0, 20)], ["- 他忙的时候只回一句，细节等他问", "turn", at(16, 2, 0, 25), { heard: [at(16, 0, 0, 25)] }]],
    [
      ["turn", at(16, 2, 0, 25)],
      ["owner", at(9, 30, 0, 20)],
    ],
  ),
];
const workLine = (n: number, i: number) => workNotes[n]!.lines[i]!.id!;

const lifeNotes = [
  note(
    "MEMORY.md",
    "生活",
    5,
    [
      "# 生活",
      ["- 对花生过敏", "turn", at(11, 30), { heard: [at(11, 29)] }],
      ["- 妈妈生日 3 月 12 日", "owner", at(21, 4, 0, 28), { was: [{ text: "- 妈妈生日 3 月 21 日", by: "turn", at: at(19, 0, 0, 20) }] }],
      ["- 常去的干洗店：楼下「洁家」，周日不营业", "turn", at(18, 30, 0, 27)],
      ["- 喜欢靠窗的座位", "turn", at(20, 10, 0, 3)],
      ["- 订座时优先选靠窗", "turn", at(12, 0, 0, 1)],
    ],
    [
      ["turn", at(11, 30)],
      ["owner", at(21, 4, 0, 28)],
    ],
  ),
];

const ownerNotes = [
  note("MEMORY.md", "我", 3, ["# 我", ["- 早上九点前别发消息", "owner", at(9, 40)], ["- 说话直接一点，先说结论", "owner", at(9, 38)], ["- 周日不约人", "turn", at(18, 32, 0, 27)]], [["owner", at(9, 40)], ["owner", at(9, 38)], ["turn", at(18, 32, 0, 27)]]),
];
const moveNotes = [
  note(
    "MEMORY.md",
    "老房翻新",
    3,
    [
      "# 老房翻新",
      ["- 总预算二十万，超过要先问我", "owner", at(20, 0, 0, 12)],
      ["- 春节前要能住进去", "owner", at(20, 2, 0, 12), { was: [{ text: "- 元旦前要能住进去", by: "owner", at: at(20, 1, 0, 12) }] }],
    ],
    [
      ["owner", at(20, 2, 0, 12)],
      ["owner", at(20, 0, 0, 12)],
    ],
  ),
  note("notes/people.md", "找谁", 1, ["# 找谁", ["- 监理姓陈，只在工作日接电话", "turn", at(11, 0, 0, 20)], ["- 水电是周师傅那队", "turn", at(11, 0, 0, 20)], /* The owner's words, noted here by an agent. */ ["- 春节前要能住进去", "turn", at(11, 0, 0, 20)]], [["turn", at(11, 0, 0, 20)]]),
  note(
    "notes/status.md",
    "status",
    7,
    [["水电改完，等周四验收", "turn", at(12, 20)], "", ["- 下一步：周四下午陪监理看一遍", "turn", at(12, 20)], ["- 在等：瓷砖店回复到货时间", "turn", at(12, 20)], ["- 花了 8.6 万，还剩 11.4 万", "turn", at(12, 20)]],
    [["turn", at(12, 20)]],
  ),
];

/** In notes that agents share: whose turns wrote them. */
const by = (agent: string, n: MemoryNote): MemoryNote => ({
  ...n,
  lines: n.lines.map((l) => (l.via?.kind === "turn" ? { ...l, via: { ...l.via, agent } } : l)),
  revisions: n.revisions.map((r) => (r.by === "turn" ? { ...r, agent } : r)),
});

/** By project. */
export const memory: Record<string, MemoryView> = {
  owner: { project: "owner", notes: ownerNotes.map((n) => by("life", n)), findings: [] },
  "p-move": { project: "p-move", notes: moveNotes.map((n) => by(n.key === "notes/people.md" ? "work" : "life", n)), findings: [] },
  "p-bids": { project: "p-bids", notes: [], findings: [] },
  "p-trip": { project: "p-trip", notes: [note("MEMORY.md", "国庆去云南", 1, [["- 不去人多的地方", "owner", at(9, 0, 0, 1)]], [["owner", at(9, 0, 0, 1)]]), note("notes/status.md", "status", 3, [["回来了，报销也交了", "turn", at(19, 0, 0, 8)]], [["turn", at(19, 0, 0, 8)]])], findings: [] },
  "home:work": {
    project: "home:work",
    notes: workNotes,
    findings: [
      { kind: "duplicate", key: "dup-b", lines: [{ id: workLine(1, 2), path: "notes/suppliers.md" }, { id: workLine(1, 4), path: "notes/suppliers.md" }], exact: false },
      { kind: "unsourced", key: "src-c", path: "MEMORY.md", lines: [{ id: workLine(0, 4), path: "MEMORY.md" }] },
      { kind: "stale", key: "old-billing", path: "notes/billing-2025.md", days: 118 },
    ],
  },
  "home:life": {
    project: "home:life",
    notes: lifeNotes,
    findings: [{ kind: "duplicate", key: "dup-window", lines: [{ id: lifeNotes[0]!.lines[4]!.id!, path: "MEMORY.md" }, { id: lifeNotes[0]!.lines[5]!.id!, path: "MEMORY.md" }], exact: false }],
  },
};

/** Projects nobody wrote for long where they stand; of one the owner said since that it is still so, long ago too. The one put away is as old, and is over. */
const LONG_AGO = at(20, 10, 0, 12);
export const projectsUntouched: Snapshot = {
  ...usual,
  projects: usual.projects.map((p) =>
    p.id === "p-move"
      ? { ...p, open: false, status: { text: "水电改完，等周四验收", at: LONG_AGO, stale: 16 } }
      : p.id === "p-bids"
        ? { ...p, mounts: p.mounts.map((m) => (m.plugin === "memory" ? { ...m, notes: 1, updatedAt: at(17, 0, 0, 4), lines: 1 } : m)), status: { text: "三家的材料齐了两家，还差乙的", at: at(17, 0, 0, 4), confirmed: at(9, 30, 0, 12), stale: 17 } }
        : p.id === "p-trip"
          ? { ...p, status: { ...p.status!, stale: 20 } }
          : p,
  ),
};
export const memoryUntouched: Record<string, MemoryView> = {
  ...memory,
  "p-move": { ...memory["p-move"]!, notes: memory["p-move"]!.notes.map((n) => (n.key === "notes/status.md" ? { ...n, updatedAt: LONG_AGO, lines: n.lines.map((l) => (l.via ? { ...l, via: { ...l.via, at: LONG_AGO } } : l)), revisions: n.revisions.map((r) => ({ ...r, at: LONG_AGO })) } : n)) },
  "p-bids": { project: "p-bids", notes: [note("notes/status.md", "status", 1, [["三家的材料齐了两家，还差乙的", "turn", at(17, 0, 0, 4)]], [["turn", at(17, 0, 0, 4)]])], findings: [] },
};

/** Everything set by the owner's own mind, within their quiet hours, on a daemon that is behind. */
export const settingsOwn: Snapshot = {
  ...usual,
  agents: usual.agents.map((a) => (a.id === "life" ? { ...a, approvals: "allow" } : a)),
  settings: { timeZone: "Australia/Sydney", language: "en", notify: true, quiet: { from: 13 * 60, to: 15 * 60 + 30 }, approvals: "deny", keepRemoved: 30, keepMessages: 180, backup: { every: "day", keep: 5 } },
  backup: { making: false, last: { at: at(3, 10, 0, 28), path: "/home/owner/.pa-home/backups/pa-home-20261227-191000-auto.tar" }, problem: { at: at(3, 10), detail: "tar: out.tar: Cannot write: No space left on device" } },
  quietUntil: at(15, 30),
  host: { ...usual.host, versions: { ...usual.host.versions, daemon: "0.9.0" }, service: { kind: "systemd", on: false } },
};

/** The app was updated; its daemon is let come to the end of what it is at. */
export const restarting: Snapshot = {
  ...usual,
  agents: usual.agents.map((a) => (a.id === "life" ? { ...a, turn: null, calls: [], held: [{ stream: "chat", by: "restart" }] } : a)),
  host: { ...usual.host, versions: { ...usual.host.versions, daemon: "0.9.0" }, restarting: { since: usual.now - 20_000, by: usual.now + 280_000, waits: { agents: ["work"], runtimes: ["codex"] } } },
};

/** The end of a daemon's log, and what it makes of it to hand on. */
export const diagnostics: DiagnosticsView = {
  path: "/home/owner/.pa-home/daemon.log",
  log: [
    { at: at(8, 2, 1), text: "pa-home daemon on http://127.0.0.1:4319: work, life" },
    { at: at(8, 2, 4), agent: "work", text: "mcp ledger: did not answer" },
    { at: at(11, 40, 9), agent: "life", text: "telegram: cannot be reached (connect ETIMEDOUT); trying again" },
    { at: at(12, 6, 33), text: "limits: the account's page did not answer" },
    { at: at(14, 5, 12), agent: "work", text: "mcp notes: did not start (MCP error -32000: Connection closed\nError: cannot open ~/Notes: no such directory)" },
  ],
  report: JSON.stringify({ made: "2026-12-29T06:20:00.000Z", daemon: { daemon: "1.0.0", kit: "0.8.3", oar: "0.159.1", protocol: PROTOCOL }, machine: { platform: "linux", arch: "x64" }, agents: [{ agent: "agent-1", runtime: "claude", state: "running", failed: [] }], log: ["2026-12-29T06:05:12.000Z [agent-1] mcp plugin-1: did not start"] }, null, 2),
};

/** What the owner did lately, newest first: one of each kind that reads differently. */
export const actions: ActionView[] = [
  { id: 27, at: at(14, 14), agent: { id: "work", name: "工作 PA" }, did: { kind: "plugin_mount", plugin: "server", name: "tracker", on: true, project: "供应商年审" }, undo: true },
  { id: 26, at: at(14, 12), did: { kind: "todo_change", project: "老房翻新", was: { text: "约监理周四上午来验收", by: "owner", done: false }, now: { text: "约监理周四上午来验收", by: "agent", agent: "生活 PA", done: false } }, undo: true },
  { id: 25, at: at(14, 10), agent: { id: "life", name: "生活 PA" }, did: { kind: "plugin_mount", plugin: "todo", on: true, self: true, project: "老房翻新" }, undo: true },
  { id: 24, at: at(14, 8), did: { kind: "todo_add", owner: true, text: "交物业费", by: "owner" }, undo: true },
  { id: 22, at: at(14, 5), did: { kind: "memory_edit", project: "老房翻新", lines: [{ was: null, text: "- 总预算二十万，超过要先问我" }] }, undo: true },
  { id: 23, at: at(14, 4), did: { kind: "project_status", project: "供应商年审", was: "", text: "还差两家的资质\n\n- 周五前催齐" }, undo: true },
  { id: 21, at: at(14, 2), agent: { id: "work", name: "工作 PA" }, did: { kind: "answer", title: "把周会挪到周三上午", choice: "以后都允许", lasting: true } },
  { id: 20, at: at(13, 48), agent: { id: "life", name: "生活 PA" }, did: { kind: "memory_edit", lines: [{ was: "- 常去的干洗店：楼下「洁家」，周日不营业", text: "- 常去的干洗店：楼下「洁家」，周一不营业" }] }, undo: true },
  { id: 19, at: at(13, 47), agent: { id: "life", name: "生活 PA" }, did: { kind: "memory_edit", lines: [{ was: "- 喜欢靠窗的座位", text: null }] }, undoneAt: at(13, 47, 20) },
  { id: 18, at: at(11, 20), agent: { id: "work", name: "工作 PA" }, did: { kind: "revoke_grant", what: "send_mail" } },
  { id: 17, at: at(11, 5), agent: { id: "work", name: "工作 PA" }, did: { kind: "agent_update", fields: ["model", "maxWorkers"], was: { model: "opus" }, now: { model: "sonnet", maxWorkers: 2 } }, undo: true },
  { id: 16, at: at(9, 30), did: { kind: "settings_update", setting: "quiet", was: {}, now: { quiet: { from: 1380, to: 480 } } }, undo: true },
  { id: 15, at: at(22, 10, 0, 28), agent: { id: "life", name: "生活 PA" }, did: { kind: "contact_add", contact: "小林" }, undo: true },
  { id: 14, at: at(21, 50, 0, 28), agent: { id: "life", name: "生活 PA" }, did: { kind: "answer", title: "周六一起爬山，去吗？", text: "去，不过要下午才能出门" } },
  { id: 13, at: at(18, 12, 0, 28), agent: { id: "life", name: "生活 PA" }, did: { kind: "bridge_connect", bridge: "wechat" } },
  { id: 12, at: at(10, 0, 0, 20), agent: { id: "study", name: "读书 PA" }, did: { kind: "agent_remove" } },
];

const both: BackupView["agents"] = [
  { id: "work", name: "工作 PA", tone: "blue", runtime: "codex", here: true },
  { id: "life", name: "生活 PA", tone: "green", runtime: "claude", here: true },
];
/** What there is to go back to: made by itself, by the owner, before a restore, and of an agent that is gone. */
export const backups: BackupView[] = [
  { path: "/home/owner/.pa-home/backups/pa-home-20261227-191000-auto.tar", of: "all", at: at(3, 10, 0, 28), bytes: 48_300_000, auto: true, agents: both },
  { path: "/home/owner/.pa-home/backups/pa-home-20261227-011500.tar", of: "all", at: at(9, 15, 0, 27), bytes: 47_900_000, agents: both },
  { path: "/home/owner/.pa-home/exports/life-20261221-120000.tar.gz", of: "agent", at: at(20, 0, 0, 21), bytes: 6_120_000, agents: [both[1]!] },
  { path: "/home/owner/.pa-home/exports/p-trip-20261220-130000.tar.gz", of: "project", project: { kind: "project", name: "国庆去云南" }, at: at(21, 0, 0, 20), bytes: 9_000, agents: [] },
  { path: "/home/owner/.pa-home/exports/study-20261220-020000.tar.gz", of: "agent", at: at(10, 0, 0, 20), bytes: 410_000, agents: [{ id: "study", name: "读书 PA", tone: "violet", runtime: "claude" }] },
];

/** Another computer's daemon: one agent of its own there, asking something. Its ids are as that daemon gives them. */
export const mini: Snapshot = {
  ...fresh,
  settings: { ...usual.settings, approvals: "allow" },
  host: { ...usual.host, home: "/Users/owner/.pa-home", service: { kind: "launchd", on: true } },
  agents: [{ ...usual.agents[1]!, id: "work", name: "家务 PA", tone: "violet", runtime: "claude", turn: null, calls: [], next: null, held: [], background: null, workers: 0, apart: [], projects: [] }],
  projects: [{ ...fresh.projects[0]!, agents: ["work"] }, home("work", "家务 PA"), { id: "p-tank", kind: "project", name: "鱼缸换水", agents: ["work"], open: false, mounts: [{ plugin: "memory", private: false, notes: 1, lines: 1, updatedAt: at(9, 0), findings: 0 }, todos(todo("t-filter", "周末换滤芯", "owner", at(9, 0), { from: "work" }))], status: { text: "滤芯到了，等周末", at: at(9, 0) } }],
  runtimes: usual.runtimes.filter((r) => r.id === "claude"),
  asks: [{ agent: "work", stream: "chat", seq: 4, id: "m1", kind: "agent", title: "滤芯到了，今天换吗？", options: [{ id: "a", label: "今天换" }, { id: "b", label: "周末再说" }], at: at(13, 20), decision: { state: "open" } }],
  streams: [{ agent: "work", id: "chat", kind: "chat", unread: 1, waiting: false, latest: { text: "滤芯到了，今天换吗？", at: at(13, 20), author: "work" } }],
  memory: [{ agent: "work", notes: 0, lines: 0, updatedAt: null, findings: 0 }],
  bridges: [],
  usage: [],
  packages: [fieldNotes()],
  uses: [{ agent: "work", package: "field-notes", on: true, ask: "writes", mounts: on("home:work"), values: ["FIELD_KEY"] }],
  parts: [part({ state: "needs_login", login: "none", name: "web" })],
};
/** Devices let in, and a code for another. */
export const pairing: Snapshot = {
  ...usual,
  devices: [
    { id: 2, name: "公司笔记本", at: at(20, 0, 0, 20), lastAt: at(14, 10) },
    { id: 1, name: "?", at: at(9, 0, 0, 2) },
  ],
  pairing: { code: "K7MW-Q2XF", expiresAt: usual.now + 8 * 60_000 },
};
/** The same, at a relay of the owner's. The key is made up. */
export const relayed: Snapshot = {
  ...pairing,
  devices: [{ id: 3, name: "家里的 Mac mini", at: at(21, 0, 0, 28), lastAt: at(14, 20), relay: true }, ...pairing.devices],
  relay: { url: "wss://relay.example.com", key: "c3ludGhldGljLWtleS1ub3QtYS1yZWFsLW9uZS0wMDA", by: "key", state: "open" },
};
/** Let in by a hub, and two phones that ring. The topics are made up. */
export const phones: Snapshot = {
  ...relayed,
  relay: { ...relayed.relay!, by: "hub" },
  pushTargets: [
    { id: 1, via: "ntfy", address: "https://ntfy.sh/synthetic0topic0of0a0fixture0a1f", text: "有 {count} 件事在等你", at: at(20, 5, 0, 26) },
    { id: 2, via: "ntfy", address: "https://ntfy.example.com/synthetic0topic0of0a0fixture7c2e", text: "有 {count} 件事在等你", device: 2, at: at(9, 30) },
  ],
};
