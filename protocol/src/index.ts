// What the daemon tells the app, and what the app asks of it. Plain data: no
// IO, no runtime APIs, so the nsh app and the Bun daemon import the same file.
//
//   app ──GET /hello─────────────────▶ daemon   (→ Hello: do we speak the same protocol?)
//   app ──GET /snapshot, WS /events──▶ daemon   (a whole Snapshot on every change)
//   app ──POST /command (Command)────▶ daemon   (→ CommandResult)
//   app ──GET /history?agent&stream[&limit&before]▶ daemon (→ Message[]: the newest, or those before seq `before`)
//   app ──GET /memory?project────────▶ daemon   (→ MemoryView)
//   app ──GET /install-plan?runtime──▶ daemon   (→ InstallPlanView)
//   app ──GET /diagnostics───────────▶ daemon   (→ DiagnosticsView)
//   app ──GET /models?runtime&cwd────▶ daemon   (→ ModelsView)
//   app ──GET /backups───────────────▶ daemon   (→ BackupView[])
//   app ──GET /backup?path───────────▶ daemon   (→ BackupView)
//   app ──GET /archive?path&from────▶ daemon   (→ a piece of one of its archives)
//   app ──POST /archive?size&from&id▶ daemon   (a piece of one from another machine → ArchiveTaken)
//   app ──POST /file?agent&name&size&from&id▶ daemon (a piece of a file for the owner's message → FileTaken)
//   app ──GET /attachment?agent&stream&seq&index&from▶ daemon (a piece of a file a message came with, `x-size` all of it)
//   app ──GET /search?agent&stream&q[&limit]▶ daemon (→ Message[]: its messages with those words, newest first)
//   app ──GET /actions───────────────▶ daemon   (→ ActionView[])
//   app ──GET /trust?agent&package&name[&project]▶ daemon (→ TrustView)
//   app ──GET /options?agent&package&setting&values▶ daemon (→ SettingOptions)
//   app ──POST /plugins/<agent>/<plugin>/<part>/fetch (FetchAsk)─▶ daemon ──▶ that part's server
//
//   device ──POST /pair (Pair)───────▶ daemon   (→ Paired)
//
// Every call carries a token (`Authorization: Bearer …`); without it the answer
// is 401. The daemon's own is in its directory, which only the owner can read;
// an app elsewhere gets one of its own from `/pair`, the one call without, for
// a code the owner reads off this one (`pair_begin`). Through a relay
// (`docs/relay.md`) the same calls go sealed, from devices this daemon knows.
//
// Times are epoch milliseconds. Words a person reads are the app's: the
// daemon sends kinds and states, never copy.

import type { SettingOption } from "./plugin.ts";

export type { SettingOption };

/**
 * Raised with every change to what goes between the app and the daemon. Each
 * side also says the oldest other side it still works with, so that a change
 * the other side can do without does not cut them apart: raise those only when
 * a change breaks the older side (it would misread what comes, or what it sends
 * would be misread). An app gives what an older daemon does not have only when
 * `protocol` says it has it.
 */
export const PROTOCOL = 48;
/** The first protocol whose `/history` takes `before`: an app asks an older daemon for the newest alone. */
export const HISTORY_BEFORE_SINCE = 47;
/** The first protocol with `/attachment`, `/search` and `turn_stop`: an app offers them only to a daemon that has them. */
export const OPEN_SINCE = 48;
/** The oldest app this daemon serves (`Hello.oldest`). */
export const OLDEST_APP = 37;
/** The oldest daemon this app works with. */
export const OLDEST_DAEMON = 37;

/** pa-home's app id (`app/nsh.json`): the app an extension is for when its source says none. */
export const PA_HOME_APP = "com.rien7.pahome";

/** The first thing an app asks. A daemon from before it (protocol 1) answers 404. */
export interface Hello {
  protocol: number;
  /** The oldest app protocol it serves; a daemon from before it (37) serves its own alone. */
  oldest?: number;
}

/** An app on another device asks for a token of its own. */
export interface Pair {
  /** As it is shown (`pairing`); case, spaces and hyphens do not matter. */
  code: string;
  /** What the owner will know the device by. */
  name: string;
}
/** `expired`: no code is good now, also after too many wrong ones. */
export type Paired = { ok: true; token: string } | { ok: false; code: "invalid" | "expired" };

/** Another device that can reach this daemon. */
export interface DeviceView {
  id: number;
  name: string;
  /** When it was let in. */
  at: number;
  /** When it was last here, to a few minutes. */
  lastAt?: number;
  /** It comes through the relay. */
  relay?: true;
}

/**
 * The relay this daemon can be reached through. `connecting`: not tried to its
 * end yet; `key`: it does not take ours; `replaced`: another daemon with this
 * one's key pair answers there; `taken`: at the hub, this one's channel is
 * another principal's; `hub_old`: the hub does not know yet what this daemon asks
 * of it, and `hub_new`: it no longer does; `busy`: it takes no more. All but `open` are tried again,
 * `replaced` and `taken` only every few minutes.
 */
export interface RelayView {
  /** `wss://…` */
  url: string;
  /** This daemon's public key: what a device must know to find it, and to know it is this one. */
  key: string;
  /** What it is let in with: the relay's own key, or a token of the hub the relay asks (`docs/hub.md`). */
  by: "key" | "hub";
  /** The hub's own address (`https://…`), when it was given one; absent: it is behind the relay's. */
  hub?: string;
  state: "connecting" | "open" | "unreachable" | "key" | "replaced" | "taken" | "hub_old" | "hub_new" | "busy";
}

/**
 * Where the owner is woken while no app is open: so far a topic at an ntfy
 * server. When the number of open asks changes, the hub (`RelayView.by`) has
 * `text` sent there. Whoever knows the address can read what comes and write
 * there too.
 */
export interface PushTargetView {
  id: number;
  via: "ntfy";
  /** `https://<server>/<topic>` */
  address: string;
  /** The app's words, with `{count}` where the number goes. */
  text: string;
  /** The device (`DeviceView`) it was added from, and with which it goes; absent: the app on this machine. */
  device?: number;
  at: number;
}

export const TONES = ["blue", "green", "violet", "teal", "rose"] as const;
export type Tone = (typeof TONES)[number];

/**
 * What an agent's face has besides its tone, each part one of its list; the
 * first of each is what it has when the part is absent. The owner picks them;
 * the app draws them, whatever the agent is doing.
 */
export const LOOK = {
  shape: ["square", "squarer", "tall", "wide", "ghost", "bell", "tilt"],
  top: ["none", "antenna", "ears", "sprout", "tuft", "horn", "bulb", "twin"],
  side: ["none", "phones", "bolts", "feelers", "bow", "scarf", "feet", "wings"],
  skin: ["none", "cap", "chin", "split", "cheeks", "freckles", "stripe", "corner"],
  eyes: ["bar", "dot", "wide", "apart", "close", "high", "low"],
  /** Played once when the pointer comes over the face. */
  move: ["none", "blink", "hop", "tilt", "wiggle", "look", "own"],
} as const;
export type LookPart = keyof typeof LOOK;
/** Only the parts not at their first. */
export type Look = { [K in LookPart]?: (typeof LOOK)[K][number] };
/** The first protocol that has a look and the tones after the first three: an app offers them only to a daemon that does. */
export const LOOK_SINCE = 45;

/** Why a turn began (`TurnReason` of @rien7/agent/run). */
export type TurnReason = "person" | "agent" | "auto" | "follow_up" | "retry" | "recover" | "runtime";

/** A rule that holds a stream back (`Held.by`). `restart`: this daemon is about to be replaced (`HostView.restarting`), and the next one takes it up. */
export type HeldBy = "burst" | "quiet_hours" | "agent_rate" | "auto_rate" | "screen_window" | "screen_later" | "screening" | "parked" | "loop_guard" | "refused" | "restart";

/**
 * What becomes of a runtime's own request to run a command or touch a file:
 * `ask`: the owner is asked; `allow`: it goes on; `deny`: it does not. What the
 * agent's own rules or an MCP server's setting hold is asked about all the same.
 */
export type ApprovalMode = "ask" | "allow" | "deny";

/** What the owner decides about an agent. */
export interface AgentSpec {
  name: string;
  tone: Tone;
  /** Absent: none of the parts. */
  look?: Look;
  /** An oar runtime id (`claude`, `codex`, …). */
  runtime: string;
  /** Absent: the runtime's own default. */
  model?: string;
  /** How hard it thinks: one of the model's `ModelView.efforts`, in the runtime's spelling. Absent: what the runtime uses for the model. */
  effort?: string;
  /** One of the model's `ModelView.tiers` (`fast`, …). Absent: the runtime's standard service. */
  serviceTier?: string;
  /** Where it works; absent: a directory of its own. */
  cwd?: string;
  /** How many workers may run at once; absent: the kit's default. */
  maxWorkers?: number;
  /** Absent: as the owner set it for all (`Settings.approvals`). */
  approvals?: ApprovalMode;
}

export type AgentField = keyof AgentSpec;

/**
 * `starting`: being brought up. `running`: up, and its last turn did not fail
 * for its runtime. `paused`: the owner stopped it. `error`: it wants to run
 * and cannot (`problem`).
 */
export type AgentState = "starting" | "running" | "paused" | "error";

