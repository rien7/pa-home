// What the daemon tells the app, and what the app asks of it. Plain data: no
// IO, no runtime APIs, so the nsh app and the Bun daemon import the same file.
//
//   app ──GET /snapshot, WS /events──▶ daemon   (a whole Snapshot on every change)
//   app ──POST /command (Command)────▶ daemon   (→ CommandResult)
//   app ──GET /history?agent&stream──▶ daemon   (→ Message[])
//
// Times are epoch milliseconds. Words a person reads are the app's: the
// daemon sends kinds and states, never copy.

export const PROTOCOL = 1;

export type Tone = "green" | "blue" | "violet";

/** Why a turn began (`TurnReason` of @rien7/agent/run). */
export type TurnReason = "person" | "agent" | "auto" | "follow_up" | "retry" | "recover" | "runtime";

/** A rule that holds a stream back (`Held.by`). */
export type HeldBy = "burst" | "quiet_hours" | "agent_rate" | "auto_rate" | "screen_window" | "screen_later" | "screening" | "parked" | "loop_guard";

/** One agent now: `agent.activity()` reduced to what a view shows. */
export interface AgentView {
  id: string;
  name: string;
  /** Where it runs, as the owner named it in the config. */
  host: string;
  tone: Tone;
  /** Its process is up and its runtime answered. */
  online: boolean;
  /** Why it is not online, when it is not. */
  error?: string;
  turn: {
    id: string;
    reason: TurnReason;
    /** The streams the turn is about. */
    focus: string[];
    startedAt: number;
    ending: boolean;
  } | null;
  /** Tool calls open now, the lead's own (workers' are on their tasks). */
  calls: { id: string; tool: string; title?: string; startedAt: number; stream?: string; asked?: boolean }[];
  /** A turn due by itself. */
  next: { reason: TurnReason; at: number } | null;
  held: { stream: string; by: HeldBy; until?: number }[];
  /** Idle work running now. */
  background: { name: string; startedAt: number } | null;
  /** Workers running now. */
  workers: number;
}

export interface AskOption {
  id: string;
  label: string;
  /** Answering with it grants for good (an "always"). */
  lasting?: boolean;
}

export type AskDecision =
  | { state: "open" }
  | { state: "closed" }
  | { state: "answered"; choice?: string; text?: string; by: string; at: number };

/** A question to the owner (an approval, `ask_person`, a worker's question). */
export interface AskView {
  agent: string;
  stream: string;
  /** The entry it is, in its stream: with `stream`, what an answer names. */
  seq: number;
  id: string;
  kind: "tool" | "approval" | "question" | "agent" | "worker";
  title: string;
  options: AskOption[];
  recommended?: string;
  /** The task it stopped, if one did. */
  task?: { ref: string; title: string };
  /** It takes an answer in words. */
  text?: boolean;
  /** The tool it holds. */
  tool?: string;
  /** An allowing answer runs the held call. */
  apply?: boolean;
  at: number;
  decision: AskDecision;
}

export type TaskStatus = "queued" | "running" | "waiting" | "question" | "done" | "failed" | "cancelled";

export interface TaskStep {
  text: string;
  state: "pending" | "active" | "done";
}

/** A line of the exchange between the agent and a worker (`TimelineItem`). */
export interface TaskLine {
  seq: number;
  at: number;
  kind: "brief" | "instruction" | "answer" | "progress" | "question" | "done" | "failed" | "waiting" | "resumed" | "stopped" | "restarted" | "reopened";
  text: string;
  /** A member id: the agent's, the worker's, or the owner's. */
  by: string;
}

/** A crew task with what its worker did. */
export interface TaskView {
  agent: string;
  id: string;
  ref: string;
  title: string;
  status: TaskStatus;
  worker: string;
  startedAt: number;
  lastAt: number;
  last?: string;
  profile?: string;
  origin?: string;
  /** Its todo list as the worker last wrote it; null: it wrote none. */
  plan: TaskStep[] | null;
  /** Its last tool calls, newest first. */
  actions: { at: number; tool: string; detail?: string; failed?: boolean; running?: boolean }[];
  lines: TaskLine[];
}

export type TurnOutcome = "completed" | "aborted" | "failed" | "stalled" | "exited";

/** A turn as the journal keeps it. */
export interface TurnView {
  agent: string;
  id: string;
  reason: TurnReason;
  focus: string[];
  startedAt: number;
  endedAt?: number;
  /** Absent while it runs. */
  outcome?: TurnOutcome;
  failure?: string;
  ms?: number;
  tokens?: number;
  /** What the agent said in it, last (its own message in a stream it was about). */
  said?: string;
  steps: TurnStep[];
}

export type TurnStep =
  | { kind: "tool"; tool: string; outcome: string; summary?: string; ms?: number }
  | { kind: "notice" | "approval" | "stalled" | "task" | "recovered"; text?: string };

export interface ReminderView {
  agent: string;
  id: string;
  at: number;
  text: string;
  stream: string;
}

/** A conversation the agent is in. */
export interface StreamView {
  agent: string;
  id: string;
  kind: string;
  title?: string;
  unread: number;
  /** Something in it waits on the agent. */
  waiting: boolean;
  latest?: { text: string; at: number; author: string };
}

export interface Message {
  seq: number;
  at: number;
  author: string;
  /** The author is a person (the owner, a contact), not an agent or the system. */
  person: boolean;
  text: string;
}

export interface Snapshot {
  protocol: typeof PROTOCOL;
  /** The daemon's clock when it took this. */
  now: number;
  owner: { id: string; name?: string };
  agents: AgentView[];
  asks: AskView[];
  tasks: TaskView[];
  turns: TurnView[];
  reminders: ReminderView[];
  streams: StreamView[];
}

export type Command =
  | { kind: "answer"; agent: string; stream: string; seq: number; choice: string }
  | { kind: "text"; agent: string; text: string; stream?: string }
  | { kind: "stop_task"; agent: string; task: string }
  | { kind: "note_task"; agent: string; task: string; text: string };

export type CommandResult = { ok: true } | { ok: false; error: string };

/** What arrives on `/events`. */
export type ServerEvent = { kind: "snapshot"; snapshot: Snapshot };
