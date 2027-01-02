// How the daemon's data reads on screen: the app's words and the components'
// states. Pure: everything a function needs comes in its arguments.
import type { AskOption as CardOption, DayMark, Mood, Status } from "../components";
import { LOOK, type Look, type LookPart, OLDEST_DAEMON, PROJECT_FIELD, PROTOCOL, SELF_MAX, SELF_NOTE } from "../../protocol/src/index.ts";
import type { Pace, QuotaWarning } from "./usage";
import type { Desk, Link } from "./desk";
import { API, type ExtensionState } from "./extensions";
import type { NotIn } from "./shop";
import { hostOf, awayOf, onOf } from "./ids";
import { topicOf } from "./phone";
import type { Moved } from "./move";
import type { Missing } from "./wire";
import type { ApprovalMode, AttentionChange, AttentionJudged, AttentionLevel, AttentionNext, AttentionSource, AttentionUrgency, AttentionView, JudgeProvider, HostView, Settings, AgentField, AgentState, AgentView, ApartView, AskMode, AskView, BridgeKind, BridgeView, CommandResult, ContactView, GivenPlugin, HungOn, PluginView, QuotaView, QuotaWindow, GrantView, RelayView, InstallPlanView, MemoryFinding, MemoryLine, MemoryNote, MemoryWriter, ModelView, OwnPlugin, OwnValues, PackageUse, PackageView, PartState, PartView, ProjectView, RuntimeJob, RuntimeView, Snapshot, SourceView, StreamView, TaskStatus, TaskView, TodoBy, TodoView, TurnReason, TurnView, PluginSetting, SettingOptions, PushTargetView, RuleView, RuleWhen } from "../../protocol/src/index.ts";

/** The link to the daemon: what is so, and what to do about it. */
export function linkWord(link: Link, protocol: number | null): { title: string; body: string } {
  switch (link) {
    case "live":
      return { title: "已连上 daemon", body: "" };
    case "connecting":
      return { title: "正在连接 daemon", body: "agent 都跑在它里面，连上就能看到。" };
    case "down":
      return { title: "连不上 daemon", body: "它没在运行，或者刚停下。一直在重连，起来了会自己接上。" };
    case "refused":
      return { title: "daemon 不认这个应用", body: "口令和它的对不上：它可能用了另一个数据目录，或者这个端口上是别的程序。" };
    case "daemon_old":
      return { title: "daemon 该升级了", body: `它说的是协议 ${protocol ?? "?"}，这个应用要 ${OLDEST_DAEMON} 或更新的。升级 daemon 并重启它，这里会自己接上。` };
    case "app_old":
      return { title: "应用该升级了", body: `daemon 说的是协议 ${protocol ?? "?"}，不再接这个应用的 ${PROTOCOL}。升级应用再打开。` };
  }
}

const relayStates: Record<RelayView["state"], string> = {
  connecting: "正在连",
  open: "连着。让进来的设备在哪儿都连得到这台",
  unreachable: "连不上，一直在重试。看看地址对不对，中继开着没有",
  key: "它不认这把钥匙。照中继那边设的重新填一次",
  replaced: "另一个 daemon 顶着这台的身份连在那里。是不是把这台的数据目录整个复制到了别的电脑",
  taken: "这台在 pa-hub 那边归了另一个令牌，所以没接上。换回那个令牌；或者在 pa-hub 上放开这台的 channel，几分钟内会自己接上",
  hub_old: "pa-hub 太旧，还没有这台要用的东西。升级 pa-hub，之后会自己接上",
  hub_new: "pa-hub 太新，这台要用的东西它已经去掉了。升级这台电脑上的应用",
  busy: "它说接不下了，过一会儿再试",
};
/** Where a hub says who may come in, what is different. */
const hubStates: Partial<typeof relayStates> = {
  unreachable: "连不上，一直在重试。看看地址对不对，中继和 pa-hub 开着没有",
  key: "pa-hub 不认这个令牌，可能已经收回了。在 pa-hub 上给这台另建一个，重新填一次",
};
/** The relay this machine's daemon uses, in a few words: what lets it in, and how it goes. */
export const relayWord = ({ by, state }: Pick<RelayView, "by" | "state">): string => (by === "hub" ? `凭 pa-hub 的令牌 · ${hubStates[state] ?? relayStates[state]}` : `凭中继的钥匙 · ${relayStates[state]}`);

/** What a phone shows while no app is open; the hub puts the number in. */
export const PHONE_TEXT = "有 {count} 件事在等你";
/** Where a phone is woken, told from others at the same server by how its topic ends. */
export const phoneWord = (t: Pick<PushTargetView, "address">) => {
  const { server, topic } = topicOf(t.address);
  return `${server.replace(/^https?:\/\//, "")} · …${topic.slice(-4)}`;
};
/** Why no phone rings now, though there is one; null: it does. */
export const phonesSilent = (s: Pick<Snapshot, "settings" | "relay" | "pushRefused">): string | null =>
  s.relay?.by !== "hub" ? "没接着 pa-hub，现在不会响" : !s.settings.notify ? "上面关了「通知你」，手机也不会响" : s.relay.state !== "open" ? "现在没连上 pa-hub，接上了才会响" : s.pushRefused ? "这台的令牌不能发提醒，所以不会响。在 pa-hub 上另建一个令牌，除了 relay:open 还带上 push:wake 和 push:target，再到「中继」里换上" : null;

/** Another host is not there, through a relay: which of the two it is. */
export const troubleWord: Record<Missing, string> = { relay: "连不上中继，一直在重试", away: "中继连上了，那台不在。它没开，或者没连着中继" };

/** Where something of a computer is, in a hint: this machine needs no name. */
export const onComputer = (h: { key: string; name: string } | undefined) => (!h || !h.key ? "这台电脑上" : `「${h.name}」上`);

/** Over every page: the computers that cannot be reached, by name, and what is shown of them. */
export const farBar = (names: string[]) => `${names.map((n) => `「${n}」`).join("、")}现在连不上，${names.length > 1 ? "它们" : "它"}的 agent 是最后一次看到的样子`;

/** The link to another host's daemon, in a few words. */
export const farWord: Record<Link, string> = { live: "连着", connecting: "正在连", down: "连不上。那台没开，或者通道断了，一直在重试", refused: "那边不让它进了。重新要一个码，在这里再加一次", daemon_old: "那边的 daemon 该升级了", app_old: "这个应用该升级了，那边的 daemon 更新" };

/** The link, with what came of starting the daemon while there is none. */
export function linkSaid(desk: Pick<Desk, "link" | "protocol" | "starting" | "replace" | "replacing">): { title: string; body: string; detail?: string } {
  const st = desk.starting();
  const other = desk.replacing();
  if (other === "now" && desk.link() !== "live") return { title: "正在换 daemon", body: "旧的把手上的事做完就停，新的接着，最多几分钟。没做完的换好以后接着做。" };
  if (desk.link() === "daemon_old") {
    const word = linkWord("daemon_old", desk.protocol());
    // `missing`: there is none here to put in its place, so it is the owner's to do.
    if (other && other !== "now" && other.why !== "missing") return { ...word, body: `没换成。${other.detail ? "它是这么说的：" : other.why === "same" ? "换过了，在运行的还是旧的那一版。" : "可以再试一次。"}`, ...(other.detail ? { detail: other.detail } : {}) };
    return desk.replace() ? { ...word, body: `它说的是协议 ${desk.protocol() ?? "?"}，这个应用要 ${OLDEST_DAEMON} 或更新的。换成应用这边的那一版就行，agent 正在做的事会接着做。` } : word;
  }
  if (desk.link() !== "down" || !st) return linkWord(desk.link(), desk.protocol());
  if (st === "now") return { title: "正在启动 daemon", body: "agent 都跑在它里面。通常几秒就好。" };
  if (st.why === "missing") return { title: "这台电脑上没找到 daemon", body: "从源码用的话，在终端里运行一次 bun run daemon，以后应用就能自己启动它。" };
  return { title: "没能启动 daemon", body: st.detail ? "可以再试一次。它是这么说的：" : "可以再试一次。", ...(st.detail ? { detail: st.detail } : {}) };
}

/** Another daemon is taking the place of this machine's, or did not; null: neither. `hurry`: the wait can be cut short. */
export function replacingSaid(desk: Pick<Desk, "link" | "replacing">, s: Snapshot): { text: string; failed?: true; hurry?: true } | null {
  const st = desk.replacing();
  const live = desk.link() === "live";
  if (st && st !== "now") {
    const why = st.detail ? `它是这么说的：${st.detail}` : st.why === "missing" ? "没找到应用自带的那一个" : st.why === "same" ? "换过了，在运行的还是旧的那一版" : "没说为什么";
    return { failed: true, text: `daemon 没换成新的，${live ? "还是旧的在运行" : "现在没有在运行的"}。${why}` };
  }
  const r = live ? s.host.restarting : undefined;
  if (!r) return st ? { text: live ? "正在换成新的 daemon，手上的事做完就换" : "正在换 daemon，几秒就好" } : null;
  const waits = [...r.waits.agents.map((id) => s.agents.find((a) => a.id === id)?.name ?? id), ...r.waits.runtimes.map((id) => `${s.runtimes.find((x) => x.id === id)?.name ?? id} 的安装或登录`), ...(r.waits.backup ? ["备份"] : [])];
  if (!waits.length || r.by <= s.now) return { text: "正在换 daemon，几秒就好" };
  return { hurry: true, text: `要换成新的 daemon，在等${waits.slice(0, 3).join("、")}${waits.length > 3 ? `等 ${waits.length} 件事` : ""}做完，最晚 ${hm(r.by)} 换。新消息换好以后再处理` };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 14:05 */
export const hm = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** 12 月 29 日 周二 */
export const day = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${"周日 周一 周二 周三 周四 周五 周六".split(" ")[d.getDay()]}`;
};

export const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

/** 今天 / 明天 / 12 月 31 日 */
export const dayWord = (ms: number, now: number) => {
  if (sameDay(ms, now)) return "今天";
  if (sameDay(ms, now + 86_400_000)) return "明天";
  if (sameDay(ms, now - 86_400_000)) return "昨天";
  const d = new Date(ms);
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`;
};