/** Why an agent cannot run, or cannot answer. */
export interface AgentProblem {
  /**
   * `runtime_missing`: not installed. `runtime_unsupported`: installed, but this
   * copy cannot be used. `not_logged_in`: signed out, or its credentials were
   * refused. `quota`: a usage limit or the account's credit is used up.
   * `runtime_refused`: the runtime will not open a session as this agent's
   * would be (`detail`, raw: what it refused, and why). `failed`: anything
   * else; `detail` is the raw error.
   */
  kind: "runtime_missing" | "runtime_unsupported" | "not_logged_in" | "quota" | "runtime_refused" | "failed";
  detail?: string;
}

/** One agent now: its settings, its state, and `agent.activity()` reduced to what a view shows. */
export interface AgentView extends AgentSpec {
  id: string;
  /** Of its settings: an edit names the version it was made on. */
  version: number;
  state: AgentState;
  problem?: AgentProblem;
  /** It is started and takes messages. In `error` it may be: a turn failed, and the next may work. */
  up: boolean;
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
  /** `why`: of `refused`, what the runtime said (raw). */
  held: { stream: string; by: HeldBy; until?: number; why?: string }[];
  /** Idle work running now. */
  background: { name: string; startedAt: number } | null;
  /** Workers running now. */
  workers: number;
  /** Its conversations with others than the owner, each held apart from the rest: those that are not closed. One that is closed opens when something comes for it. */
  apart: ApartView[];
  /** The projects it has open now, by id, the one opened first first. The owner's and its own always are, and are not here. */
  projects: string[];
}

/**
 * One of an agent's conversations that is held apart: with a contact, by name,
 * or a group, by its stream (`name`: who is in it). `waiting`: something came,
 * and as many as may be are open. `failed`: it could not be opened (`error`,
 * raw), and is tried again at `retryAt`, or when something new comes.
 */
export type ApartView = ({ contact: string } | { group: string; name: string }) & {
  state: "opening" | "open" | "closing" | "waiting" | "failed";
  since: number;
  /** It is in a turn. */
  busy?: true;
  error?: string;
  retryAt?: number;
  /** It is to go without the runtime's own tools (its shell, its files), and this runtime cannot do that: it has them all. */
  unlimited?: true;
};

/**
 * `owner`: about the owner; one on a daemon, every agent takes part. `home`: an
 * agent's own, one each: how it does things. `project`: something they work on.
 */
export type ProjectKind = "owner" | "home" | "project";

/** The plugins of pa-home's own that hang on projects. Every agent has them; a project has each or not. Its notes are none of them: every project has those. */
export type OwnPlugin = "todo";

/**
 * What a project has. `memory`: its notes, always there. `todo`: what there is to do, what
 * is open first, oldest first, then what was done last; `more`: done before
 * those. `server`, `package`: one of an agent's (`PluginView`, `PackageUse`),
 * by name. `private`: an agent that had others' words in its turn asks the
 * owner before it writes there, and what they always allow of a server or a
 * package there is allowed there alone. What is about the owner is so unless
 * they say otherwise.
 */
export type MountView = { private: boolean } & (
  | ({ plugin: "memory" } & Omit<MemorySummary, "agent">)
  | { plugin: "todo"; items: TodoView[]; more: number }
  | (GivenPlugin & OwnValues)
);

/** Where one of an agent's plugins hangs: a project, by id, and whether it is private there (`MountView`). */
export interface HungOn extends OwnValues {
  project: string;
  private: boolean;
}

/** What it is given on that project alone (`mount_values`). Absent: what the agent has it with. */
export interface OwnValues {
  own?: {
    /** The names of its values there; never what they are. What is not among them is as everywhere else. */
    names: string[];
    /** They cannot be read, or were for a server at another place: until they are given again it is not used there. */
    lost?: true;
    /** `server`: how its connection there stands, while there is one. A package's are parts (`PartView.project`). */
    state?: PluginState;
    detail?: string;
  };
}

/** One of an agent's servers (`PluginView`), or a plugin installed for it (`PackageUse`), by name. */
export type GivenPlugin = { plugin: "server" | "package"; agent: string; name: string };

/** What an agent's tools call the field that says which project a call is for. */
export const PROJECT_FIELD = "project";

/** What can be hung on a project, or taken off. */
export type Mountable = { plugin: OwnPlugin } | GivenPlugin;
/** All that a project may have: the notes are always there. */
export type OnProject = Mountable | { plugin: "memory" };

/** Who does it: the owner, or one of the agents that take part in the project. */
export type TodoBy = "owner" | "agent";

export interface TodoView {
  id: string;
  text: string;
  by: TodoBy;
  /** Which agent does it; there when `by` is `agent`, and only then. It may take part no more. */
  agent?: string;
  at: number;
  /** The agent whose words it is in; absent: the owner's. No agent changes those, or removes it. */
  from?: string;
  doneAt?: number;
  /** Raised with every change: an edit names the one it was made on. */
  version: number;
}
/** Most characters of one, on one line. */
export const TODO_MAX = 300;

/** Something there are notes about: a name, who takes part, and what hangs on it. It has no text of its own. */
export interface ProjectView {
  id: string;
  kind: ProjectKind;
  /** Of `owner` the owner's, of `home` the agent's; of a `project` no other has it. */
  name: string;
  /** The agents that take part, by id. */
  agents: string[];
  /** What hangs on it. Of a plugin that is not here (`plugin_mount`), it may still have what it had. */
  mounts: MountView[];
  /** An agent has it open now (which: `AgentView.projects`). `owner` and `home` always are. */
  open: boolean;
  /** The directory that workers sent for it work in, as the owner wrote it. Only of a `project`; absent: the agent's own. */
  cwd?: string;
  /** The owner put it away: no agent sees it. Only of a `project`. */
  archivedAt?: number;
  /** Where it stands, the first line of what was last written there (`STATUS_NOTE`). Absent: nobody did. `confirmed`: when the owner last said that it is still so, if that was after it was written. `stale`: nobody wrote it anew or said so for this many days, so many that it may be true no more; not there while it is not. */
  status?: { text: string; at: number; confirmed?: number; stale?: number };
}

/** The note of a project that says where it stands. Whoever writes it, an agent or the owner, writes it anew. */
export const STATUS_NOTE = "notes/status.md";
/** Most characters of it. */
export const STATUS_MAX = 4000;

/** 「它是谁」: the note in an agent's own notes that says who it is, given whole in every conversation of its. The owner's lines there bind it; its own it may change. It cannot be removed (protocol 40). */
export const SELF_NOTE = "notes/self.md";
/** Most characters the owner gives it at once, when the agent is made. */
export const SELF_MAX = 4000;
/** The first protocol that has it: an app shows it only with a daemon that does. */
export const SELF_SINCE = 40;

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
  /** A call held to run on its answer runs only until this; then the ask closes. */
  expiresAt?: number;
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
  /** The project it is for, by id, as the agent said when it began it. */
  project?: string;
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
  /** Absent while it runs, and of one that is `abandoned`. */
  outcome?: TurnOutcome;
  /** It has no end and nobody runs it: its agent or the daemon stopped in the middle of it. */
  abandoned?: true;
  failure?: string;
  /** The failure without what differs from time to time: the same for each of its kind. */
  errorShape?: string;
  ms?: number;
  /** From when it was sent to the first thing the model put out. */
  firstOutputMs?: number;
  tokens?: number;
  /** In US dollars, where the runtime says it. */
  cost?: number;
  /** The entries it was given, by stream: from the first to the last. */
  read: { stream: string; from: number; to: number }[];
  /** What the agent posted in it, in order; `text` of those that are still to be read back. */
  posted: { stream: string; seq: number; text?: string; /** It is a question to the owner. */ ask?: true }[];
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
  /** The project it is for, by id, as the agent said when it set it. */
  project?: string;
}

/**
 * When a rule of an agent's fires (`RuleView`). Times are ms. `daily` is at
 * `at` ("HH:MM") in the owner's time zone, on `weekdays` (0 is Sunday) or
 * every day; `event` when a plugin of the agent's says that `event` happened;
 * `before`, `minutes` before what such an event says will happen.
 */
export type RuleWhen =
  | { kind: "times"; at: number[] }
  | { kind: "daily"; at: string; weekdays?: number[] }
  | { kind: "hours"; every: number; from: number }
  | { kind: "event"; plugin: string; event: string }
  | { kind: "before"; plugin: string; event: string; minutes: number };

/** What an event's record must be for a rule to fire: the value at `path` (dots between keys). */
export interface RuleCondition {
  path: string;
  op: "eq" | "ne" | "contains" | "regex" | "gt" | "lt" | "in" | "exists";
  value?: unknown;
}

/** Something an agent does when a time comes or something happens, set by the agent. The words are the agent's. */
export interface RuleView {
  agent: string;
  id: string;
  title: string;
  /** What it does then. */
  do: string;
  when: RuleWhen;
  match?: RuleCondition[];
  /** It says something to the owner then: a reminder of theirs that comes again. */
  remind?: true;
  /** When it stops, as the agent put it. */
  stopWhen?: string;
  until?: number;
  /** How often it fires at most. */
  count?: number;
  fired: number;
  lastAt?: number;
  /** The next time it fires, where that is known. */
  nextAt?: number;
  /** `off`: paused; `ended`: by `until`, `count` or its last time. */
  state: "on" | "off" | "ended";
  /** The project it was set for, by id. */
  project?: string;
  createdAt: number;
  /** It watches a plugin the agent does not have now: it waits for it. */
  missing?: true;
}

/** How readily what is judged wakes an agent (`AttentionView`). */
export type AttentionLevel = "quiet" | "normal" | "eager";

/** How soon what woke an agent wants it, as its judge says. */
export type AttentionUrgency = "now" | "today" | "later";

