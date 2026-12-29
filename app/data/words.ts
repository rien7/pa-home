// How the daemon's data reads on screen: the app's words and the components'
// states. Pure: everything a function needs comes in its arguments.
import type { AskOption as CardOption, DayMark, Mood, Status } from "../components";
import type { AgentView, AskView, Snapshot, StreamView, TaskStatus, TaskView, TurnReason, TurnView } from "../../protocol/src/index.ts";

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
  person: "有人找它",
  agent: "它自己约的",
  auto: "例行",
  follow_up: "接着上一轮",
  retry: "重来一次",
  recover: "重启后接上",
  runtime: "运行时叫醒",
};

/** A stream's name for people: the chat with you, a task's title, or what the stream calls itself. */
export function streamName(s: Snapshot, agent: string, id: string): string {
  if (id === "chat") return "和你的对话";
  const task = s.tasks.find((t) => t.agent === agent && t.id === id);
  if (task) return `任务 · ${task.title}`;
  const st = s.streams.find((x) => x.agent === agent && x.id === id);
  return st?.title ?? id;
}

export const streamLabel = (st: StreamView) => (st.id === "chat" ? "和你的对话" : (st.title ?? st.id));

export function openAsks(s: Snapshot, agent?: string): AskView[] {
  return s.asks.filter((a) => a.decision.state === "open" && (!agent || a.agent === agent)).sort((a, b) => a.at - b.at);
}

export function moodOf(a: AgentView, s: Snapshot): Mood {
  if (!a.online) return "offline";
  if (a.turn) return a.calls.length ? "working" : "thinking";
  if (openAsks(s, a.id).length) return "parked";
  return "idle";
}

/** The agent's status line. */
export function statusOf(a: AgentView, s: Snapshot): string {
  if (!a.online) return a.error ? `没在运行：${a.error}` : "没在运行";
  if (a.turn) return `正在回复：${streamName(s, a.id, a.turn.focus[0] ?? "chat")} · ${since(a.turn.startedAt, s.now)}`;
  const parts = ["没在回复谁"];
  if (a.workers) parts.push(`${a.workers} 个 worker 在做事`);
  if (a.background) parts.push("后台 1 件事");
  return parts.join(" · ");
}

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

export function turnStatus(t: TurnView): Status {
  if (!t.outcome) return "live";
  if (t.outcome === "completed") return t.steps.some((s) => s.kind === "approval") ? "waiting" : "done";
  if (t.outcome === "aborted") return "held";
  return "failed";
}

/** What a turn came to, in one line: what it said last, else what it did. */
export function turnResult(t: TurnView): string {
  if (!t.outcome) return "进行中";
  if (t.outcome === "failed" || t.outcome === "stalled" || t.outcome === "exited") return t.failure ? `没做成：${t.failure}` : "没做成";
  if (t.outcome === "aborted") return "停下了";
  if (t.steps.some((s) => s.kind === "approval")) return "写好了，等你批准";
  if (t.said) return t.said;
  const tools = [...t.steps].reverse().filter((s): s is Extract<TurnView["steps"][number], { kind: "tool" }> => s.kind === "tool");
  const said = tools.find((s) => s.summary && !s.tool.endsWith("message_post"));
  if (said?.summary) return said.summary;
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
export const routine = (t: TurnView) => t.outcome === "completed" && !t.said && !t.steps.some((s) => s.kind === "tool" || s.kind === "approval");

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