/** 今天 / 明天 / 周四 (within a week) / 1/12: short enough for a time column. */
export const dayShort = (ms: number, now: number) => {
  if (sameDay(ms, now)) return "今天";
  if (sameDay(ms, now + 86_400_000)) return "明天";
  const d = new Date(ms);
  if (ms > now && ms - now < 6 * 86_400_000) return "周日 周一 周二 周三 周四 周五 周六".split(" ")[d.getDay()]!;
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

/** 8s, 3 分钟, 2 小时 */
export const since = (from: number, now: number) => {
  const s = Math.max(0, Math.round((now - from) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)} 分钟`;
  return `${Math.round(s / 3600)} 小时`;
};

export const seconds = (ms: number) => (ms < 10_000 ? `${(ms / 1000).toFixed(1)} 秒` : `${Math.round(ms / 1000)} 秒`);

export const reasonWord: Record<TurnReason, string> = {
  person: "收到消息",
  agent: "自行安排",
  auto: "定时",
  follow_up: "接续",
  retry: "重试",
  recover: "恢复",
  runtime: "运行时唤醒",
};

/** A stream's name for people: the chat with you, a task's title, or what the stream calls itself. */
export function streamName(s: Snapshot, agent: string, id: string): string {
  if (id === "chat") return "和你的对话";
  if (id.startsWith("memory:")) return "记忆整理";
  const task = s.tasks.find((t) => t.agent === agent && t.id === id);
  if (task) return `任务 · ${task.title}`;
  const st = s.streams.find((x) => x.agent === agent && x.id === id);
  return st?.title ?? id;
}

const HAN = /[\u3400-\u9fff]/;
const LATIN = /[A-Za-z0-9]/;
/** Words put together, with a space where Latin letters or digits meet Chinese: 跟 + Work PA + 说 reads 跟 Work PA 说. */
export const joined = (...parts: string[]) =>
  parts.reduce((a, b) => {
    const [end, start] = [a.slice(-1), b.slice(0, 1)];
    return a && b && ((LATIN.test(end) && HAN.test(start)) || (HAN.test(end) && LATIN.test(start))) ? `${a} ${b}` : a + b;
  }, "");

export const streamLabel = (st: StreamView) => (st.id === "chat" ? "和你的对话" : st.id.startsWith("memory:") ? "记忆整理" : (st.title ?? st.id));

export function openAsks(s: Snapshot, agent?: string): AskView[] {
  return s.asks.filter((a) => a.decision.state === "open" && (!agent || a.agent === agent)).sort((a, b) => a.at - b.at);
}

/** It runs, with nothing wrong. */
export const well = (a: AgentView) => a.state === "running";

/** Where it runs, as the owner calls it. */

/** A runtime's name for people. */
export const runtimeName = (s: Snapshot, id: string) => s.runtimes.find((r) => r.id === id)?.name ?? id;

/** Why an agent cannot run, short enough for a line. */
export function problemWord(a: AgentView, s: Snapshot): string {
  if (awayOf(a)) return `连不上${/^[A-Za-z0-9]/.test(awayOf(a)!) ? " " : ""}${awayOf(a)}`;
  const rt = runtimeName(s, a.runtime);
  switch (a.problem?.kind) {
    case "runtime_missing":
      return nameThen(rt, "没装");
    case "runtime_unsupported":
      return nameThen(rt, "这个版本用不了");
    case "not_logged_in":
      return nameThen(rt, "没登录");
    case "quota":
      return nameThen(rt, "的额度用完了");
    case "runtime_refused":
      return nameThen(rt, "不肯这样开会话");
    default:
      return "没能启动";
  }
}

/** What to do about it, for the way to the runtime's place; null: nothing there helps. */
export function fixWord(a: AgentView): string | null {
  switch (a.problem?.kind) {
    case "runtime_missing":
      return "去安装";
    case "runtime_unsupported":
      return "去升级";
    case "not_logged_in":
      return "去登录";
    case "quota":
      return "看账号";
    default:
      return null;
  }
}

export const stateWord: Record<AgentState, string> = { starting: "正在启动", running: "在运行", paused: "暂停着", error: "没在运行" };

/** Why a command was not done, for the end of a line that says what was not. */
export function refusalWord(r: Extract<CommandResult, { ok: false }>): string {
  switch (r.code) {
    case "not_running":
      return "它现在没在运行";
    case "not_found":
      return "已经不在了";
    case "settled":
      return "已经在别处答过了";
    case "changed":
      return "这期间又变了，已经换成最新的";
    case "too_much":
      return "笔记太长或者太多了，装不下。先删掉一些再写";
    case "busy":
      return "它正忙着上一件事";
    case "unreachable":
      return "连不上对方的服务器，过一会再试";
    case "taken":
      return "另一个 agent 在用它";
    default:
      return r.error;
  }
}

/** What is said of an agent beside its name where it is picked: only what is off. Where it runs is said by the computer it is grouped under. */
export const agentSub = (a: AgentView, s: Snapshot): string | undefined => (well(a) ? undefined : a.state === "error" ? problemWord(a, s) : stateWord[a.state]);

export function moodOf(a: AgentView, s: Snapshot): Mood {
  if (!well(a)) return "offline";
  if (a.turn) return a.calls.length ? "working" : "thinking";
  if (a.apart.some((x) => x.busy)) return "thinking";
  if (openAsks(s, a.id).length) return "parked";
  return "idle";
}

/** The agent's status line. */
export function statusOf(a: AgentView, s: Snapshot): string {
  if (awayOf(a)) return problemWord(a, s);
  if (a.state === "error") return a.problem?.kind === "failed" && a.problem.detail ? `没能启动：${a.problem.detail}` : a.problem?.kind === "runtime_refused" && a.problem.detail ? `${problemWord(a, s)}：${a.problem.detail}` : problemWord(a, s);
  if (!well(a)) return stateWord[a.state];
  if (a.turn) return `正在回复：${streamName(s, a.id, a.turn.focus[0] ?? "chat")} · ${since(a.turn.startedAt, s.now)}`;
  const to = a.apart.filter((x) => x.busy).map(apartName);
  const parts = [to.length ? `正在回复：${to.join("、")}` : "没在回复谁"];
  if (a.workers) parts.push(`${a.workers} 个 worker 在做事`);
  if (a.background) parts.push("后台 1 件事");
  return parts.join(" · ");
}

/** Whom a conversation held apart is with. */
export const apartName = (x: ApartView): string => ("contact" in x ? x.contact : `${x.name} 的群`);
export const apartKey = (x: ApartView) => ("contact" in x ? `c/${x.contact}` : `g/${x.group}`);

export const apartStatus = (x: ApartView): Status => (x.state === "failed" ? "failed" : x.busy ? "live" : x.state === "open" ? "done" : x.state === "closing" ? "held" : "planned");

/** How it stands: "正在回复", or why it does not. */
export function apartWord(x: ApartView, now: number): string {
  switch (x.state) {
    case "opening":
      return "正在打开";
    case "open":
      return x.busy ? "正在回复" : `都回完了，${since(x.since, now)}前打开的`;
    case "closing":
      return "正在关上，有新消息会再打开";
    case "waiting":
      return "有新消息，开着的对话太多，等空出一个";
    case "failed":
      return `没能打开${x.retryAt ? `，${hm(x.retryAt)} 再试` : "，有新消息时再试"}${x.error ? `：${x.error}` : ""}`;
  }
}
/** What goes wrong comes first, then what is under way. */
const APART_ORDER: Status[] = ["failed", "live", "planned", "done", "held"];
export const apartList = (a: AgentView) => [...a.apart].sort((x, y) => APART_ORDER.indexOf(apartStatus(x)) - APART_ORDER.indexOf(apartStatus(y)) || y.since - x.since);

export function taskStatus(t: TaskStatus): Status {
  switch (t) {
    case "running":
      return "live";
    case "waiting":
    case "question":
      return "waiting";
    case "queued":
      return "planned";
    case "done":
      return "done";
    case "failed":
      return "failed";
    case "cancelled":
      return "held";
  }
}

export const taskWord: Record<TaskStatus, string> = {
  running: "进行中",
  waiting: "等你",
  question: "在问",
  queued: "排队",
  done: "做完了",
  failed: "没做成",
  cancelled: "停了",
};

export const underWay = (t: TaskView) => t.status === "running" || t.status === "waiting" || t.status === "question" || t.status === "queued";

/** Step n of m, from its plan (absent: none written). */
export function stepsOf(t: TaskView): { done: number; n: number; now?: string } | null {
  if (!t.plan?.length) return null;
  const done = t.plan.filter((p) => p.state === "done").length;
  return { done, n: t.plan.length, now: t.plan.find((p) => p.state === "active")?.text };
}

/** One line for a task: where it is. */
export function taskLine(t: TaskView): string {
  const st = stepsOf(t);
  if (t.status === "done" || t.status === "failed") return t.last ?? taskWord[t.status];
  if (st?.now) return `第 ${st.done + 1} 步：${st.now}`;
  return t.last ?? taskWord[t.status];
}

/** Workers are numbered per agent among the tasks under way, oldest first; one that ended frees its number. */
export function workerNo(s: Snapshot, t: TaskView): number {
  const on = s.tasks.filter((x) => x.agent === t.agent && underWay(x)).sort((a, b) => a.startedAt - b.startedAt);
  return Math.max(1, on.findIndex((x) => x.id === t.id) + 1);
}

/** A call that was held for the owner. What the runtime asked is over with its turn. */
const heldStep = (s: TurnView["steps"][number]) => s.kind === "tool" && s.outcome === "held";

export function turnStatus(t: TurnView): Status {
  if (t.abandoned) return "held";
  if (!t.outcome) return "live";
  if (t.outcome === "completed") return t.steps.some(heldStep) ? "waiting" : "done";
  if (t.outcome === "aborted") return "held";
  return "failed";
}

/** What the agent's own tools did, by name: their results are written for the model, so they are not shown as what a turn came to. */
const ownDid: Record<string, (n: number) => string> = {
  ask_owner: (n) => (n > 1 ? `替别人问了你 ${n} 件事` : "替别人问了你一件事"),
  ask_person: (n) => (n > 1 ? `问了你 ${n} 件事` : "问了你一件事"),
  task_start: (n) => (n > 1 ? `开了 ${n} 个任务` : "开了一个任务"),
  task_stop: () => "停下了任务",
  task_send: () => "给任务补了话",
  remind: (n) => (n > 1 ? `约了 ${n} 个提醒` : "约了一个提醒"),
  reminder_cancel: () => "取消了提醒",
  memory_write: () => "记了笔记",
  memory_edit: () => "改了笔记",
  memory_delete: () => "删了笔记",
  project_open: (n) => (n > 1 ? `打开了 ${n} 个项目` : "打开了项目"),
  project_status: () => "写了现状",
  todo_add: (n) => (n > 1 ? `记下 ${n} 件待办` : "记下一件待办"),
  todo_change: () => "改了待办",
  todo_remove: () => "删了待办",
  project_propose: () => "提议建一个项目",
  plugin_mount: () => "给项目挂上了插件",
  plugin_unmount: () => "从项目卸下了插件",
};
/** The ones that only look something up, or speak: nothing to tell by themselves. */
const ownQuiet = /^(message_post|message_read|reminder_list|skill_read|project_close|domain_open|tools_search|tool_describe|tool_call|todo_list|task_(list|read|check)|memory_(list|read|search|resolve))$/;

/** What the agent said in it last. A question is an ask, not what it said. */
export const saidIn = (t: TurnView) => t.posted.filter((p) => !p.ask && p.text).at(-1)?.text;

/** The turn that was given this message, or that posted it. */
export const turnOf = (s: Snapshot, agent: string, stream: string, seq: number): TurnView | undefined =>
  s.turns.find((t) => t.agent === agent && (t.posted.some((p) => p.stream === stream && p.seq === seq) || t.read.some((r) => r.stream === stream && r.from <= seq && seq <= r.to)));

/** How the turn that took a message stands, in a few words beside it. */
export function handledWord(t: TurnView): string {
  const st = turnStatus(t);
  if (t.abandoned) return "停在半路";
  if (st === "live") return "正在处理";
  if (st === "failed") return "没做成";
  if (st === "held") return "停下了";
  if (st === "waiting") return "等你批准";
  return t.ms !== undefined ? `做了 ${seconds(t.ms)}` : "做完了";
}

/** One kind of failure that came more than once. */
export type Repeated = { shape: string; turns: TurnView[] };

/** The kinds of failure that came back, the latest first; each one's turns newest first. */
export function repeated(turns: TurnView[]): Repeated[] {
  const by = new Map<string, TurnView[]>();
  for (const t of turns) if (t.errorShape && turnStatus(t) === "failed") by.set(t.errorShape, [...(by.get(t.errorShape) ?? []), t]);
  return [...by].map(([shape, of]) => ({ shape, turns: of.sort((a, b) => b.startedAt - a.startedAt) })).filter((r) => r.turns.length > 1).sort((a, b) => b.turns[0]!.startedAt - a.turns[0]!.startedAt);
}

/** Dollars, as the runtimes that say a price say it. */
export const money = (n: number) => (n < 0.01 ? "不到 $0.01" : `$${n.toFixed(2)}`);

/** What a turn came to, in one line: what it said last, else what it did. */
export function turnResult(t: TurnView): string {
  if (t.abandoned) return "停在半路，没做完";
  if (!t.outcome) return "进行中";
  if (t.outcome === "failed" || t.outcome === "stalled" || t.outcome === "exited") return t.failure ? `没做成：${t.failure}` : "没做成";
  if (t.outcome === "aborted") return "停下了";
  if (t.steps.some(heldStep)) return "写好了，等你批准";
  const said = saidIn(t);
  if (said) return said;
  const tools = [...t.steps].reverse().filter((s): s is Extract<TurnView["steps"][number], { kind: "tool" }> => s.kind === "tool");
  const name = (s: { tool: string }) => s.tool.replace(/^mcp__agent__/, "");
  const told = tools.find((s) => s.outcome === "ok" && (ownDid[name(s)] || (s.summary && !ownQuiet.test(name(s)))));
  if (told) return ownDid[name(told)]?.(tools.filter((s) => s.outcome === "ok" && name(s) === name(told)).length) ?? told.summary!;
  return tools.length ? `做了 ${tools.length} 步` : "看过了，没有要做的";
}

export function dayMarks(s: Snapshot, agent: string): DayMark[] {
  const today = (ms: number) => sameDay(ms, s.now);
  return [
    ...s.turns.filter((t) => t.agent === agent && today(t.startedAt)).map((t) => ({ at: hm(t.startedAt), status: turnStatus(t) })),
    ...s.asks
      .filter((a) => a.agent === agent && a.decision.state === "answered" && today(a.decision.at))
      .map((a) => ({ at: hm((a.decision as { at: number }).at), status: "done" as Status })),
    ...s.reminders.filter((r) => r.agent === agent && today(r.at)).map((r) => ({ at: hm(r.at), status: "planned" as Status })),
  ];
}

export const askKindWord: Record<AskView["kind"], string> = {
  tool: "请你批准",
  approval: "请你批准",
  question: "请你选",
  agent: "请你选",
  worker: "任务的问题",
};

/** An ask as a system notification says it. */
export const askAlert = (a: AskView, s: Snapshot) => ({ title: `${agentOf(s, a.agent)?.name ?? a.agent} · ${askKindWord[a.kind]}`, body: a.title });

const REFUSE = new Set(["deny", "stop"]);

/** The ask's options as the card shows them: the recommended one marked, the first allowing one primary. */
export function cardOptions(a: AskView): (CardOption & { id: string })[] {
  return a.options.map((o, i) => ({
    id: o.id,
    label: o.label,
    ...(a.recommended === o.id ? { recommended: true } : {}),
    ...(i === 0 && !REFUSE.has(o.id) ? { primary: true } : {}),
    ...(o.id === "stop" ? { stop: true } : {}),
  }));
}

export const refuses = (id: string) => REFUSE.has(id);

/** Where an ask came from, in words. */
export function askWhere(a: AskView, s: Snapshot): string {
  if (a.task) return `任务 · ${a.task.title}`;
  return streamName(s, a.agent, a.stream);
}

/** A turn that did nothing to tell: it ended well and called no tool. */
export const routine = (t: TurnView) => t.outcome === "completed" && !saidIn(t) && !t.steps.some((s) => s.kind === "tool" || s.kind === "approval");

/** A tool call's input in words: the string values of its JSON, else the text, cut short. */
export function brief(detail: string | undefined, max = 80): string {
  if (!detail) return "";
  let text = detail;
  try {
    const v = JSON.parse(detail) as unknown;
    if (v && typeof v === "object") {
      const strings = Object.values(v as Record<string, unknown>).filter((x): x is string => typeof x === "string" && !!x.trim());
      if (strings.length) text = strings.join(" · ");
    } else if (typeof v === "string") text = v;
  } catch {}
  text = text.replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Where a task came from, in words: a stream it names reads as that stream. */
export const originOf = (s: Snapshot, agent: string, origin?: string) => (origin ? (origin === "chat" ? "你" : (s.streams.find((x) => x.agent === agent && x.id === origin)?.title ?? origin)) : undefined);

export const agentOf = (s: Snapshot, id: string) => s.agents.find((a) => a.id === id);

// Memory.

/** A name followed by Chinese: a space after a Latin end ("工作 PA 记下的"), none after a Chinese one. */
export const nameThen = (name: string, rest: string) => (/[A-Za-z0-9]$/.test(name) ? `${name} ${rest}` : `${name}${rest}`);

/** Who wrote a line or a version, from the agent's side: 它 / 你 / 整理 / 系统. */
export function writerWord(by: MemoryWriter, agent: string): string {
  return by === "turn" ? agent : by === "owner" ? "你" : by === "job" ? "每日整理" : "系统";
}

/** Which agent wrote something, by name: whose turn it was, or else `usual`, the one whose notes they are. One that is gone has no name. */
export const authorIn = (s: Snapshot, usual: string) => (x?: { agent?: string }): string => (x?.agent === undefined ? usual : (agentOf(s, x.agent)?.name ?? s.removed.find((r) => r.id === x.agent)?.name ?? "agent"));
export type Author = ReturnType<typeof authorIn>;

/** Where a line came from, in one line: "工作 PA 记下的 · 今天 14:07". */
export function lineSource(l: MemoryLine, author: Author, now: number): string {
  if (!l.via) return "记录开始前就有";
  const when = `${dayWord(l.via.at, now)} ${hm(l.via.at)}`;
  const what = l.via.kind === "turn" ? nameThen(author(l.via), "记下的") : l.via.kind === "owner" ? (l.was.length ? "你改的" : "你写的") : l.via.kind === "job" ? "每日整理时改的" : l.via.id.startsWith("start-") ? "新建时带来的" : "系统写的";
  return `${what} · ${when}`;
}

/** The lines that say something. */
export const textLines = (n: MemoryNote) => n.lines.filter((l) => l.kind === "text" && l.id !== null);

/** A note's name on screen: the entry note is 总览. */
export const noteName = (n: MemoryNote) => (n.entry ? "总览" : n.key === SELF_NOTE ? SELF_WORD.title : n.title || n.key);

/** 「它是谁」: who an agent is, a note it reads whole in all its conversations. */
export const SELF_WORD = {
  title: "它是谁",
  about: "它每次开始干活前都会整篇读一遍，和别人说话时也是。你写的标着「固定」，它照做，要改会先问你；它也会写下自己摸出来的做法",
  empty: "写下它该是什么样：怎么说话、怎么称呼你、做事的分寸",
  /** What a new agent starts with, for the owner to change before it is made. */
  start: ["- 像熟人发消息那样说话，口语、自然，不打官腔", "- 先说结果，再说过程；拿不准的地方点明是哪一处", "- 闲聊就顺着接，不硬给结论，也不推销功能"].join("\n"),
  field: "它是谁（可不填）",
  hint: "每行一条。建好后它每次开始干活前都会读，你写的它照做；以后在「记忆」里改",
  carried: "「它是谁」总会跟着带过来",
  long: `「它是谁」太长了，最多 ${SELF_MAX} 个字`,
};

/** What a finding is, in a few words, and the line under it; null: a kind this app does not know (an older daemon's). */
export function findingWord(f: MemoryFinding, notes: MemoryNote[]): { title: string; sub: string } | null {
  const name = (path?: string) => {
    const n = notes.find((x) => x.key === path);
    return n ? noteName(n) : (path ?? "");
  };
  switch (f.kind) {
    case "stale":
      return { title: "可能过时", sub: `「${name(f.path)}」${f.days ?? 0} 天没变，也没人确认过` };
    case "unsourced":
      return { title: "说不清出处", sub: "整理时没找到这条是从哪来的" };
    case "entry_over_budget":
      return { title: "总览太长", sub: `每次开始都要读它，现在约 ${f.tokens ?? 0} token，上限 ${f.budget ?? 0}` };
    case "note_too_large":
      return { title: "一份笔记太长", sub: `「${name(f.path)}」约 ${f.tokens ?? 0} token，上限 ${f.budget ?? 0}` };
    case "stray_file":
      return { title: "不是笔记的文件", sub: f.path ?? "" };
    default:
      return null;
  }
}

/** Find a line by its id across notes. */
export function lineById(notes: MemoryNote[], id: string, path?: string): { note: MemoryNote; line: MemoryLine } | null {
  for (const note of notes) {
    if (path && note.key !== path) continue;
    const line = note.lines.find((l) => l.id === id);
    if (line) return { note, line };
  }
  return null;
}

// Projects.

/** What a project is called: the one about the owner is 我. */
export const projectName = (p: ProjectView) => [p.kind === "owner" ? "我" : p.name, onOf(p)].filter(Boolean).join(" · ");

export const todoMount = (p: ProjectView) => p.mounts.find((m) => m.plugin === "todo");
export interface TodoItem {
  p: ProjectView;
  t: TodoView;
}
/** What there is to do in a project; about the owner, also what is theirs to do in the other projects of the same computer. */
export function todosFor(s: Snapshot, p: ProjectView): TodoItem[] {
  const of = (p: ProjectView) => (todoMount(p)?.items ?? []).map((t) => ({ p, t }));
  if (p.kind !== "owner") return of(p);
  const others = s.projects.filter((x) => x.kind !== "owner" && !x.archivedAt && hostOf(x.id)[0] === hostOf(p.id)[0]);
  return [...of(p), ...others.flatMap(of).filter((x) => x.t.by === "owner")];
}
/** Who does it, as the owner reads it; `agent`: which one, by name. */
export const doesWord = (by: TodoBy, agent = "agent") => (by === "owner" ? "你做" : nameThen(agent, "做"));
/** pa-home's own plugins, by what is in them. */
const ownMount: Record<OwnPlugin | "memory", string> = { todo: "待办", memory: "笔记" };
/** What hangs on a project, by name, after a verb: "挂上待办", "挂上 notes". */
export const mountThen = (verb: string, m: { plugin: OwnPlugin | "memory" } | { plugin: GivenPlugin["plugin"]; name: string }) => (!("name" in m) ? `${verb}${ownMount[m.plugin]}` : /^[A-Za-z0-9]/.test(m.name) ? `${verb} ${m.name}` : `${verb}${m.name}`);

/** What of an agent's can hang on a project: its servers, and the installed plugins that have some. What else a plugin has is had everywhere. */
export interface Hangable {
  m: GivenPlugin;
  /** On a page of one computer's: not also which computer. */
  name: string;
  on: boolean;
  /** It hangs there, and is private. */
  private: boolean;
  /** Whose it is, and what. */
  line: string;
  /** What it has of its own there, and how it stands with that. */
  own?: OwnValues["own"];
  ownLine?: string;
  takes: Takes;
}
/** What it can be given on a project alone. */
export interface Takes {
  /** 请求头 or 环境变量, or the values of an installed plugin. */
  what: string;
  /** Those it is known to take, and those of them the agent has it with everywhere. */
  names: string[];
  usual: string[];
  /** The owner can name others. */
  more: boolean;
  example: string;
  /** A value is one line. */
  line?: true;
  /** Two names of one thing. */
  same(a: string, b: string): boolean;
}
const alike = (a: string, b: string) => a === b;
/** A header is the same one however it is written. */
const alikeHeader = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const takesOf = (p: PluginView): Takes => (p.kind === "url" ? { what: "的请求头", names: p.values, usual: p.values, more: true, example: "Authorization", line: true, same: alikeHeader } : { what: "的环境变量", names: p.values, usual: p.values, more: true, example: "API_KEY", same: alike });
const takesOfUse = (u: PackageUse, p: PackageView | undefined): Takes => ({ what: "要的值", names: [...new Set([...(p?.needs ?? []), ...u.values])], usual: u.values, more: false, example: "", same: alike });
/** What one has of its own somewhere, with what is not well there; `parts`: those of a package that are for that project, where they are not shown beside it. */
export function ownLine(own: NonNullable<OwnValues["own"]>, parts: PartView[] = []): string {
  const names = own.names.join("、");
  if (own.lost) return `单独给的 ${names} 要重新填，填好之前这里用不了它`;
  const why = own.state === "failed" ? own.detail?.split("\n")[0] : undefined;
  const waits = parts.filter((p) => WAITS.includes(p.state)).map((p) => p.name);
  const off = own.state && OFF.includes(own.state) ? `${pluginLine({ state: own.state })}${why ? `：${why}` : ""}` : waits.length ? `${waits.join("、")} 还用不了，去插件页看` : "";
  return `单独给了 ${names}${off ? `，${off}` : ""}`;
}
/** With those it does not work there. */
export const ownOff = (x: Hangable) => !!x.own && (x.own.lost || x.own.state === "failed");
/** To give one values of its own, or others. */
export const ownWord = (has: boolean) => (has ? "改单独的值" : "单独填值");
/** The parts of an agent's package that are for one project alone. */
const partsAt = (s: Snapshot, m: GivenPlugin, project: string) => (m.plugin === "package" ? s.parts.filter((p) => p.agent === m.agent && p.plugin === m.name && p.project === project) : []);
export function hangable(s: Snapshot, p: ProjectView): Hangable[] {
  const at = (m: GivenPlugin) => p.mounts.find((x) => x.plugin === m.plugin && x.agent === m.agent && x.name === m.name);
  return s.agents
    .filter((a) => p.agents.includes(a.id))
    .flatMap((a) => [
      ...s.uses.filter((u) => u.agent === a.id && s.packages.find((x) => x.id === u.package)?.servers.length).map((u) => ({ m: { plugin: "package" as const, agent: a.id, name: u.package }, name: hostOf(u.package)[1], use: u.on, what: "的插件", takes: takesOfUse(u, s.packages.find((x) => x.id === u.package)) })),
      ...s.plugins.filter((x) => x.agent === a.id).map((x) => ({ m: { plugin: "server" as const, agent: a.id, name: x.name }, name: x.name, use: x.on, what: "的 MCP 服务器", takes: takesOf(x) })),
    ].map(({ m, name, use, what, takes }) => {
      const there = at(m);
      const own = there && "own" in there ? there.own : undefined;
      return { m, name, on: !!there, private: !!there?.private, line: `${nameThen(a.name, what)}${use ? "" : "，停用了"}`, takes, ...(own ? { own, ownLine: ownLine(own, partsAt(s, m, p.id)) } : {}) };
    }));
}

/** Of the projects something hangs on, those where it is of use: not the ones put away. */
export const hangsOn = (s: Snapshot, mounts: HungOn[]) => s.projects.filter((p) => mounts.some((m) => m.project === p.id) && !p.archivedAt);
/** A project as a place, to one of the agents that are in it. */
export const placeName = (p: ProjectView) => (p.kind === "home" ? "它自己" : `「${p.kind === "owner" ? "我" : p.name}」`);
/** What is done to make it private, or not any more. */
export const privateWord = (to: boolean) => (to ? "设为私密" : "不再私密");
/** The same of one thing somewhere, about to be done or done: "把「我」的笔记设为私密". */
export const privateThen = (where: string, m: Parameters<typeof mountThen>[1], to: boolean, done = false) => nameThen(mountThen(`把${where}的`, m), to ? (done ? "设成了私密" : "设为私密") : done ? "改成了不再私密" : "改成不再私密");
/** Where it hangs, unless it is where everything new does: with the agent itself, and nowhere else. On projects the agent has not open it is there, and waits. */
export function hangsLine(s: Snapshot, a: AgentView, mounts: HungOn[]): string | undefined {
  const on = hangsOn(s, mounts);
  if (!on.length) return "没挂在任何项目上，它的工具现在用不了。在项目页里挂上";
  if (on.every((p) => p.kind === "home")) return undefined;
  return `挂在${on.map(placeName).join("、")}${on.some((p) => p.kind !== "project" || a.projects.includes(p.id)) ? "" : "，agent 打开项目后才能用"}`;
}

/** Which project something is for; nothing for what is the agent's own. */
export function forProject(s: Snapshot, id: string | undefined): string | undefined {
  const p = s.projects.find((x) => x.id === id);
  return !p || p.kind === "home" ? undefined : placeName(p);
}

/** Under an item: who does it, whose words it is, and since when: "你做 · 生活 PA 记下的 · 今天 12:20". */
export function todoLine(t: TodoView, author: Author, now: number): string {
  const when = (ms: number) => `${dayWord(ms, now)} ${hm(ms)}`;
  return [doesWord(t.by, author(t)), t.from === undefined ? "你写的" : nameThen(author({ agent: t.from }), "记下的"), t.doneAt ? `${when(t.doneAt)}做完` : when(t.at)].join(" · ");
}

/** Under its name in the list: where it stands, or what is in it, and how much is to do. */
export function projectLine(p: ProjectView, s: Snapshot): string {
  const notes = p.mounts.find((m) => m.plugin === "memory");
  const lines = notes?.lines ? `${notes.lines} 条` : "";
  const n = todosFor(s, p).filter((x) => !x.t.doneAt).length;
  const toDo = n ? `${n} 件待办` : "";
  if (p.kind === "owner") return ["关于你的事", lines, toDo].filter(Boolean).join(" · ") + (lines || toDo ? "" : " · 还没写什么");
  return [...(p.status ? [p.status.text, `${dayWord(p.status.at, s.now)} ${hm(p.status.at)}`] : ["还没有现状", lines]), toDo].filter(Boolean).join(" · ");
}

/** Where it stands, of one that was not put away: of that it does not matter any more. */
export const standsNow = (p: ProjectView) => (p.archivedAt ? undefined : p.status);
/** For how many days nobody wrote it anew, or said that it is still so, when that is long. */
export const untouched = (p: ProjectView) => standsNow(p)?.stale;
/** That, after 现状. */
export const untouchedWord = (st: { stale?: number; confirmed?: number }) => (st.confirmed ? `你说还是这样已经 ${st.stale} 天了` : `${st.stale} 天没更新`);

/** Which agents have it open now; empty: none. */
export const inHand = (s: Snapshot, p: ProjectView) => {
  const names = s.agents.filter((a) => a.projects.includes(p.id)).map((a) => a.name);
  return !names.length ? "" : p.agents.length === 1 ? "正开着它" : nameThen(names.join("、"), "开着它");
};

/** What an agent has open, by name: some, and how many more. */
export function openWord(a: AgentView, s: Snapshot, most = 2): string {
  const names = a.projects.flatMap((id) => s.projects.find((p) => p.id === id)?.name ?? []);
  if (!names.length) return "";
  return `开着${names.slice(0, most).map((n) => `「${n}」`).join("")}${names.length > most ? `等 ${names.length} 个项目` : ""}`;
}

// Grants.

/** Who a grant is for: the agent, its workers of one profile, or it in one of its conversations with others. */
export function grantWho(g: GrantView, agent: string, s: Snapshot): string {
  if (g.worker) return nameThen(agent, `的 worker（${g.worker}）`);
  const x = g.apart;
  return x ? nameThen(agent, `在和「${"contact" in x ? x.contact : streamName(s, g.agent, x.group)}」的对话里`) : agent;
}

/** What a grant lets through, as the approvals name it: a tool, or a runtime's own permission; where, when it is good in one project alone. */
export function grantWhat(g: GrantView, s: Snapshot): string {
  const what = g.tool ?? (g.runtime ? `运行环境的 ${g.runtime}` : g.what);
  if (!g.project) return what;
  const p = s.projects.find((x) => x.id === g.project);
  return `${!p ? "一个找不到的项目" : p.kind === "home" ? "它自己那里" : placeName(p)}的 ${what}`;
}

/** How it came to be: "12 月 20 日你在「把周会挪到周三上午」时选了以后都允许". */
export function grantSource(g: GrantView, s: Snapshot): string {
  if (!g.at) return "早先答应的，那时还不记谁、什么时候";
  const who = g.by === s.owner.id ? "你" : (g.by ?? "有人");
  const title = g.ask?.title ? (g.ask.title.length > 28 ? `${g.ask.title.slice(0, 27)}…` : g.ask.title) : undefined;
  return title ? `${dayWord(g.at, s.now)}${who}在「${title}」时选了以后都允许` : `${dayWord(g.at, s.now)}${who}选了以后都允许`;
}

/** Asks for a call the owner turned down, newest first. */
export const refusedAsks = (s: Snapshot) =>
  s.asks.filter((a) => (a.kind === "tool" || a.kind === "approval") && a.decision.state === "answered" && !!a.decision.choice && REFUSE.has(a.decision.choice)).sort((a, b) => (b.decision.state === "answered" ? b.decision.at : 0) - (a.decision.state === "answered" ? a.decision.at : 0));

/** "你拒绝了，并让它停下 · 昨天 17:20" */
export function refusalLine(a: AskView, now: number): string {
  const d = a.decision;
  if (d.state !== "answered") return "";
  return `${d.choice === "stop" ? "你拒绝了，并让它停下" : "你拒绝了"} · ${dayWord(d.at, now)} ${hm(d.at)}`;
}

// Runtimes.

/** A runtime an agent could run on now. */
export const usable = (r: RuntimeView) => r.install?.state === "available" && r.auth?.state !== "logged_out";

/** One that surely works: signed in, or with nothing to sign in to. */
export const ready = (r: RuntimeView) => usable(r) && r.auth?.state !== "unknown";

/** What stands in the way of using it; null: nothing known. */
export function stuckWord(r: RuntimeView): string | null {
  if (r.install?.state === "not_found") return "没装";
  if (r.install?.state === "unsupported") return "这个版本用不了";
  if (r.auth?.state === "logged_out") return "没登录";
  return r.auth?.state === "unknown" ? "看不出登没登录" : null;
}

/** Its state, as a glyph. One nobody uses waits for no one. */
export function runtimeStatus(r: RuntimeView, used: boolean): Status {
  if (r.job?.state === "running") return r.job.ask || r.job.url ? "waiting" : "live";
  if (r.install?.state === "unsupported") return "failed";
  if (r.install?.state !== "available") return "planned";
  return r.auth?.state !== "logged_out" ? "done" : used ? "waiting" : "planned";
}

/** The line under a runtime's name: its version, who is signed in, what is newer. */
export function runtimeLine(r: RuntimeView): string {
  const i = r.install;
  if (!i) return "正在看装没装";
  if (i.state === "not_found") return "没装";
  if (i.state === "unsupported") return i.required ? `装的是 ${i.installed ?? "旧版"}，要 ${i.required} 以上才能用` : `用不了：${i.reason}`;
  const parts = [i.bundled ? "daemon 自带" : (i.version ?? "装了")];
  if (r.auth?.state === "logged_in") parts.push(`${r.auth.email ?? "已登录"}${r.auth.plan ? `（${r.auth.plan}）` : ""}`);
  if (r.auth?.state === "logged_out") parts.push("没登录");
  if (r.auth?.state === "unknown") parts.push("看不出登没登录");
  if (r.update) parts.push(`有新版 ${r.update.latest}`);
  return parts.join(" · ");
}

const REASON: Record<string, string> = {
  timed_out: "等太久了，没等到结果",
  download_failed: "下载没成功，看看网络",
  non_script_response: "下载到的不是安装程序，网络可能被拦了",
  checksum_mismatch: "下载到的文件和官方的对不上，没有用它",
  installer_failed: "它的安装程序报了错",
  not_found_after_install: "装完了却找不到它",
  unusable_after_install: "装完了却跑不起来",
  platform: "它不支持这个系统",
  requires_privileges: "要管理员权限，得你自己在终端里装",
  requires_gui: "要在它自己的窗口里装",
  missing_tool: "缺了安装要用的工具",
  line_required: "先选一个版本",
  bundled: "daemon 自带，不用装",
  rejected: "对方没有接受",
  not_logged_in: "走完了，但还是没登录",
  interaction_failed: "登录中途断了",
  still_logged_in: "退出之后它还是登录着",
  unchanged: "升级跑完了，版本没变",
  package_manager: "它是用包管理器装的，要用包管理器升级",
};
/** Why the daemon could not do something to a runtime; oar's own word where there is none here. */
export const reasonOf = (reason: string | undefined) => (reason ? (REASON[reason] ?? `没做成（${reason}）`) : "没做成");

const DOING: Record<RuntimeJob["kind"], string> = { install: "正在安装", login: "正在登录", logout: "正在退出登录", upgrade: "正在升级" };
const DONE: Record<RuntimeJob["kind"], string> = { install: "装好了", login: "登录好了", logout: "已经退出登录", upgrade: "升级好了" };
const FAILED: Record<RuntimeJob["kind"], string> = { install: "没装上", login: "没登录上", logout: "没退出", upgrade: "没升级成" };

/** What is being done to a runtime, or how it ended. */
export function jobWord(j: RuntimeJob): string {
  if (j.state === "running") {
    if (j.kind === "login" && (j.ask || j.url)) return j.ask ? "登录要你填一项" : j.code ? "在打开的页面里填这个码" : "在浏览器里登录，登好了这里会自己接上";
    return j.step && j.step.of > 1 ? `${DOING[j.kind]}，第 ${j.step.index + 1} 步，共 ${j.step.of} 步` : DOING[j.kind];
  }
  if (j.state === "cancelled") return "登录停下了";
  if (j.state === "failed") return `${FAILED[j.kind]}：${reasonOf(j.reason)}`;
  return j.version ? `${DONE[j.kind]}，现在是 ${j.version}` : DONE[j.kind];
}

/** After a model's name: whose it is, or that it is what the runtime takes by itself. */
export const modelNote = (m: ModelView) => [m.default ? "它的默认" : "", m.provider ?? ""].filter(Boolean).join(" · ") || undefined;

const EFFORTS: Record<string, string> = { none: "不思考", minimal: "最少", low: "低", medium: "中", high: "高", xhigh: "很高", max: "最高" };
/** A level of thinking, by the runtime's id; one this does not know, by the runtime's name for it. */
export const effortWord = (id: string, name?: string) => EFFORTS[id] ?? name ?? id;

const TIERS: Record<string, string> = { fast: "快速", priority: "优先", flex: "弹性" };
/** A service tier, by the runtime's id; one this does not know, by the runtime's name for it. */
export const tierWord = (id: string, name?: string) => TIERS[id] ?? name ?? id;

/** What a field of an agent's settings takes. */
export function fieldWord(f: AgentField): string {
  switch (f) {
    case "name":
      return "起个名字，最多 40 个字";
    case "runtime":
      return "选一个运行时";
    case "cwd":
      return "要一个 agent 所在的电脑上已经有的目录，从 / 或 ~ 写起";
    default:
      return "这个不行，换一个";
  }
}

/** What an install will do, in a line above its commands. */
export const planWord = (p: InstallPlanView) => (p.ok ? "会在 agent 所在的电脑上运行它的官方安装程序：" : p.steps?.length ? `${reasonOf(p.reason)}：` : reasonOf(p.reason));

export const bridgeName: Record<BridgeKind, string> = { telegram: "Telegram", wechat: "微信", lark: "飞书" };

/** Working and yours is done; what needs you waits; the rest is held or not begun. */
export function bridgeStatus(b: BridgeView): Status {
  if (b.state === "expired" || b.login) return "waiting";
  if (b.state === "none") return "planned";
  if (b.state === "stopped" || outOfReach(b)) return "held";
  if (b.state === "trying" || b.connection?.state === "connecting") return "live";
  return b.linked ? "done" : "waiting";
}

/** Since when it cannot be reached; null: it can, or nobody tried yet. */
export const outOfReach = (b: BridgeView): number | null => (b.connection && b.connection.state !== "connected" ? (b.connection.downSince ?? null) : null);

/** How long a messenger is out of reach before 现在 tells of it: most of the time it is back by then. */
const BLIP_MS = 60_000;

/** The messengers nothing comes through, though one would think so: refused, or out of reach for a while. */
export const deafBridges = (s: Snapshot, inScope: (agent: string) => boolean = () => true) =>
  s.bridges.filter((b) => inScope(b.agent) && (b.state === "expired" || s.now - (outOfReach(b) ?? s.now) >= BLIP_MS));

/** Said on 现在 of one of them. */
export function deafWord(b: BridgeView, s: Snapshot): string {
  const name = nameThen(agentOf(s, b.agent)?.name ?? b.agent, `的${/^[A-Za-z]/.test(bridgeName[b.bridge]) ? " " : ""}${bridgeName[b.bridge]}`);
  if (b.state === "expired") return nameThen(name, `${expiredWord[b.bridge]}，那边的消息收不到`);
  return nameThen(name, `从 ${hm(outOfReach(b)!)} 起连不上，那边的消息收不到`);
}

/** The platform refused the account. */
const expiredWord: Record<BridgeKind, string> = { telegram: "口令失效了", wechat: "登录失效了", lark: "应用连不上了" };

/** One line for a messenger: whose bot it is, and whether it works. */
export function bridgeLine(b: BridgeView, now: number): string {
  const who = b.account?.username ? `@${b.account.username}` : (b.account?.name ?? "");
  const with_ = (t: string) => (who ? `${who} · ${t}` : t);
  const c = b.connection;
  if (c && outOfReach(b) && b.state !== "expired") {
    const tried = (c.failures ?? 0) > 1 ? `，试了 ${c.failures} 次` : "";
    return with_(`从 ${hm(c.downSince!)} 起连不上${tried}，${c.state === "down" && c.retryAt && c.retryAt - now > 90_000 ? `${hm(c.retryAt)} 再试` : "一直在重试"}`);
  }
  switch (b.state) {
    case "none":
      if (b.login) return "正在接";
      return { telegram: "没接上。要先建一个机器人", wechat: "没接上。用微信扫个码就行", lark: "没接上。要先建一个飞书应用" }[b.bridge];
    case "expired":
      return with_({ telegram: "口令失效了，换一个新的", wechat: "登录失效了，要重新扫码", lark: "应用连不上了：看看密钥对不对、长连接开了没有" }[b.bridge]);
    case "stopped":
      return with_("agent 停着，这会儿没在收");
    case "trying":
      return with_("正在连");
    case "open":
      if (c?.state === "connecting") return with_("正在连");
      return with_(b.linked ? "连着，和这里是同一段对话" : "接上了，还不知道哪个是你");
  }
}

/** Why the last message there did not go out. */
export function unsentWord(b: BridgeView): string {
  if (!b.unsent) return "";
  const when = `${hm(b.unsent.at)} 有一条没发出去`;
  switch (b.unsent.why) {
    case "window_closed":
      return `${when}：要你先在${bridgeName[b.bridge]}里写一句，它才能回`;
    case "disconnected":
      return `${when}：账号用不了了`;
    case "refused":
      return `${when}：${bridgeName[b.bridge]}不收这条`;
    case "unavailable":
      return `${when}，会再试`;
  }
}

export function loginWord(l: NonNullable<BridgeView["login"]>): string {
  if (l.code === "wrong") return "数字不对，再看一眼手机上的";
  if (l.code === "needed") return "手机上显示了一个数字，填到这里";
  switch (l.state) {
    case "waiting":
      return "用你的微信扫这个码。谁扫，它就认谁是主人";
    case "scanned":
      return "扫到了，在手机上点确认";
    case "confirmed":
      return "确认了，马上就好";
    case "expired":
      return l.problem === "code_blocked" ? "数字错了太多次，换一个码重来" : "这个码过期了";
    case "cancelled":
      return "停下了";
    case "failed":
      return l.problem === "bound_elsewhere" ? "这个微信机器人已经接在别的程序上了" : "微信没给出账号，换一个码再试";
  }
}

/** The turns two agents spent on each other since the owner last looked. */
export const budgetWord = (b: NonNullable<ContactView["budget"]>) => (b.parked ? `它们自己聊了 ${b.turns} 轮，先停下了` : `你上次看过之后聊了 ${b.turns} 轮，到 ${b.limit} 轮会停下等你`);

export const askModeWord: Record<AskMode, string> = { never: "不用问你", writes: "会改东西的先问你", always: "每次都先问你" };

export function pluginStatus(p: { state: PartState }, hung = true): Status {
  switch (p.state) {
    case "ready":
      return "done";
    case "idle":
      return hung ? "done" : "planned";
    case "starting":
      return "live";
    case "needs_login":
    case "needs_setup":
    case "needs_approval":
      return "waiting";
    case "failed":
      return "failed";
    case "disconnected":
    case "stopped":
      return "held";
    case "off":
    case "unsupported":
      return "planned";
  }
}

/** How a server stands, in a line. `hung`: it hangs on a project where it is of use. */
export function pluginLine(p: Pick<PluginView, "state" | "tools" | "late" | "retryAt" | "login" | "missing">, hung = true): string {
  const tools = p.tools === undefined ? "" : `，${p.tools} 个工具`;
  switch (p.state) {
    case "ready":
      return `接着${tools}`;
    case "idle":
      return `接好了${tools}${hung ? "，用到时会启动" : ""}`;
    case "starting":
      return "正在接，第一次可能要下载，慢一点";
    case "disconnected":
      return `断开了${tools}，下次用到会重连`;
    case "failed":
      return p.late ? "启动了，但一直没有回应。它要是后来答了，会自己接上" : `没接上${p.retryAt ? `，${hm(p.retryAt)} 之后用到会再试` : ""}`;
    case "needs_login":
      return p.login === "done" ? "登录不够用了，要重新登录" : "要登录才能用";
    case "needs_setup":
      return `读不出存着的 ${(p.missing ?? []).join("、")}，要重新填一下`;
    case "stopped":
      return "agent 停着，没在用";
    case "off":
      return "停用了，agent 看不到它的工具";
  }
}

/** The tools of a server that cannot be used, and why. */
export function unusableLine(p: Pick<PluginView, "unusable">): string | undefined {
  if (!p.unusable) return undefined;
  const n = p.unusable.length;
  return `${n ? `${n} 个工具用不了` : "有的工具用不了"}：它们自己有一个字段叫 ${PROJECT_FIELD}，和用来说「给哪个项目用」的那个重名${n ? `（${p.unusable.join("、")}）` : ""}`;
}

/** A server of an installed plugin by name; of one that is for a project alone, with that. */
export function partName(s: Snapshot, p: PartView): string {
  const of = p.project === undefined ? undefined : s.projects.find((x) => x.id === p.project);
  return `${p.name ?? ""}${of ? `（只给${placeName(of)}）` : ""}`;
}

/** How a server of an installed plugin stands. */
export function partLine(p: PartView): string {
  if (p.state === "needs_approval") return "要在 agent 所在的电脑上运行程序，你看过才让它跑";
  if (p.state === "unsupported") return "这一样这里用不了";
  if (p.state === "needs_setup") return `还差 ${(p.missing ?? []).join("、")}`;
  return pluginLine({ ...p, state: p.state });
}

/** Of one that is private wherever it is hung. */
export const PRIVATE_FIRST = "挂到哪都默认私密";

const partKind: Partial<Record<string, string>> = { code: "代码", hooks: "钩子", commands: "命令", agents: "子 agent", mcp: "MCP 服务器", skill: "技能", skills: "技能目录", instructions: "说明", bin: "程序" };
/** What of a plugin nobody will have, whatever it is given. */
export function partProblem(p: PackageView["problems"][number]): string {
  const what = `${partKind[p.kind] ?? p.kind}${p.name ? ` ${p.name}` : ""}`;
  return p.state === "unsupported" ? `${what}：这里不支持，不会用到` : `${what}：读不懂，用不了${p.detail ? `（${p.detail}）` : ""}`;
}

/** What is in a plugin, counted. */
export function packageHolds(p: PackageView): string {
  const parts = [p.skills.length ? `${p.skills.length} 个技能` : "", p.servers.length ? `${p.servers.length} 个 MCP 服务器` : "", p.code ? "在 daemon 里运行的代码" : "", p.instructions ? "给 agent 的说明" : ""].filter(Boolean);
  return parts.length ? `带着 ${parts.join("、")}${p.needs.length ? `，要填 ${p.needs.join("、")}` : ""}` : "里面没有这里能用的东西";
}

/** Its code, in a line: approved, or not yet run. */
export const codeLine = (p: PackageView, now: number): string =>
  p.code?.trusted ? `它的代码在 daemon 里运行，${dayWord(p.code.trusted.at, now)} ${hm(p.code.trusted.at)} 批准的` : "它带着代码，要在 daemon 里运行。批准以前不会运行，它的工具也用不了";

/** A setting by the name the plugin gave it. */
export const settingName = (s: PluginSetting) => s.label ?? s.name;

/** Why a setting's options are not listed, by what the daemon said. */
export const optionsWord: Record<Exclude<SettingOptions, { options: unknown }>["problem"] | "no_daemon", string> = {
  untrusted: "批准它的代码以后才列得出来",
  not_running: "agent 运行着才列得出来",
  failed: "没列出来",
  not_found: "它的代码没有列这一项",
  no_daemon: "没列出来，daemon 没回话",
};

export const packageName = (s: Snapshot, id: string) => s.packages.find((p) => p.id === id)?.name ?? hostOf(id)[1];

const WAITS: PartState[] = ["needs_login", "needs_setup", "needs_approval", "failed"];
const OFF: PartState[] = ["needs_login", "needs_setup", "failed"];
/** Servers given by hand that do not work, and wherever a plugin has values of its own and does not work with them, or lost them: of a server that is off as a whole not also that. */
export function serversOff(s: Snapshot, agent: (id: string) => boolean): Trouble[] {
  const mine = s.plugins.filter((p) => agent(p.agent));
  const lost = (m: GivenPlugin, name: string, mounts: HungOn[]) =>
    hangsOn(s, mounts).flatMap((p): Trouble[] => {
      const own = mounts.find((x) => x.project === p.id)?.own;
      const bad = own?.lost || (own?.state && OFF.includes(own.state));
      return own && bad ? [{ id: `own/${m.agent}/${m.plugin}/${m.name}/${p.id}`, status: own.lost ? "waiting" : pluginStatus({ state: own.state! }), text: `插件 ${name} 在${p.kind === "home" ? "它自己那里" : placeName(p)}：${ownLine(own)}`, ...(own.detail ? { said: own.detail } : {}) }] : [];
    });
  return [
    ...mine.flatMap((p): Trouble[] => (OFF.includes(p.state) ? [{ id: `plugin/${p.name}`, at: p.since, status: pluginStatus(p), text: `插件 ${p.name}：${pluginLine(p)}`, said: p.detail }] : p.on ? lost({ plugin: "server", agent: p.agent, name: p.name }, p.name, p.mounts) : [])),
    ...s.uses.filter((u) => agent(u.agent) && u.on && !u.problem).flatMap((u) => lost({ plugin: "package", agent: u.agent, name: u.package }, packageName(s, u.package), u.mounts)),
  ];
}
/** What of an agent's installed plugins waits for the owner, or does not work. */
export const partsOff = (s: Snapshot, agent: (id: string) => boolean): PartView[] => s.parts.filter((p) => p.plugin !== "mcp" && agent(p.agent) && WAITS.includes(p.state));

/** An extension of the app, in a glyph and a line. */
export const extensionStatus = (x: ExtensionState): Status => (x.state === "running" ? "done" : x.state === "failed" ? "failed" : "held");
export const extensionLine = (x: ExtensionState): string => (x.state === "running" ? "用着" : x.state === "failed" ? "没能启动，它的页面不在" : `没有用它：它是给${x.api ? ` ${x.api} 版的` : "另一版"}扩展接口做的，这里是 ${API} 版`);

/** Why a source could not be read. */
export function sourceWord({ reason, detail }: NonNullable<SourceView["problem"]>): string {
  if (reason === "not_found") return "那里没有 index.json，看看网址对不对";
  if (reason === "invalid") return "那里的 index.json 读不懂";
  if (reason === "too_large") return "那里的 index.json 太大了";
  return `连不上：${detail}`;
}
/** Why an extension did not go in; for `failed`, what it said comes under it. */
export function notInWord(why: NotIn["why"]): string {
  switch (why) {
    case "not_found":
      return "来源里已经没有它了";
    case "invalid":
      return "来源的 index.json 读不懂了";
    case "too_large":
      return "它太大了";
    case "damaged":
      return "下载到的跟来源里写的对不上，可能传坏了或者被换过";
    case "other":
      return "下载到的是另一个扩展";
    case "unreachable":
      return "没下载下来，过一会再试";
    case "no_daemon":
      return "daemon 没回话";
    case "older":
      return "装过一样新或更新的，发布它的人要把 build 加大";
    case "unsigned":
      return "它没用 pa-home 公开的钥匙签过，应用不收";
    default:
      return "它没启动起来";
  }
}

/** An installed plugin in an agent, in a glyph and a line. */
export function useStatus(u: PackageUse, parts: PartView[], a: AgentView, hung = true): Status {
  if (!u.on) return "planned";
  if (u.problem) return "failed";
  if (!a.up) return "held";
  if (!parts.length) return hung ? "live" : "planned";
  const all = parts.filter((p) => p.state !== "unsupported").map((p) => pluginStatus(p));
  return (["failed", "waiting", "live", "held"] as const).find((x) => all.includes(x)) ?? "done";
}
export function useLine(u: PackageUse, parts: PartView[], a: AgentView, hung = true): string {
  if (u.problem === "gone") return "它所在的电脑上没装这个，在上面装好就能接着用";
  if (!u.on) return "停用了，agent 看不到它的东西";
  if (u.problem) return "没能装进去";
  if (!a.up) return "agent 停着，没在用";
  // Its servers are only there where it hangs.
  if (!parts.length) return hung ? "正在装进去" : "装好了";
  const n = (kind: string) => parts.filter((p) => p.kind === kind && p.state === "ready").length;
  const tools = parts.reduce((x, p) => x + (p.tools ?? 0), 0);
  const has = [n("skill") ? `${n("skill")} 个技能` : "", tools ? `${tools} 个工具` : "", n("instructions") ? "说明" : ""].filter(Boolean);
  const wants = parts.filter((p) => WAITS.includes(p.state)).length;
  return `${has.length ? `有 ${has.join("、")}` : "还没有能用的"}${wants ? `，${wants} 样要你看一下` : ""}`;
}

/** Why a directory was not installed, by its code. */
export const installWord: Partial<Record<string, string>> = {
  not_found: "那台电脑上没有这个目录",
  no_manifest: "里面没有读得懂的 plugin.json",
  bad_name: "它给自己起的名字不能用，只能是小写字母、数字、- 和 .",
  reserved: "它的名字和 pa-home 自己的一样",
  leads_outside: "里面有个链接指到目录外面",
  too_large: "太大了，最多 300 MB、两万个文件",
  invalid: "这个目录装不了",
  changed: "下载下来的文件和来源列的不一样，没装",
  unreachable: "来源连不上，过一会再试",
};

/** Why a sign-in to a server did not come about, by its code. */
export const signInWord: Partial<Record<string, string>> = {
  not_offered: "这个服务器没有可用的登录方式，看看它的说明是不是要填密钥",
  no_client: "这个服务器要先登记一个客户端，填在下面",
  expired: "登录超时了",
  mismatch: "这个地址不是这次登录的，再看一眼",
  refused: "登录被拒绝了",
  failed: "登录没走通，过一会再试",
};

/** 每 5 小时 / 每周 / 每 30 天, and the model it is for; else the runtime's own name. */
export function windowName(w: QuotaWindow): string {
  const hours = (w.ms ?? 0) / 3_600_000;
  const name = !hours ? w.label : hours === 168 ? "每周" : hours % 24 === 0 ? (hours === 24 ? "每天" : `每 ${hours / 24} 天`) : hours >= 1 ? `每 ${Math.round(hours * 10) / 10} 小时` : w.label;
  return w.of && !name.includes(w.of) ? `${name}（${w.of}）` : name;
}

const momentWord = (at: number, now: number) => `${dayShort(at, now)} ${hm(at)}`;

export const resetWord = (w: QuotaWindow, now: number) => (w.resetsAt === undefined ? "" : `${momentWord(w.resetsAt, now)} 重新开始`);

/** What to expect of a limit at its pace; nothing while it lasts. Used up stops the agent, unless credit goes on or it is one model's. */
export function warningWord(p: Pace, w: QuotaWindow, quota: QuotaView | undefined, now: number): string {
  if (p.level === "ok") return "";
  if (p.level === "soon") return p.at === undefined ? "快用完了" : `照这个速度，${momentWord(p.at, now)} 前后就用完了`;
  if (quota?.credits?.available || quota?.credits?.unlimited) return "用完了，接着用的是额外额度";
  return w.of ? `用完了，重新开始前用不了 ${w.of}` : "用完了，重新开始前它干不了活";
}

export const quotaProblemWord: Record<NonNullable<QuotaView["problem"]>, string> = {
  signed_out: "读不到了，要重新登录这个运行时",
  unsupported: "这种账号或版本不报额度",
  failed: "这次没读到，过一会会再读",
};

/** Beside a runtime's name: when its limits were read, or that it has none to tell. */
export function quotaTitle(r: RuntimeView, now: number): string {
  if (!r.quota) return r.install?.state === "available" ? "它不报额度，或者还没读到" : "没装";
  return r.quota.windows.length ? `${since(r.quota.at, now)}前读的` : "";
}

/** A limit that will not last, as a system notification says it. */
export const quotaAlert = (q: QuotaWarning, now: number) => ({
  title: `${q.runtime.name} 的额度${q.pace.level === "out" ? "用完了" : "快用完了"}`,
  body: `${windowName(q.window)}用了 ${Math.round(q.window.used * 100)}%${q.pace.level === "soon" && q.pace.at !== undefined ? `，${warningWord(q.pace, q.window, q.runtime.quota, now)}` : ""}${q.window.resetsAt ? `，${resetWord(q.window, now)}` : ""}`,
});

/** 23:00 of a day's minutes, and back; null: no time of day. */
export const clockWord = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
export function minutesOf(said: string): number | null {
  const [, h, m] = /^\s*(\d{1,2})\s*[:：.]?\s*(\d{2})?\s*$/.exec(said) ?? [];
  if (h === undefined || Number(h) > 23 || Number(m ?? 0) > 59) return null;
  return Number(h) * 60 + Number(m ?? 0);
}

/** What an agent may do by itself with commands and files. */
export const modeWord: Record<ApprovalMode, { label: string; body: string }> = {
  ask: { label: "先问你", body: "运行时要跑命令、改文件，它自己觉得该问的，都停下来等你" },
  allow: { label: "直接放行", body: "跑命令、改文件都不问，直接做。插件里设了要问的、会放宽它自己权限的，还是会问你" },
  deny: { label: "一律不许", body: "运行时要问才能做的都不做。说话、记笔记、开任务和插件照常" },
};

/** The zones most owners are in; any other is typed. */
export const zones: { id: string; label: string }[] = [
  { id: "Asia/Shanghai", label: "上海" },
  { id: "Asia/Tokyo", label: "东京" },
  { id: "Asia/Singapore", label: "新加坡" },
  { id: "Europe/London", label: "伦敦" },
  { id: "Europe/Berlin", label: "柏林" },
  { id: "America/New_York", label: "纽约" },
  { id: "America/Los_Angeles", label: "洛杉矶" },
];

export const languages: { id: string; label: string }[] = [
  { id: "zh-CN", label: "中文" },
  { id: "en", label: "English" },
  { id: "ja", label: "日本語" },
];

/** What is wrong with a setting the daemon did not take. */
export const settingWord: Partial<Record<keyof Settings, string>> = {
  timeZone: "没有这个时区。写成 Asia/Shanghai 这样",
  language: "没有这种语言",
  quiet: "写成 23:00 这样，开始和结束不能一样",
};

/** Starting at login, by what this machine has for it. */
export const atLoginWord = (h: HostView) => (h.service === null ? "那台电脑上没有 launchd 或 systemd，要自己启动 daemon" : h.service.on ? "每次登录那台电脑，它就跟着起来；出错退出了也会自己再起" : "现在要打开应用才会启动它。启动后关掉应用它也还在");

/** Something that does not work, and since when, if that is known. `said`: what was said of it, as it was. */
export type Trouble = { id: string; at?: number; status: Status; text: string; said?: string };

/** What is wrong with an agent now, then its last turns that came to nothing, newest first. */
export function troublesOf(s: Snapshot, agent: string, turns = 5): Trouble[] {
  const a = agentOf(s, agent);
  const now: Trouble[] = [];
  if (a && awayOf(a)) now.push({ id: "state", status: "held", text: problemWord(a, s) });
  else if (a?.state === "error") now.push({ id: "state", status: "failed", text: problemWord(a, s), said: a.problem?.detail });
  now.push(...serversOff(s, (x) => x === agent));
  for (const u of s.uses) if (u.agent === agent && u.on && u.problem && a) now.push({ id: `package/${u.package}`, status: "failed", text: `插件 ${packageName(s, u.package)}：${useLine(u, [], a)}`, said: u.detail });
  for (const p of partsOff(s, (x) => x === agent)) now.push({ id: `part/${p.plugin}/${p.id}`, at: p.since, status: pluginStatus(p), text: `插件 ${packageName(s, p.plugin)}${p.name ? ` 的 ${partName(s, p)}` : ""}：${partLine(p)}`, said: p.state === "failed" ? p.detail : undefined });
  for (const b of s.bridges)
    if (b.agent === agent && (b.state === "expired" || outOfReach(b) || b.unsent)) now.push({ id: `bridge/${b.bridge}`, at: outOfReach(b) ?? b.unsent?.at, status: b.state === "expired" ? "waiting" : outOfReach(b) ? bridgeStatus(b) : "failed", text: `${bridgeName[b.bridge]}：${b.state === "expired" || outOfReach(b) ? bridgeLine(b, s.now) : unsentWord(b)}`, said: b.state === "expired" || outOfReach(b) ? b.connection?.error : b.unsent?.said });
  const failed = s.turns.filter((t) => t.agent === agent && ["failed", "stalled", "exited"].includes(t.outcome ?? "")).slice(0, turns);
  return [...now, ...failed.map((t): Trouble => ({ id: `turn/${t.id}`, at: t.startedAt, status: "failed", text: `${reasonWord[t.reason]}触发的一轮：${t.outcome === "stalled" ? "无响应，已停止" : t.outcome === "exited" ? "运行时退出" : "失败"}`, said: t.failure }))];
}

/** How an agent's move to another computer went. */
export function movedWord(r: Moved, name: string, to: string, from: string): string {
  if (r.ok) return `「${name}」搬到「${to}」了。消息平台、插件的值和登录要在那边重新接上；这边的旧数据到时候自己清掉`;
  if (r.where === "unsure") return `「${to}」最后没应答，不知道「${name}」在那边起来没有。连上看一眼：在就好了，不在就去「新 agent」那里把它拿回来`;
  const why = r.why === "taken" ? "那边已经有一个 agent 占着它的位置" : r.why === "lost" ? "半路断了" : r.code ? refusalWord({ ok: false, error: "", code: r.code }) : "那边没收";
  return r.where === "stays" ? `没搬成「${name}」：${why}。它还在「${from}」，照旧` : `没搬成「${name}」：${why}。它在「${from}」停着，去「新 agent」那里拿回来`;
}

const WEEK = "周日 周一 周二 周三 周四 周五 周六".split(" ");

/** When a rule fires: "工作日 08:30", "Calendar 的 meeting 开始前 15 分钟". What a plugin tells of is named as the plugin names it. */
export function ruleWhen(w: RuleWhen, now: number): string {
  switch (w.kind) {
    case "times":
      return w.at.length === 1 ? `${dayWord(w.at[0]!, now)} ${hm(w.at[0]!)}` : `${w.at.length} 个时间`;
    case "daily": {
      const days = w.weekdays ?? [];
      if (!days.length || days.length === 7) return `每天 ${w.at}`;
      if (days.join() === "1,2,3,4,5") return `工作日 ${w.at}`;
      if (days.join() === "0,6") return `周末 ${w.at}`;
      return `每${days.map((d) => WEEK[d]).join("、")} ${w.at}`;
    }
    case "hours":
      return `每 ${w.every} 小时`;
    case "event":
      return `${w.plugin} 有新的 ${w.event} 时`;
    case "before":
      return `${w.plugin} 的 ${w.event} 开始前 ${w.minutes} 分钟`;
  }
}

/** Under a rule's title: where it is for, when, how often it fired, and when next. */
export function ruleLine(r: RuleView, s: Snapshot): string {
  const project = forProject(s, r.project);
  const conditions = r.match?.length ? `，符合 ${r.match.length} 个条件` : "";
  return [
    project,
    `${ruleWhen(r.when, s.now)}${conditions}`,
    r.state === "on" && r.nextAt !== undefined ? `下次 ${dayShort(r.nextAt, s.now)} ${hm(r.nextAt)}` : undefined,
    r.fired ? `做过 ${r.fired} 次${r.count === undefined ? "" : `，最多 ${r.count} 次`}` : r.count === undefined ? "还没做过" : `最多 ${r.count} 次`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** How it stands, where that is not simply on. */
export const ruleState = (r: RuleView): string | undefined => (r.state === "ended" ? "结束了" : r.state === "off" ? "停着" : r.missing ? "插件不在了" : undefined);

/** What the owner does to a rule, and once it was done. */
export const ruleDo = (r: Pick<RuleView, "title">, what: "off" | "on" | "remove", done = false) => (done && what === "on" ? `规则「${r.title}」继续了` : `${done ? { off: "停下了", on: "", remove: "删掉了" }[what] : { off: "停下", on: "继续", remove: "删掉" }[what]}规则「${r.title}」`);

// ——— 关注: what wakes an agent, and what its judge made of what came in ———

export const levelWord: Record<AttentionLevel, string> = { quiet: "安静", normal: "一般", eager: "积极" };
export const levelBody: Record<AttentionLevel, string> = { quiet: "明显要紧才叫醒它", normal: "要紧的叫醒它", eager: "可能要紧就叫醒它" };
export const providerWord: Record<JudgeProvider, string> = { openai: "OpenAI", openrouter: "OpenRouter", typesafe: "TypeSafe" };
const urgencyWord: Record<AttentionUrgency, string> = { now: "现在就要", today: "今天内", later: "不急" };

/** A source as the owner knows it: what it is, and by what name. */
export function watchedWord(s: Snapshot, x: AttentionSource, agent?: string): { kind: string; name: string } {
  if (x.kind === "plugin") return { kind: "插件", name: x.event === undefined ? x.plugin : `${x.plugin} 的 ${x.event}` };
  if (x.kind === "contact") return { kind: "联系人", name: x.contact };
  const g = s.groups.find((y) => y.stream === x.stream && (agent === undefined || y.agent === agent));
  return { kind: "群", name: g?.name ?? "一个群" };
}
export const sourceLine = (s: Snapshot, x: AttentionSource, agent?: string) => {
  const w = watchedWord(s, x, agent);
  return `${w.kind}「${w.name}」`;
};

/** The sources an agent could have judged and does not: its plugins that tell of something, the groups it reads along in, its contacts. */
export function sourcesFor(s: Snapshot, agent: string): AttentionSource[] {
  const v = s.attention.find((a) => a.agent === agent);
  const key = (x: AttentionSource) => JSON.stringify([x.kind, x.kind === "plugin" ? [x.plugin, x.event ?? null] : x.kind === "group" ? x.stream : x.contact]);
  // A plugin on the list for all it tells of has every kind of it there too.
  const has = (x: AttentionSource) => v?.sources.some((y) => key(y) === key(x) || (x.kind === "plugin" && y.kind === "plugin" && y.plugin === x.plugin && y.event === undefined)) ?? false;
  return [
    // Of one that tells of several kinds, each of them as well.
    ...s.uses.flatMap((u) => {
      const events = u.agent === agent && u.on ? (s.packages.find((p) => p.name === u.package)?.events ?? []) : [];
      return events.length ? [{ kind: "plugin" as const, plugin: u.package }, ...(events.length > 1 ? events.map((e) => ({ kind: "plugin" as const, plugin: u.package, event: e.kind })) : [])] : [];
    }),
    ...s.groups.filter((g) => g.agent === agent && g.mode === "self").map((g) => ({ kind: "group" as const, stream: g.stream })),
    ...s.contacts.filter((c) => c.agent === agent).map((c) => ({ kind: "contact" as const, contact: c.name })),
  ].filter((x) => !has(x));
}

/** What one judging was of: where it came from, or which look of its own. */
export function judgedFrom(s: Snapshot, j: AttentionJudged, agent?: string): string {
  if (j.look === "watch") return "它说过要回头看的事";
  if (j.look === "round") return "定时看一眼今天";
  if (j.look === "due") return j.source ? `到点看${sourceLine(s, j.source, agent)}` : "到点看一眼";
  return j.source ? sourceLine(s, j.source, agent) : "一处地方";
}

/** A look to come: when, and of what. */
export function nextLook(x: AttentionNext, now: number): { when: string; what: string } {
  const when = `${sameDay(x.at, now) ? "" : `${dayShort(x.at, now)} `}${hm(x.at)}`;
  if (x.look === "round") return { when, what: "看一眼今天的情况" };
  if (x.look === "watch") return { when, what: `回头看：${x.about}` };
  return { when, what: `${x.plugin ? `${x.plugin}：` : ""}${x.about}` };
}

/** What came of one judging. */
export function judgedWord(j: AttentionJudged, v: AttentionView): string {
  const about = [j.concern && v.concerns.find((c) => c.id === j.concern)?.label, j.urgency && urgencyWord[j.urgency]].filter(Boolean).join(" · ");
  switch (j.outcome) {
    case "woke":
      return about ? `叫醒了它：${about}` : "叫醒了它";
    case "skipped":
      return "没叫醒它，算它看过了";
    case "later":
      return "不急，等安静时段过了";
    case "failed":
      return "没判断成，过会儿再试";
    case "limit":
      return "这阵子判断得太多，先放过了";
  }
}

/** Of the owner's log: a concern, or a source. */
export const changeWord = (s: Snapshot, c: AttentionChange) => (c.kind === "concern" ? `「${c.label}」` : sourceLine(s, c));

/** The parts of an agent's face (`Look`), and what each can be. */
export const lookPartWord: Record<LookPart, string> = { shape: "外形", top: "顶上", side: "两侧和底下", skin: "底纹", eyes: "眼睛", move: "指针移上去时" };
export const lookWord: { [K in LookPart]: Record<(typeof LOOK)[K][number], string> } = {
  shape: { square: "圆角方", squarer: "更方", tall: "竖长", wide: "横宽", ghost: "幽灵", bell: "钟形", tilt: "歪一点" },
  top: { none: "没有", antenna: "天线", ears: "耳朵", sprout: "叶芽", tuft: "发髻", horn: "角", bulb: "灯泡", twin: "双天线" },
  side: { none: "没有", phones: "耳机", bolts: "螺栓", feelers: "触角", bow: "领结", scarf: "围巾", feet: "小脚", wings: "小翅膀" },
  skin: { none: "没有", cap: "刘海", chin: "下巴", split: "斜分", cheeks: "腮红", freckles: "雀斑", stripe: "条纹", corner: "角块" },
  eyes: { bar: "竖条", dot: "圆点", wide: "扁", apart: "分开", close: "靠拢", high: "偏上", low: "偏下" },
  move: { none: "不动", blink: "眨眼", hop: "跳一下", tilt: "歪头", wiggle: "摇摆", look: "左右看", own: "顶上和两侧的自己动" },
};
/** A look, as the parts it has: 「顶上耳朵、外形幽灵」; none, 「没有装饰」. */
export const lookSaid = (look: Look | undefined) => {
  const parts = (Object.keys(LOOK) as LookPart[]).filter((k) => look?.[k] && look[k] !== LOOK[k][0]);
  return parts.length ? parts.map((k) => `${lookPartWord[k]}${(lookWord[k] as Record<string, string>)[look![k]!] ?? look![k]}`).join("、") : "没有装饰";
};