/** Something an agent pays attention to, in the owner's words or its own. */
export interface AttentionConcern {
  id: string;
  label: string;
  /** What falls under it. */
  about?: string;
  by: "owner" | "agent";
}

/**
 * Where what comes in is put to the judge before the agent is woken for it:
 * what a plugin's code tells of, which else only its rules see; a group it
 * reads along in (`GroupView.mode` `self`), which else wakes it whenever
 * someone else writes there; a contact's own conversation, which else always
 * does. What the judge lets pass is marked read, and the agent is told so.
 */
export type AttentionSource =
  /** `event`: only what it tells of as that kind (`PluginEventKind`); absent: all of it. */
  | { kind: "plugin"; plugin: string; event?: string }
  | { kind: "group"; stream: string }
  | { kind: "contact"; contact: string };

/**
 * A look the agent takes of itself, not for something that came in: at
 * something of a plugin when it begins or is due (`due`, `PluginEventKind.at`);
 * at what it said it would look at again (`watch`); over how the owner's day
 * stands, a few times a day (`round`). Each is judged as what comes in is.
 */
export type AttentionLook = "due" | "watch" | "round";

/** One judging: of where, and what came of it. `concern`: which it was about, by id. `limit`: too many were asked for lately. `look`: of a look (`source` the plugin's, of `due`; none of the others). */
export interface AttentionJudged {
  at: number;
  source?: AttentionSource;
  look?: AttentionLook;
  outcome: "woke" | "skipped" | "later" | "failed" | "limit";
  concern?: string;
  urgency?: AttentionUrgency;
}

/** A look it is to take (`AttentionLook`), and of what. */
export interface AttentionNext {
  at: number;
  look: AttentionLook;
  /** What it is to look at, in the words it was set with (the agent's, or what a plugin told of). */
  about: string;
  /** Of `due`: whose. */
  plugin?: string;
}

/** What an agent pays attention to, and where (`attention_set`), and the last judgings, newest first. Nothing is judged while it is not `on`, or no judge is set (`Snapshot.judge`). */
export interface AttentionView {
  agent: string;
  on: boolean;
  level: AttentionLevel;
  concerns: AttentionConcern[];
  sources: (AttentionSource & { by: "owner" | "agent" })[];
  recent: AttentionJudged[];
  /** The looks it is to take next, soonest first; a few. */
  next: AttentionNext[];
}

/** At most so many concerns, and so many sources, an agent has. */
export const ATTENTION_MAX = { concerns: 20, sources: 50 } as const;

/** Whose judge it is: OpenAI's Decisions, or System One at OpenRouter or at TypeSafe. */
export type JudgeProvider = "openai" | "openrouter" | "typesafe";

/** What judges for every agent (`judge_set`). Its key is kept, and never shown. Absent `model`, `url`: the provider's own. */
export interface JudgeView {
  provider: JudgeProvider;
  model?: string;
  url?: string;
}

/** What a plugin says its code tells of (`plugin.json` `events`), for rules to watch. */
export interface PluginEventKind {
  kind: string;
  description?: string;
  /** What its `at` is: when it begins (`starts`: a meeting), or by when it is to be done (`due`: a task). Of these the agent is to be told before, or when, it comes; absent: nothing. */
  at?: "starts" | "due";
}

/** The messengers an agent can be reached in. */
export type BridgeKind = "telegram" | "wechat" | "lark";

/** Whose platform a Lark app is on: Feishu's (China) or Lark's. */
export type LarkRegion = "feishu" | "lark";

/** Why a message could not be sent there (`MessengerErrorCode`). */
export type UnsentReason = "disconnected" | "window_closed" | "refused" | "unavailable";

/**
 * `connecting`: tried, and nothing answered yet. `connected`: the platform
 * answers, so when nothing comes, nobody wrote. `down`: it cannot be reached.
 */
export interface BridgeConnection {
  state: "connecting" | "connected" | "down";
  since: number;
  /** Not connected after it failed: since when, how often it was tried since, and what it last failed with (raw). */
  downSince?: number;
  failures?: number;
  error?: string;
  /** `down`: tried again by itself then. */
  retryAt?: number;
}

/** One messenger of an agent. Every agent has each of them, connected or not. */
export interface BridgeView {
  agent: string;
  bridge: BridgeKind;
  /**
   * `none`: no account. `trying`: one that was not used yet. `open`: it works.
   * `expired`: the platform refused it; it takes another. `stopped`: there is
   * one, and the agent does not run.
   */
  state: "none" | "trying" | "open" | "expired" | "stopped";
  /** How the connection stands, whatever the account's `state`. Absent: there is nothing to connect. */
  connection?: BridgeConnection;
  /** `region`: Lark's, where the app is. */
  account?: { name?: string; username?: string; region?: LarkRegion };
  /** The owner's own chat there is known: it is the same conversation as the app's. */
  linked: boolean;
  /** Not linked yet. Telegram: opens the bot with the code that says who the owner is; works once. Lark: opens a chat with the bot. */
  link?: string;
  /** Lark, not linked yet: what the owner sends the bot, in a chat of their own with it, to say who they are. Works once. */
  code?: string;
  /** WeChat: a sign-in under way, or the last one that came to nothing. */
  login?: {
    state: "waiting" | "scanned" | "confirmed" | "expired" | "cancelled" | "failed";
    /** What to draw as a QR code. */
    qr: string;
    /** WeChat shows a number on their phone, to be typed in here. `wrong`: the last one was not it. */
    code: "needed" | "wrong" | null;
    problem: "code_blocked" | "no_account" | "bound_elsewhere" | null;
  };
  /** The last message that could not be sent, until one is. `said`: what the platform said of it, as it was. */
  unsent?: { at: number; why: UnsentReason; said?: string };
  /** Lark, with an app: the platform's console page that turns on all the bot uses (scopes, events, callbacks), for the owner to confirm. */
  setup?: string;
}

export interface TokenCount {
  /** What was read anew, or written to the cache. */
  input: number;
  output: number;
  /** What was read from the cache: most of a long conversation, at a small part of the price. */
  cached: number;
}

export interface UsageDay {
  /** `2026-12-29`, a day where the daemon runs. */
  day: string;
  own: TokenCount;
  workers: TokenCount;
  /** The agent's own turns. */
  turns: number;
  /** What both cost in US dollars, as far as the runtime says it. */
  cost?: number;
}

/** The tokens an agent used on its last days, oldest first; a day without any is not there. */
export interface UsageView {
  agent: string;
  days: UsageDay[];
}

/** One limit of an account: how much of it is used, and when it starts again. */
export interface QuotaWindow {
  id?: string;
  /** The runtime's own name for it. */
  label: string;
  /** 0 to 1. */
  used: number;
  resetsAt?: number;
  ms?: number;
  /** The model or models it is for; absent: the whole account, or unknown. */
  of?: string;
}

/** What a runtime says of its account's limits. */
export interface QuotaView {
  at: number;
  limited: boolean;
  windows: QuotaWindow[];
  /** Credit besides: `balance` as the runtime says it, in a unit it does not name. */
  credits?: { available: boolean; unlimited?: boolean; balance?: string };
  /** The last read came to nothing; the rest is from the one before. */
  problem?: "signed_out" | "unsupported" | "failed";
}

/** When the owner is asked before a call of a server's tools, besides what else asks: `writes`: every call that is not a read. */
export type AskMode = "never" | "writes" | "always";

/** An MCP server to give an agent: what the owner fills in. */
export interface PluginSpec {
  /** Its tools are `<name>-<tool>`: lowercase letters, digits and hyphens. */
  name: string;
  /** A command line, or the URL of a server over HTTP. */
  at: string;
  /** Environment of a command, headers of a URL. Without a `value`: the one kept under that name. */
  values: { name: string; value?: string }[];
  ask: AskMode;
  /** A client registered with the server's sign-in beforehand, where it registers none itself. */
  client?: { id: string; secret?: string };
  /** It is private wherever it hangs, unless the owner says otherwise there (`mount_set`). */
  private?: boolean;
}

/**
 * How it stands (the kit's `PartState`, less what cannot happen here).
 * `idle`: known, started at its next use. `stopped`: the agent does not run.
 * `needs_setup`: values it needs cannot be read (`missing`).
 */
export type PluginState = "starting" | "ready" | "idle" | "disconnected" | "failed" | "off" | "needs_login" | "needs_setup" | "stopped";

/** Why a sign-in to a server came to nothing (the kit's `LoginProblem`). */
export type SignInProblem = "not_offered" | "no_client" | "expired" | "mismatch" | "refused" | "failed";

export interface PluginView {
  agent: string;
  name: string;
  kind: "command" | "url";
  at: string;
  /** The names of the values kept; never what they are. */
  values: string[];
  ask: AskMode;
  on: boolean;
  /** The projects it hangs on: its tools are used for one of them at a time. One that is put away counts, and is of no use until it is back. */
  mounts: HungOn[];
  /** As with `PluginSpec`. */
  private?: true;
  /** Names of its tools that cannot be used, for they have a field called as the one that says which project a call is for (`PROJECT_FIELD`). */
  unusable?: string[];
  client?: string;
  state: PluginState;
  since?: number;
  /** What went wrong, as said by it or about it. */
  detail?: string;
  /** `failed`: it did not answer in time. */
  late?: true;
  missing?: string[];
  /** How many tools the agent has of it. */
  tools?: number;
  /** `failed`: tried again by itself at the next use after this. */
  retryAt?: number;
  /** One can sign in to it, and whether someone has. */
  login?: "none" | "done";
  signIn?: SignInView;
}

/** A sign-in under way (opened in the browser), or how the last one ended. */
export interface SignInView {
  url: string;
  expiresAt: number;
  problem?: SignInProblem;
}

/**
 * How a part of a plugin stands (the kit's `PartState`, and `stopped`).
 * `needs_approval`: what it would run was not looked at yet (`GET /trust`,
 * `package_trust`). `unsupported`: the kit does not run it.
 */
export type PartState = PluginState | "needs_approval" | "unsupported";

/**
 * A part of a plugin an agent has: a server, a skill, its instructions. The
 * servers the owner gave it by hand are here too, as the plugin `mcp`.
 */
export interface PartView {
  agent: string;
  plugin: string;
  id: string;
  /** `mcp`, `skill`, `instructions`, `manifest`, or the plugin's own word for it. */
  kind: string;
  /** The part's own: a server's, a skill's. */
  name?: string;
  /** It is the server with the values one project has of its own (`OwnValues`): one more of that `name`. */
  project?: string;
  state: PartState;
  /** The kit's `PartReason`. */
  reason?: string;
  since?: number;
  detail?: string;
  late?: true;
  missing?: string[];
  tools?: number;
  /** As with `PluginView`. */
  unusable?: string[];
  retryAt?: number;
  /** One can sign in to it, and whether someone has. */
  login?: "none" | "done";
  signIn?: SignInView;
  /** It runs something the owner approves, given or not. */
  trustable?: true;
  /** Requests can be sent to its server (`FetchAsk`). */
  fetchable?: true;
}

/**
 * A plugin installed on the daemon's machine: a directory with a `plugin.json`
 * (skills, MCP servers, instructions), copied into the daemon's. Any agent
 * there can have it.
 */
export interface PackageView {
  id: string;
  name: string;
  description?: string;
  version?: string;
  /** When it was installed or last updated, and the directory it came from. */
  at: number;
  from: string;
  /** `at`: the command line or the URL, with `${NAME}` where a value goes. */
  servers: { name: string; kind: "command" | "url"; at: string }[];
  skills: string[];
  instructions?: true;
  /** Its `plugin.json` says `"private": true`: as with `PluginSpec`. */
  private?: true;
  /** The names of the values it cannot do without. Each agent has its own. */
  needs: string[];
  /** What the owner sets for each agent that has it, as `plugin.json` says; then what else `needs` names, as secrets. */
  settings: PluginSetting[];
  /** Code of its own that runs in the daemon (`plugin.json` `daemon`). */
  code?: PackageCode;
  /** What its code tells of, for rules to watch (`plugin.json` `events`). */
  events?: PluginEventKind[];
  /** Parts no agent will have, whatever it is given. */
  problems: { id: string; kind: string; name?: string; state: "failed" | "unsupported"; reason?: string; detail?: string }[];
}

/**
 * The code of an installed plugin (`protocol/src/plugin.ts`). It runs in the
 * daemon, with all the daemon may, once the owner approved these files as
 * they are (`package_code_trust`); any change to any of them is another hash.
 */
export interface PackageCode {
  /** The module the daemon imports, in the plugin's directory. */
  entry: string;
  /** Of every file in the plugin's directory, by path and content. */
  hash: string;
  /** Every file in it, by path. */
  files: string[];
  /** Approved, by whom and when; absent: it is not run. */
  trusted?: { by: string; at: number };
}

/**
 * Something the owner sets for an agent that has a plugin. `label` and
 * `description` are the plugin's own words. `secret`: never shown again once
 * kept. `choice`: one of `options`; `code`: the plugin's code lists them
 * (`GET /options`).
 */
export interface PluginSetting {
  name: string;
  label?: string;
  description?: string;
  kind: "text" | "secret" | "choice";
  required?: true;
  options?: SettingOption[] | "code";
}

/** What a plugin's code lists for a setting (`GET /options?agent=&package=&setting=`, and `values`: what the owner picked and has not saved, JSON, of the settings that are not secrets). `untrusted`: its code is not approved; `not_running`: the agent does not run it now. */
export type SettingOptions = { options: SettingOption[] } | { problem: "untrusted" | "not_running" | "failed" | "not_found"; detail?: string };

/** An agent has an installed plugin, or had it: `on` false keeps its values. */
export interface PackageUse {
  agent: string;
  package: string;
  on: boolean;
  ask: AskMode;
  /** The projects its servers hang on, as with `PluginView`. What else it has (skills, instructions) is had everywhere. */
  mounts: HungOn[];
  /** The names of the values kept; never what they are. */
  values: string[];
  /** Of those, the ones that are no secret (`PluginSetting.kind` not `secret`), as they are. */
  shown?: Record<string, string>;
  /** Why the agent goes without it, though it is on. `gone`: it is not installed here. */
  problem?: "gone" | "failed";
  detail?: string;
}

/** What a server of an installed plugin would run on this machine (GET /trust), for the owner to look at first. */
export interface TrustView {
  /** Names all of it: `package_trust` approves this, and nothing that changed since. */
  hash: string;
  /** The program as it was found. */
  command: string;
  args: string[];
  cwd: string;
  /** The names of what is set in its environment. */
  env: string[];
  /** What the command names inside the plugin's directory. */
  files: string[];
}

/**
 * A request for the server of a part (POST /plugins/<agent>/<plugin>/<part>/fetch):
 * the daemon sends it with the server's own headers and sign-in, which stay
 * there, and to the server's own origin only. The server's answer comes back
 * with status 200, `x-plugin-status` its real one and `x-plugin-headers` its
 * headers as URI-encoded JSON; redirects are not followed. Any other status is the daemon's
 * own, with a `FetchRefused`.
 */
export interface FetchAsk {
  /** A path of the server's URL, or a whole URL at its origin. */
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}
/** `elsewhere`: another origin than the server's. `unsettled`: the sign-in cannot be used just now; it is kept. */
export interface FetchRefused {
  error: string;
  reason: "not_found" | "not_running" | "elsewhere" | "needs_login" | "unsettled" | "too_large" | "unreachable" | "invalid";
}

/** Who somebody is on a messenger, as it names them (`telegram:12345`). */
export interface IdentityView {
  bridge: BridgeKind;
  id: string;
}

/** Someone an agent knows and may write to. Its name is what the agent calls them. */
export interface ContactSpec {
  name: string;
  /** Who they are and what for: the agent chooses by it. */
  description: string;
  kind: "person" | "agent";
  identities: IdentityView[];
}

export interface ContactView extends ContactSpec {
  agent: string;
  /** The note among the agent's own (its `home` project) that is about them, by key. It may not be there yet. */
  note: string;
  /** For another agent: the turns spent on it since the owner last looked, and where it stops (`parked`). */
  budget?: { turns: number; notice: number; limit: number; parked: boolean };
}

/** Someone who wrote and is no contact. The agent did not get it. */
export interface StrangerView extends IdentityView {
  agent: string;
  /** What they call themselves there. */
  name?: string;
  /** The last thing they wrote, cut short. */
  text: string;
  at: number;
  times: number;
}

/** `called`: it answers there when called (mentioned, or answered); `self`: it reads along and decides itself when to say something. */
export type GroupMode = "called" | "self";

/**
 * A group (or a topic in one) the agent reads, all that is said there, since
 * the owner or a contact first called it there. A conversation of its own,
 * with what may be known to all of them; what the owner says to it there
 * their own conversation answers.
 */
export interface GroupView {
  agent: string;
  /** Its conversation's stream. */
  stream: string;
  bridge: BridgeKind;
  /** What it is called there; absent: not known. */
  name?: string;
  /** A topic in a topic group. */
  topic?: true;
  mode: GroupMode;
  /** Who wrote there, but for the owner and the agent, as they are called. */
  people: string[];
  /** When something was last said there. */
  at?: number;
}

/** A conversation the agent is in. */
export interface StreamView {
  agent: string;
  id: string;
  kind: string;
  title?: string;
  unread: number;
  /** The contact it is with, by name. */
  contact?: string;
  /** The messengers it goes to. */
  bridges?: BridgeKind[];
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
  /** The messenger it came in through; absent: written here. */
  via?: string;
  /** What came or went with it, by name. */
  files?: string[];
  /** It says a call the owner allowed was run: what that call came to, as the agent was told it (`text` is without it). */
  result?: string;
  /** The system wrote it (the kit's own record of what happened, a held call that ran), not a person or an agent. */
  system?: true;
}

/** What wrote to the notes: an agent's turn, an upkeep job, the owner, or the system. */
export type MemoryWriter = "turn" | "job" | "owner" | "system";

/** One agent's notes in brief, for counts and the overview. */
export interface MemorySummary {
  agent: string;
  /** Notes, the entry note included. */
  notes: number;
  /** Lines that say something. */
  lines: number;
  /** Last change to any note; null: never written. */
  updatedAt: number | null;
  /** Health findings now. */
  findings: number;
}

/** A line of a note and where it came from. */
export interface MemoryLine {
  /** 0-based line number in the note. */
  index: number;
  text: string;
  kind: "blank" | "heading" | "text";
  /** Identity of its content; null for a line that says nothing. */
  id: string | null;
  /** The write that brought it in. Absent: written before lines were tracked. `agent`: whose turn it was, in notes that agents share, where that is known. */
  via?: { kind: MemoryWriter; id: string; at: number; agent?: string };
  /** The owner wrote it in this note, and nobody else may change it there without asking them. The same words in another note may be somebody else's. */
  protected?: true;
  /** When the messages behind it were sent. */
  heard: number[];
  /** What it said before, newest first: the lines it replaced, as far back as the kept revisions reach. */
  was: { text: string; by: MemoryWriter; at: number; /** As in `via`. */ agent?: string }[];
  /** Last time an upkeep job confirmed it. */
  confirmedAt?: number;
  verdict?: "verified" | "unsourced";
}

export interface MemoryRevision {
  version: number;
  at: number;
  by: MemoryWriter;
  /** As in `MemoryLine.via`. */
  agent?: string;
  deleted: boolean;
}

export interface MemoryNote {
  key: string;
  /** The note every session reads first. */
  entry: boolean;
  title: string;
  version: number;
  updatedAt: number;
  lines: MemoryLine[];
  /** Newest first, as many as the store keeps (at most 12). */
  revisions: MemoryRevision[];
}

/** A health finding, as the memory gives it. */
export interface MemoryFinding {
  kind: "entry_over_budget" | "note_too_large" | "stray_file" | "unsourced" | "stale";
  key: string;
  /** The note it is about. */
  path?: string;
  /** The lines it is about. */
  lines?: { id: string; path: string }[];
  days?: number;
  tokens?: number;
  budget?: number;
}

/** One project's notes in full (GET /memory). */
export interface MemoryView {
  project: string;
  /** The entry note first, then newest change first. */
  notes: MemoryNote[];
  findings: MemoryFinding[];
}

/** One line changed: new text, or null to remove it. */
export interface MemoryEdit {
  key: string;
  /** Of a new line it says nothing. */
  index: number;
  /** What the line read when the edit was made; the edit fails if it reads otherwise now. Null: a new line, at the end of the note, which is begun when there is none. */
  was: string | null;
  text: string | null;
}

/** A lasting grant: something an agent (or its workers) may do without asking again. */
export interface GrantView {
  agent: string;
  /** Whom it is given to, as the approvals keep it (to take it back with). */
  principal: string;
  /** As the approvals keep it: `tool:<name>`, `tool:<name>@<project>` or `runtime:<…>` (to take it back with). */
  what: string;
  /** The tool it allows, for `tool:` grants. */
  tool?: string;
  /** The project it allows it for, by id, where the tool was private; for no other. */
  project?: string;
  /** A runtime's own permission, for `runtime:` grants. */
  runtime?: string;
  /** Given to the agent's workers of this profile rather than to the agent. */
  worker?: string;
  /** Given in one of its conversations held apart, and good there alone: the contact it is with, by name, or the group's stream. */
  apart?: { contact: string } | { group: string };
  /** Who answered "always", and when. Absent for one kept before grants were listed. */
  by?: string;
  at?: number;
  /** The ask it answered, with its title when it is still there. */
  ask?: { stream: string; seq: number; title?: string };
}

/** What is installed of a runtime. `unsupported`: there, but this copy cannot be used (`reason`, raw). */
export type RuntimeInstall =
  | { state: "available"; version?: string; /** Part of the daemon: nothing to install or upgrade. */ bundled?: true }
  | { state: "not_found" }
  | { state: "unsupported"; reason: string; installed?: string; required?: string };

/** Whether a runtime is signed in, in its own words. `unknown`: it cannot tell. */
export type RuntimeAuth =
  | { state: "logged_in"; email?: string; plan?: string; method?: string; expiresAt?: number }
  | { state: "logged_out"; detail?: string }
  | { state: "unknown"; detail?: string };

/** What a sign-in waits for the owner to give. */
export interface RuntimeAsk {
  id: number;
  kind: "text" | "secret" | "manual_code" | "select";
  message: string;
  options?: { id: string; label: string }[];
}

/** Something the owner had done to a runtime: running, or how the last one ended. */
export interface RuntimeJob {
  kind: "install" | "login" | "logout" | "upgrade";
  state: "running" | "done" | "failed" | "cancelled";
  startedAt: number;
  endedAt?: number;
  /** Installing: the step it is at, with a share done when that is measured. */
  step?: { index: number; of: number; label: string; done?: number; total?: number };
  /** Signing in: the page to open, and a code to type there. */
  url?: string;
  code?: string;
  /** Signing in: the runtime's own guidance. */
  info?: string;
  ask?: RuntimeAsk;
  /** Upgraded to. */
  version?: string;
  /** Failed: oar's reason, and the last of what the program said. */
  reason?: string;
  detail?: string;
}

/** A program that runs agents (claude, codex, …) as it is on the daemon's machine. */
export interface RuntimeView {
  id: string;
  name: string;
  /** Null: not looked at yet. */
  install: RuntimeInstall | null;
  /** Absent when it is not installed, or has no sign-in to ask about. */
  auth?: RuntimeAuth;
  /** What the daemon can do to it here and now. */
  can: { install: boolean; login: boolean; logout: boolean; upgrade: boolean };
  /** Its parallel release lines, one of which an install names. */
  lines?: { line: string; description: string }[];
  /** A newer version, once one was looked for. */
  update?: { installed: string; latest: string };
  job?: RuntimeJob;
  /** Its account's limits, for a runtime some agent runs on that can say. */
  quota?: QuotaView;
}

/** What installing a runtime would run, or why the daemon cannot. */
export type InstallPlanView = { ok: true; steps: string[]; source: string } | { ok: false; reason: string; detail?: string; steps?: string[]; source?: string };

export interface ModelView {
  id: string;
  name?: string;
  /** What a session uses when none is named, where the runtime says. */
  default?: true;
  provider?: string;
  /** Listed, but the runtime refuses it: why. */
  disabled?: string;
  /** The levels of thinking it takes, lowest first, as the runtime spells them; absent: none to pick. */
  efforts?: ModelOption[];
  /** The level it uses when none is named, where the runtime says. */
  effort?: string;
  /** The service tiers it takes besides the standard one (`fast`, `priority`); absent: none. */
  tiers?: ModelOption[];
  /** The tier it uses when none is named, where the runtime says. */
  tier?: string;
}

/** One of a model's levels or tiers: its id as the runtime spells it, and the runtime's own name for it. */
export interface ModelOption {
  id: string;
  name?: string;
}

/** The models a runtime takes now. */
export type ModelsView = { ok: true; models: ModelView[] } | { ok: false; reason: "logged_out" | "unavailable"; detail?: string };

/** An agent the owner removed: stopped, exported, and deleted at `purgeAt` unless restored. */
export interface RemovedAgent {
  id: string;
  name: string;
  tone: Tone;
  look?: Look;
  removedAt: number;
  purgeAt: number;
  /** The archive of its data, on the daemon's machine. It stays when the data goes. */
  export: string;
  /** The computer it was moved to, as the owner calls it: it runs there now. */
  to?: string;
}

/** What a new agent gets of another here, or of a template, besides what its own spec says. */
export interface StartFrom {
  /** One of the two. */
  agent?: string;
  template?: string;
  /** The notes, as they are now. Who it is (`SELF_NOTE`) comes either way (protocol 40). */
  memory?: boolean;
  /** The MCP servers and plugins, without the values they were given and their sign-ins. */
  plugins?: boolean;
}

/** An agent's settings, notes and MCP servers, kept to make others from. */
export interface TemplateView {
  id: string;
  name: string;
  at: number;
  spec: Omit<AgentSpec, "name" | "cwd">;
  /** How many lines its notes have. */
  lines: number;
  /** The names of its MCP servers and plugins. */
  plugins: string[];
}

/**
 * The settings that are the owner's own, not one computer's: the same on every
 * daemon they follow. Each daemon keeps when it was last set (`Snapshot.setAt`);
 * an app that follows several brings the others up to the newest
 * (`settings_update` with `at`). The owner's name is one of them too.
 */
export type OwnSetting = "timeZone" | "language" | "notify" | "quiet";
export const OWN_SETTINGS: readonly OwnSetting[] = ["timeZone", "language", "notify", "quiet"];

/** What the owner sets for all agents. */
export interface Settings {
  /** An IANA name; absent: the daemon's machine's. */
  timeZone?: string;
  /** What the agents write to the owner in (`zh-CN`); absent: as they are spoken to. */
  language?: string;
  /** The app may notify. */
  notify: boolean;
  /** Minutes after midnight in the owner's zone, `to` the next day when it is before `from`: the app notifies after them. */
  quiet?: { from: number; to: number };
  approvals: ApprovalMode;
  /** Back everything up by itself, and keep that many of these; absent: only when asked. */
  backup?: { every: "day" | "week"; keep: number };
  /** Days what was said in the conversations is kept; absent: always. */
  keepMessages?: number;
  /** Days a removed agent's data is kept, from the next removal on. */
  keepRemoved: number;
  /** Days the archives of single agents are kept; absent: always. */
  keepExports?: number;
  /** Where extensions of the app are looked for: the addresses of their `index.json`; absent: nowhere. */
  sources?: string[];
}

/**
 * An extension a source has. `api`: the version of the app's extension API it is for, when it is said.
 * `host`: the id of the app it runs in (nsh refuses it in another); absent: pa-home's (`PA_HOME_APP`).
 * One source may list an extension once for each app built on pa-home with an id of its own.
 */
export interface OfferView {
  id: string;
  name: string;
  description?: string;
  version: string;
  api?: string;
  host?: string;
  url: string;
}
/** A plugin a source has (`package_install` with `source` and `name`): its files are listed in the index, each with its hash. */
export interface PluginOffer {
  name: string;
  version: string;
  description?: string;
  /** Where its files are. */
  url: string;
}
/** What a source has now (`GET /extensions`), read when it is asked for. `skipped`: entries nobody can make sense of. */
export interface SourceView {
  source: string;
  name?: string;
  offers: OfferView[];
  /** The plugins it has for the daemon (`plugins` in its index). */
  plugins?: PluginOffer[];
  skipped?: number;
  problem?: { reason: PackageRefused["reason"]; detail: string };
}
/**
 * Why a package did not come (`GET /extension?source=&id=&host=`; else its bytes).
 * `not_found`: no such source, or nothing there. `invalid`: that is no index.
 * `damaged`: another hash than the index has. `other`: another extension than it says, or one for another app.
 */
export interface PackageRefused {
  error: string;
  reason: "unreachable" | "not_found" | "too_large" | "invalid" | "damaged" | "other";
}

/** An archive on the daemon's machine: of everything, or of one agent (one that was removed, or replaced, or exported by the owner). */
export interface BackupView {
  path: string;
  of: "all" | "agent" | "project";
  /** Of a project, as it was before it was replaced: `owner` is the one about the owner. */
  project?: { kind: "owner" | "project"; name: string };
  at: number;
  bytes: number;
  /** Made by itself: it goes when there are newer ones enough. */
  auto?: true;
  /** `here`: that agent is among the running or removed ones, and would be replaced. */
  agents: { id: string; name: string; tone: Tone; look?: Look; runtime: string; here?: true }[];
}

/** Most of an archive that goes in one piece, either way. */
export const ARCHIVE_PIECE = 4 * 1024 * 1024;
/** After a piece: `id` names it for the next ones, `path` is where it is once it is whole. */
export type ArchiveTaken = { ok: true; id: string; path?: string } | { ok: false; error: string };

/** A file for the owner's message goes in pieces of at most this; the first names it, those after carry its `id`. */
export const FILE_PIECE = 4 * 1024 * 1024;
/** The largest file the owner can give, and how many go with one message. */
export const FILE_MAX = 50 * 1024 * 1024;
/** A file a message came with is read in pieces of at most this (`/attachment`). */
export const ATTACHMENT_PIECE = 4 * 1024 * 1024;
export const FILES_MAX = 10;
/** After a piece: `id` names it, for the next pieces and, once it is whole, for the `text` command. */
export type FileTaken = { ok: true; id: string } | { ok: false; error: string; code?: RefusalCode };

/** The daemon and where it runs. */
export interface HostView {
  /** Of the daemon, and of the packages that run the agents. */
  versions: { daemon: string; kit: string; oar: string };
  startedAt: number;
  /** Its directory: every agent's data is in there. */
  home: string;
  /** The machine's time zone. */
  timeZone: string;
  /** Whether it starts at login, and by what. Null: this machine has neither of the two. */
  service: { kind: "launchd" | "systemd"; on: boolean } | null;
  /** Another daemon is about to take its place (`restart_prepare`): nothing new is begun. Absent: none is. */
  restarting?: RestartView;
  /** The app this daemon came with, and its updates (protocol 46). Absent: it takes none (run from its source, or a package that names no update source). */
  update?: UpdateView;
}

/**
 * Updates of the app a daemon came with, asked for from any computer
 * (`update_look`, `update_install`). An app open on the daemon's computer is
 * asked to update itself; else `by` does it, and the daemon is replaced
 * after, as on `restart_prepare`.
 */
export interface UpdateView {
  /** `app`: the app there is started to update itself (nsh's updater), as on a desktop; `self`: the daemon puts it in, on a computer with no desktop to start the app on. */
  by: "app" | "self";
  /** What the update source has, when it is newer than this one. */
  newer?: { version: string; notes?: string };
  /** When the update source was last asked. */
  lookedAt?: number;
  /** Under way. `asking`: the app open there is asked to do it; `app`: an app there does it; `getting`, `putting`: the daemon does (`share`: of the download). Once it is in, `HostView.restarting`. */
  doing?: { step: UpdateStep; since: number; share?: number };
  /** The last try that did not work. */
  failed?: { at: number; step: UpdateStep; detail: string };
}

export type UpdateStep = "looking" | "asking" | "app" | "getting" | "putting";

export interface RestartView {
  since: number;
  /** It ends then at the latest; what still runs goes on after. */
  by: number;
  /** What it is waited for: agents that are at something, runtimes being installed or signed in to, a backup. */
  waits: { agents: string[]; runtimes: string[]; backup?: true };
}

/** `restart_prepare` is good for so long. */
export const RESTART_KEEP_MS = 10_000;

/** A line of the daemon's log; `agent`: the one it is about. */
export interface LogLine {
  at: number;
  text: string;
  agent?: string;
}

/** What helps to find out why something does not work (GET /diagnostics). */
export interface DiagnosticsView {
  /** Where the log is. */
  path: string;
  /** Its last lines, oldest first. */
  log: LogLine[];
  /** What the owner may hand to someone else: states and errors, with names, places and secrets taken out. JSON, to be read first. */
  report: string;
}

/** Which project it was in, where a line of the log says one: by name, or the owner's. Neither: the agent's own. */
export interface InProject {
  project?: string;
  owner?: true;
}

/** What of an item the owner changes. */
export interface TodoState {
  text: string;
  by: TodoBy;
  /** The agent that does it, by name. */
  agent?: string;
  done: boolean;
}

/** Something the owner did, with what one needs to say it. */
export type Did =
  /** In the app or a messenger. `choice` is the label they picked. */
  | { kind: "answer"; title: string; choice?: string; text?: string; lasting?: true }
  /** A rule of the agent's, by its title. */
  | { kind: "rule_set"; title: string; on: boolean }
  | { kind: "rule_remove"; title: string }
  /** What an agent pays attention to, and where, changed; `self`: by the agent. Concerns by label, sources as they were named then. */
  | { kind: "attention_set"; self?: true; on?: boolean; level?: AttentionLevel; added?: AttentionChange[]; removed?: AttentionChange[] }
  /** `provider` absent: no judge any more. */
  | { kind: "judge_set"; provider?: JudgeProvider }
  | ({ kind: "revoke_grant"; what: string; worker?: string; /** It was for the agent's own project alone. */ home?: true } & InProject)
  | { kind: "stop_task"; title: string }
  /** `text` null: the line was removed; `was` null: it is new. `project`: whose notes, by name, when they are not an agent's own; `owner`: the owner's. */
  | { kind: "memory_edit"; lines: { was: string | null; text: string | null }[]; project?: string; owner?: true }
  | { kind: "project_add" | "project_archive" | "project_restore"; project: string }
  /** Where a project stands, in full, before and after; empty: nothing was written. */
  | { kind: "project_status"; project: string; was: string; text: string }
  /** The owner said that it still stands so. */
  | { kind: "project_status_confirm"; project: string; text: string }
  /** What changed of it: its name (`was`), or who takes part, by name. */
  | { kind: "project_change"; project: string; was?: string; joined?: string[]; left?: string[]; /** Where its workers work; absent in it: the agent's own directory. */ cwd?: { was?: string; now?: string } }
  /** `self`: the agent the line is about did it, by itself. */
  | ({ kind: "plugin_mount"; on: boolean; self?: true } & ({ plugin: OwnPlugin } | { plugin: "server" | "package"; name: string }) & InProject)
  /** Whether what hangs on a project is private there. */
  | ({ kind: "mount_set"; private: boolean } & ({ plugin: OwnPlugin | "memory" } | { plugin: "server" | "package"; name: string }) & InProject)
  /** A plugin was given values of its own on a project, by name; none: it has there what it has everywhere again. */
  | ({ kind: "mount_values"; plugin: "server" | "package"; name: string; values: string[] } & InProject)
  | ({ kind: "todo_add" | "todo_remove"; text: string; by: TodoBy; /** By name. */ agent?: string } & InProject)
  | ({ kind: "todo_change"; was: TodoState; now: TodoState } & InProject)
  | { kind: "owner_update"; was?: string; name: string }
  /** One setting, before and after; absent: at its default. */
  | { kind: "settings_update"; setting: keyof Settings; was: Partial<Settings>; now: Partial<Settings> }
  | { kind: "service_set"; on: boolean }
  /** The app and daemon of this computer, from one version to another, as the owner asked. */
  | { kind: "update_install"; from: string; to: string }
  /** An agent, or a project (`project`, by name; `owner`: what is about the owner), as it was in an archive made then. */
  | { kind: "backup_restore"; madeAt: number; project?: string; owner?: true }
  /** `from`: the agent or template it started from, by name. */
  | { kind: "agent_create"; from?: string }
  | { kind: "template_save" | "template_remove"; template: string }
  | { kind: "agent_pause" | "agent_resume" | "agent_restore" }
  /** `to`: the computer it was moved to. */
  | { kind: "agent_remove"; to?: string }
  /** Only the fields that changed. */
  | { kind: "agent_update"; fields: AgentField[]; was: Partial<AgentSpec>; now: Partial<AgentSpec> }
  | { kind: "bridge_connect" | "bridge_disconnect"; bridge: BridgeKind }
  | { kind: "contact_add" | "contact_change"; contact: string }
  /** `note`: what the agent kept of them went too. */
  | { kind: "contact_remove"; contact: string; note?: true }
  | { kind: "plugin_add" | "plugin_update" | "plugin_remove" | "plugin_login" | "plugin_logout"; plugin: string }
  | { kind: "plugin_set"; plugin: string; ask?: AskMode; on?: boolean }
  /** `was`: it is an update, of that version. */
  | { kind: "package_install"; package: string; version?: string; was?: string }
  | { kind: "package_remove"; package: string }
  | { kind: "package_set"; package: string; ask?: AskMode; on?: boolean; values?: true }
  /** One server of it may run, or no longer. */
  | { kind: "package_trust" | "package_untrust"; package: string; server: string }
  /** Its code may run, or no longer. */
  | { kind: "package_code_trust" | "package_code_untrust"; package: string }
  | { kind: "device_add" | "device_remove"; device: string }
  /** `relay`: its host. */
  | { kind: "relay_set" | "relay_off"; relay: string }
  /** `server`: the ntfy server's host, without the topic. */
  | { kind: "push_target_add" | "push_target_remove"; server: string }
  /** Begun; the runtime's job says how it went. */
  | { kind: "runtime"; runtime: string; job: RuntimeJob["kind"] };

/** A concern, by its label, or a source. */
export type AttentionChange = { kind: "concern"; label: string } | AttentionSource;

/** A line of the owner's own log (GET /actions, newest first): what they did, and what an agent changed of what they set up (`plugin_mount`). */
export interface ActionView {
  id: number;
  at: number;
  /** The agent it was about, by the name it had then. */
  agent?: { id: string; name: string };
  did: Did;
  /** `action_undo` takes it back: nothing done since was about the same thing. */
  undo?: true;
  undoneAt?: number;
}

export interface Snapshot {
  /** The daemon's: an older one's lacks what came after it. */
  protocol: number;
  /** The daemon's clock when it took this. */
  now: number;
  owner: { id: string; name?: string };
  settings: Settings;
  /** When the owner's name and each `OwnSetting` were last set here, or a copy of them came; absent: never, at its default. Absent in all from a daemon before protocol 39. */
  setAt?: Partial<Record<"name" | OwnSetting, number>>;
  /** It is within the owner's quiet hours; they end then. */
  quietUntil?: number;
  host: HostView;
  agents: AgentView[];
  removed: RemovedAgent[];
  /** By name. */
  templates: TemplateView[];
  runtimes: RuntimeView[];
  asks: AskView[];
  tasks: TaskView[];
  turns: TurnView[];
  reminders: ReminderView[];
  rules: RuleView[];
  attention: AttentionView[];
  /** Absent: nothing judges, so nothing is put to a judge. */
  judge?: JudgeView;
  streams: StreamView[];
  memory: MemorySummary[];
  /** The owner's first, then each agent's own, then the others by name. */
  projects: ProjectView[];
  grants: GrantView[];
  bridges: BridgeView[];
  contacts: ContactView[];
  strangers: StrangerView[];
  /** Newest first. */
  groups: GroupView[];
  plugins: PluginView[];
  /** Installed on this machine, by name; which agents have them; and every part of what the agents have. */
  packages: PackageView[];
  uses: PackageUse[];
  parts: PartView[];
  usage: UsageView[];
  /** Other devices that can reach this daemon, newest first. */
  devices: DeviceView[];
  /** A code is good now, for one device. */
  pairing?: { code: string; expiresAt: number };
  /** Absent: this daemon uses none. */
  relay?: RelayView;
  /** Oldest first. Without a hub they are kept, and nothing is sent. */
  pushTargets: PushTargetView[];
  /** The hub it is connected by does not take its token for that: none of them is woken. */
  pushRefused?: true;
  /** Backing everything up: under way, when it was done last, and what the last try failed on. */
  backup: { making: boolean; last?: { at: number; path: string }; problem?: { at: number; detail: string } };
  /** Another number with every change of the owner's log: read it again. */
  actions: number;
}

export type Command =
  | { kind: "answer"; agent: string; stream: string; seq: number; choice: string }
  /** `files`: given first (`POST /file`), whole, at most `FILES_MAX`; then `text` may be empty. */
  | { kind: "text"; agent: string; text: string; stream?: string; files?: string[] }
  | { kind: "stop_task"; agent: string; task: string }
  | { kind: "note_task"; agent: string; task: string; text: string }
  /** The agent stops the turn it is taking in this conversation; `not_found`: it is taking none there. */
  | { kind: "turn_stop"; agent: string; stream: string }
  /** Take a lasting grant back: what it allowed is asked about again. */
  | { kind: "revoke_grant"; agent: string; principal: string; what: string }
  /** The owner changes lines of a project's notes, all or none. */
  | { kind: "memory_edit"; project: string; edits: MemoryEdit[] }
  /** The owner writes where a project stands, in place of all that was there; empty: nothing is. Refused (`changed`) when it is not at `version` any more (0: nobody wrote it yet), `invalid` past `STATUS_MAX`. An agent may write over it again. */
  | { kind: "project_status"; project: string; text: string; version: number }
  /** The owner says that it still stands as it was written `at` (`ProjectView.status`). Nothing is written, and no agent is told. Refused (`changed`) when it was written anew since, `not_found` when nothing is written. */
  | { kind: "project_status_confirm"; project: string; at: number }
  /** A new project (the result names it), or another name, other agents and another directory for the one named (`cwd` absent: none). Refused (`taken`) when another has the name, `invalid` when a new `cwd` is no directory there. An agent that no longer takes part has it closed. */
  | { kind: "project_save"; project?: string; name: string; agents: string[]; cwd?: string }
  /** Put it away, notes and all: it is closed for the agents that have it open, and they are told at their next turn. */
  | { kind: "project_archive"; project: string }
  | { kind: "project_restore"; project: string }
  /** Hang a plugin on a project, or take it off: what it has there stays, and is back with it. One an agent was given hangs only where that agent takes part (else refused, `invalid`; `not_found`: it has no such one). Refused (`unsupported`) for any other than these: its notes always are there. */
  | ({ kind: "plugin_mount"; project: string; on: boolean } & Mountable)
  /** What hangs on a project, or its notes, is private there (`MountView`), or not. Refused (`not_found`) when it does not hang there. */
  | ({ kind: "mount_set"; project: string; private: boolean } & OnProject)
  /** What a plugin is given on that project alone, over what the agent has it with: environment or headers of a server, the values of a package. `values`: whole; one without a `value` stays as kept, and none at all: as everywhere else. Refused (`not_found`) when it does not hang there. */
  | ({ kind: "mount_values"; project: string; values: { name: string; value?: string }[] } & GivenPlugin)
  /** Something to do, where `todo` hangs on the project (else refused, `not_found`). `agent`: with `by: "agent"`, and only then, which one: it takes part in the project (else refused, `invalid`), and is told, which wakes it. */
  | { kind: "todo_add"; project: string; text: string; by: TodoBy; agent?: string }
  /** Refused (`changed`) when it is not at `version` any more. With `text` it is in the owner's words from then on. An agent it is given to is told, as with `todo_add`. */
  | { kind: "todo_change"; project: string; todo: string; version: number; text?: string; by?: TodoBy; agent?: string; done?: boolean }
  | { kind: "todo_remove"; project: string; todo: string; version: number }
  /** A rule of an agent's goes on, or waits (`on: false`) until it is let go on. Refused (`not_found`) for one that is not there or ended. */
  | { kind: "rule_set"; agent: string; rule: string; on: boolean }
  | { kind: "rule_remove"; agent: string; rule: string }
  /** What an agent pays attention to, and where; what is absent stays. `concerns` whole: one without `id` is new, the owner's. Refused (`invalid`) past `ATTENTION_MAX`, for a source twice or an empty label. */
  | { kind: "attention_set"; agent: string; on?: boolean; level?: AttentionLevel; concerns?: { id?: string; label: string; about?: string }[]; sources?: AttentionSource[] }
  /** What judges for every agent; null: nothing does. `key` absent: the one kept stays, refused (`invalid`) when none is, or it was another provider's. */
  | { kind: "judge_set"; judge: { provider: JudgeProvider; model?: string; url?: string; key?: string } | null }
  /** What the agents call the owner. `at`: as on `settings_update`. */
  | { kind: "owner_update"; name: string; at?: number }
  /**
   * Change these; null takes one back to its default. Refused (`invalid`) with the one that is not.
   * `at`: a copy of what the owner set on another computer then, only of `OwnSetting`s: each is
   * taken where it was set before (`Snapshot.setAt`, or at the same time to a value whose JSON
   * sorts before it), and none goes in the owner's log.
   */
  | { kind: "settings_update"; settings: { [K in keyof Settings]?: Settings[K] | null }; at?: number }
  /** Start the daemon at login, or no longer. The one that runs goes on either way. */
  | { kind: "service_set"; on: boolean }
  /**
   * Begin nothing new: whoever says this puts another daemon in the place of
   * this one, once what is under way is over (`HostView.restarting`), at `by`
   * whatever still runs. Not said again within `RESTART_KEEP_MS`, this one goes
   * on as before. The earliest `by` holds, so a past one ends the wait.
   */
  | { kind: "restart_prepare"; by: number }
  /** Ask the update source now (`HostView.update`). Refused (`unsupported`) when this daemon takes no updates. */
  | { kind: "update_look" }
  /**
   * Put the newest in, the app and this daemon with it; this daemon is then
   * replaced once what is under way is over. Refused: `unsupported` when it
   * takes no updates, `not_found` when there is nothing newer, `busy` while
   * one is under way.
   */
  | { kind: "update_install" }
  /** From the app on the daemon's computer only (`invalid` from another device): it updates itself as it was asked (`taken`), cannot (`cannot`), or it did not work (`failed`, `detail`). */
  | { kind: "update_app"; said: "taken" | "cannot" | "failed"; detail?: string }
  /** A new agent, started at once. The result names it. */
  /** `self`: what the owner wrote of who it is (`SELF_NOTE`), their lines there; only without `from`, which brings its own (protocol 40). Refused (`invalid`) past `SELF_MAX`. */
  | { kind: "agent_create"; spec: AgentSpec; from?: StartFrom; self?: string }
  /** Keep what an agent is now to make others from. Refused (`taken`) when there is one of that name. */
  | { kind: "template_save"; agent: string; name: string }
  | { kind: "template_remove"; template: string }
  /** New settings, whole. Refused (`changed`) when the agent is past `version`. */
  | { kind: "agent_update"; agent: string; version: number; spec: AgentSpec }
  /** Stop it until it is resumed; what it has stays readable. */
  | { kind: "agent_pause"; agent: string }
  /** Start a paused agent, or try again with one in `error`. */
  | { kind: "agent_resume"; agent: string }
  /** Stop it, export its data (the result says where), and delete that after a grace period. `to`: it goes on on that computer. */
  | { kind: "agent_remove"; agent: string; to?: string }
  /** Take a removed agent back, before its data is gone. */
  | { kind: "agent_restore"; agent: string }
  /** Give the agent a Telegram bot, or another one. Refused (`invalid`, `token`) when Telegram does not take the token, `taken` when another agent here has the bot. */
  | { kind: "telegram_connect"; agent: string; token: string }
  /** Give the agent a Feishu or Lark app's bot, or another one. Refused (`invalid`; `app`, `secret`, or `bot` when the app has no bot turned on) when the platform does not take it, `taken` when another agent here has the app. */
  | { kind: "lark_connect"; agent: string; appId: string; appSecret: string; region: LarkRegion }
  /** Begin a sign-in to WeChat; it goes on as the bridge's `login`. */
  | { kind: "wechat_login"; agent: string }
  /** The number the owner's phone shows. */
  | { kind: "wechat_code"; agent: string; code: string }
  /** End the sign-in, or put away one that came to nothing. */
  | { kind: "wechat_cancel"; agent: string }
  /** Try the same account again now. */
  | { kind: "bridge_retry"; agent: string; bridge: BridgeKind }
  /** Forget the account, and who the owner is there. */
  | { kind: "bridge_disconnect"; agent: string; bridge: BridgeKind }
  /** Add a contact, or change the one of that name. */
  | { kind: "contact_save"; agent: string; contact: ContactSpec }
  /** What the agent keeps of them (`ContactView.note`) goes too, and both are back when it is undone. */
  | { kind: "contact_remove"; agent: string; name: string }
  | { kind: "stranger_forget"; agent: string; bridge: BridgeKind; id: string }
  /** How it is with a group; `off`: it no longer reads it, until the owner calls it there again. */
  | { kind: "group_mode"; agent: string; stream: string; mode: GroupMode | "off" }
  /** The owner looked: a conversation with another agent that was stopped may go on. */
  | { kind: "peer_continue"; agent: string; name: string }
  /** Give the agent an MCP server. The agent starts again with it once it was tried. */
  | { kind: "plugin_add"; agent: string; plugin: PluginSpec }
  /** Change the one of that name. */
  | { kind: "plugin_update"; agent: string; plugin: PluginSpec }
  /** Only whether it is asked about, or used at all. */
  | { kind: "plugin_set"; agent: string; name: string; ask?: AskMode; on?: boolean }
  /** Take it away, with its values and its sign-in. */
  | { kind: "plugin_remove"; agent: string; name: string }
  /** Connect to it now. Here and in the next three `package` names the plugin the server `name` is of, and `project` the part of it that is for that project (`PartView.project`); no `package`: the owner gave the agent that server by hand. */
  | { kind: "plugin_retry"; agent: string; name: string; package?: string; project?: string }
  /** Begin a sign-in: the answer's `open` is the page for the browser. `say`: what the browser shows at the end. */
  | { kind: "plugin_login"; agent: string; name: string; package?: string; project?: string; say: { done: string; failed: string } }
  /** Where the browser was sent back to, pasted, when it could not reach the daemon. */
  | { kind: "plugin_login_finish"; agent: string; name: string; package?: string; project?: string; given: string }
  | { kind: "plugin_logout"; agent: string; name: string; package?: string; project?: string }
  /** Copy a plugin directory of the daemon's machine into the daemon's own, or one a source has (`SourceView.plugins`). One of the same name is replaced, and the agents that have it start again. The result names it. */
  | { kind: "package_install"; path: string }
  | { kind: "package_install"; source: string; name: string }
  /** Take it away, from every agent too, with its values and sign-ins. What it kept in the agents' directories stays. */
  | { kind: "package_remove"; package: string }
  /** Give an agent an installed plugin, or change how it has it. `values`: whole; one without a `value` stays as kept. */
  | { kind: "package_set"; agent: string; package: string; on?: boolean; ask?: AskMode; values?: { name: string; value?: string }[] }
  /** Let a server of it run what `TrustView` showed. Refused (`changed`) when that is not what it would run any more. */
  | { kind: "package_trust"; agent: string; package: string; name: string; project?: string; hash: string }
  | { kind: "package_untrust"; agent: string; package: string; name: string; project?: string }
  /** Let its code run, as `PackageCode` showed it: in every agent that has it, which start again. Refused (`changed`) when the files are not those any more. */
  | { kind: "package_code_trust"; package: string; hash: string }
  | { kind: "package_code_untrust"; package: string }
  /** Take back something the owner did (`ActionView.undo`). Refused (`changed`) when it can no longer be. */
  | { kind: "action_undo"; id: number }
  /** Make a code that lets another device in; the one before is no longer good. */
  | { kind: "pair_begin" }
  | { kind: "pair_cancel" }
  /** Shut a device out, at once. */
  | { kind: "device_remove"; id: number }
  /** Be reachable through this relay, which takes daemons that have its key. `key` is that, or the token (`pac_…`) of the hub it asks; `hub` is where that is, when it is not behind the relay's own address. Refused with `url`, `key` or `hub`, the one that is none; `relay` says how it goes. */
  | { kind: "relay_set"; url: string; key: string; hub?: string }
  /** No longer; devices that came through it stay known. */
  | { kind: "relay_off" }
  /** Wake the owner there too (`PushTargetView`). Refused (`invalid`) with `address` or `text`, the one that is none; `taken` when the address is there already. */
  | { kind: "push_target_add"; address: string; text: string }
  | { kind: "push_target_remove"; id: number }
  /** Back everything up now. It goes on after the answer (`Snapshot.backup`). */
  | { kind: "backup_make" }
  /** One agent as an archive, running or not; the result says where. */
  | { kind: "agent_export"; agent: string }
  /**
   * Bring agents back from an archive: these, or all in it. One that is here is
   * exported and then replaced; one that is not comes as it was. `settings`: the
   * owner's name, the settings, the templates and the projects too, with what
   * is about the owner; a project that is here is exported and replaced like
   * an agent, and closed for the agents that have it open. The archive may be
   * of one project, too. Refused (`taken`) when another agent has its id,
   * `invalid` (`backup`) when it is no archive or a damaged one.
   * `paused`: one that was not here is not started.
   */
  | { kind: "backup_restore"; path: string; agents?: string[]; settings?: boolean; paused?: boolean }
  /** Delete one of the archives of `/backups`. */
  | { kind: "backup_delete"; path: string }
  /** Write the report of `/diagnostics` to a file; the result says where. */
  | { kind: "diagnostics_save" }
  /** Read the limits of the accounts the agents run on now. */
  | { kind: "quota_check" }
  /** Look again at what is installed, signed in and newer: one runtime, or all. */
  | { kind: "runtime_check"; runtime?: string }
  /** Run its own installer, sign-in, sign-out or updater. They go on after the answer, as its `job`. */
  | { kind: "runtime_install"; runtime: string; line?: string }
  | { kind: "runtime_login"; runtime: string }
  | { kind: "runtime_logout"; runtime: string }
  | { kind: "runtime_upgrade"; runtime: string }
  /** What the sign-in asked for (`RuntimeAsk.id`). Goes to the runtime only: kept and logged nowhere. */
  | { kind: "runtime_reply"; runtime: string; ask: number; text: string }
  /** Stop a sign-in. */
  | { kind: "runtime_cancel"; runtime: string };

/**
 * Why a directory was not installed. `reserved`: the daemon has a part of that
 * name itself; `leads_outside`: a link in it does.
 */
export type InstallProblem = "no_manifest" | "bad_name" | "reserved" | "leads_outside" | "too_large";

/**
 * Why a command was not done, where the app has words for it. `invalid` names
 * the setting (`field`); `changed`: made on a version that is no longer the
 * latest; `not_running`: the agent has to run for it; `busy`: something else is
 * being done to that runtime; `unsupported`: the daemon cannot do that to it;
 * `unreachable`: a service outside did not answer; `taken`: another agent has it.
 */
export type RefusalCode = InstallProblem | "not_found" | "not_running" | "changed" | "invalid" | "settled" | /** The notes, or what is still to do, would be longer, or more, than are kept. */ "too_much" | "busy" | "unsupported" | "unreachable" | "taken" | SignInProblem;

/** What a refused command was about: a setting of an agent, a bot's token, a Lark app (its id, secret, or bot), a contact. */
export type RefusedField = AgentField | keyof Settings | "token" | "contact" | "at" | "values" | "backup" | "code" | "url" | "key" | "hub" | "agents" | "app" | "secret" | "bot" | "address" | "text" | "self";

export type CommandResult = { ok: true; agent?: string; /** The project that was made. */ project?: string; /** The plugin that was installed. */ package?: string; /** A page to open in the browser. */ open?: string; /** A file it wrote, on the daemon's machine. */ path?: string } | { ok: false; error: string; code?: RefusalCode; field?: RefusedField };

/** What arrives on `/events`. */
export type ServerEvent = { kind: "snapshot"; snapshot: Snapshot };
