// What the approvals write into the record for people to read: an ask's title,
// its options and its last line once settled. They are written when the call
// is held, and read wherever the ask is (this app, a messenger, the agent's
// own context), so they are given here, in the owner's language, through the
// kit's own text option; so are the lines it writes into a conversation (a
// held call run, expired, withdrawn), which the owner reads there too. What
// only the model reads, as a call's result, keeps the kit's words.

import { type ForwardedMessage, type MessengerText, messengerText } from "@rien7/agent/bridges/messenger";
import { type ApprovalText, kitDefaults } from "@rien7/agent/kit";
import type { AgentPeersText } from "@rien7/agent/kit/agent-peers";
import { redact, summary, type Tool } from "@rien7/agent/tools";
import { type OwnPlugin, PROJECT_FIELD, STATUS_NOTE, type TodoState } from "../../protocol/src/index.ts";
import { isGiven } from "./mounts.ts";
import type { From, OutsideHold } from "./outside.ts";
import { agentOfHome, HOME, OWNER } from "./project-ids.ts";

/** In the line told once a call the owner allowed was run: between what was done and what the call came to, which is for the agent. */
const RESULT = "，结果：";

/**
 * An entry's text as people read it: of the line told once a call the owner
 * allowed was run (the kit's `applied` in its data), what was done, and apart
 * what the call came to. Any other is as it is.
 */
export function appliedParts(text: string, data: Record<string, unknown> | undefined): { text: string; result?: string } {
  const at = data?.applied === undefined ? -1 : text.indexOf(RESULT);
  return at < 0 ? { text } : { text: text.slice(0, at), result: text.slice(at + RESULT.length) };
}

/** A name followed by Chinese: a space after a Latin end. */
const then = (name: string, rest: string) => (/[A-Za-z0-9]$/.test(name) ? `${name} ${rest}` : `${name}${rest}`);

const clip = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
const plain = (x: unknown, max: number) => clip(typeof x === "string" ? x.replace(/\s+/g, " ").trim() : summary(x, max), max);

/**
 * A held call in words: what the tool does (its `title`, else its name) and
 * what it was called with, secrets masked. One value reads as itself in
 * 「」; several as `name：value`.
 */
export function callWords(tool: Tool<unknown>, input: unknown): string {
  // A tool of an MCP server says what it does in its own words, often English.
  const what = tool.title && !/^[\x20-\x7e]/.test(tool.title) ? tool.title : `用 ${tool.title ?? tool.name}`;
  const v = redact(tool.input, input);
  if (v === undefined || v === null || v === "") return what;
  if (typeof v !== "object") return `${what}「${plain(v, 60)}」`;
  const fields = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined && x !== null && x !== "");
  if (!fields.length) return what;
  if (fields.length === 1) return `${what}「${plain(fields[0]![1], 60)}」`;
  return `${what}：${fields.map(([k, x]) => `${k} ${plain(x, 30)}`).join("，")}`;
}

/** An input but for one field. One that has no fields (none was given, say) is as it is. */
function without(input: unknown, field: string): unknown {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return input;
  const { [field]: _, ...rest } = input as Record<string, unknown>;
  return rest;
}

/** The tool that asks the owner about a line of theirs (`owner-line.ts`): asked for in words of its own, with all that is to change, as that is what they agree to. */
export const ASK_OWNER = "memory_ask_owner";

/** The tool by which an agent proposes a project (`project-propose.ts`), and what there is of that name already: one it has no part in, or that was put away. */
export const PROPOSE = "project_propose";
export type Proposed = { there?: undefined } | { there: string; away: boolean; /** It has no part in it yet. */ joins: boolean };

function proposeAsk(input: unknown, d: Proposed): { what: string; options: { once: string; deny: string; stop: string } } {
  const { name, why } = input as { name: string; why: string };
  const because = `。原因：${plain(why, 300)}`;
  if (d.there === undefined) return { what: `想建一个项目${quoted(name)}${because}`, options: { once: "建", deny: "不建", stop: "不建，并停下" } };
  const done = [d.away ? "把项目拿回来" : "", d.joins ? "让 agent 加入" : ""].filter(Boolean).join("，并");
  return {
    what: `想建一个项目${quoted(name)}。这是已有的项目${quoted(d.there)}${d.away ? "，收起来了" : ""}；同意就${done}，不另建${because}`,
    options: { once: d.away ? "拿回来" : "让它加入", deny: "不用", stop: "不用，并停下" },
  };
}

/** What is asked, and what the answers are called: that it is changed, or removed, or not. What each does is as for any held call. */
function lineAsk(input: unknown): { what: string; options: { once: string; deny: string; stop: string } } {
  const { space, old, new: to } = input as { space?: string; old: string; new?: string };
  const [was, now] = [old, to].map((t) => t && lineBody(t).replace(/\s+/g, " "));
  const where = space === undefined ? "你写在它记忆里的" : `你写在「${space === OWNER ? "我" : space}」里的`;
  return now
    ? { what: `想改${where}一条，把「${was}」改成「${now}」`, options: { once: "改", deny: "不改", stop: "不改，并停下" } }
    : { what: `想删掉${where}一条：「${was}」`, options: { once: "删掉", deny: "不删", stop: "不删，并停下" } };
}

/** The tool by which a conversation with others asks the owner for what it does not have (`session-plugin.ts`), and the answer that says nothing of it. */
export const OWNER_SAYS = "ask_owner";
export const NOT_SAID = "不告诉对方";

const quoted = (t: string, max = 200) => `「${clip(t.replace(/\s+/g, " ").trim(), max)}」`;
/** Some of them, and how many there are when that is not all. */
const some = (lines: string[], most = 6) => `${lines.slice(0, most).map((l) => quoted(lineBody(l))).join("")}${lines.length > most ? `等 ${lines.length} 条` : ""}`;
const doneBy = (t: Pick<TodoState, "by" | "agent">) => (t.by === "owner" ? "你来做" : then(t.agent ?? "agent", "来做"));

/** Whose words, or which tool, a turn had in it; empty: nothing of others. */
function fromWords(from: readonly From[]): string {
  const names = (kinds: From["kind"][]) => from.filter((f) => kinds.includes(f.kind)).map((f) => f.name);
  const [people, workers, tools] = [names(["person", "agent"]), names(["worker"]), names(["tool"])];
  const all = [
    people.length ? `读了${people.slice(0, 3).map((n) => (n ? quoted(n, 40) : "一个已经不在的 agent ")).join("")}${people.length > 3 ? `等 ${people.length} 个人或 agent ` : ""}写的话` : "",
    workers.length ? "读了它派出去的 worker 写的话" : "",
    names(["unknown"]).length ? "读了查不到是谁写的笔记" : "",
    tools.some(Boolean) ? `用了外部工具 ${tools.filter(Boolean).slice(0, 3).map((n) => clip(n, 60)).join("、")}${tools.length > 3 ? ` 等 ${tools.length} 个` : ""}` : "",
    tools.includes("") ? "有几次工具调用没记下来" : "",
    names(["background"]).length ? "接着后台跑完的事" : "",
  ].filter(Boolean);
  return all.length ? `。这一轮它${all.join("，")}，所以先问你` : "";
}

const PLUGIN: Record<OwnPlugin, string> = { todo: "待办" };

/** An agent would write into what is about the owner, or change what hangs on a project, in a turn that has others' words in it (`outside.ts`): what exactly, and where those are from. */
function outsideAsk({ from, change: c }: OutsideHold, call: () => string): { what: string; options?: { once: string; deny: string; stop: string } } {
  const write = { once: "写进去", deny: "不写", stop: "不写，并停下" };
  const change = { once: "改", deny: "不改", stop: "不改，并停下" };
  const remove = { once: "删掉", deny: "不删", stop: "不删，并停下" };
  const ask = (what: string, options: typeof write) => ({ what: `${what}${fromWords(from)}`, options });
  // What it does is said as for any other call of the tool.
  if (c.kind === "call") return { what: `${call()}${fromWords(from)}` };
  const own = agentOfHome(c.project) !== null;
  const where = c.project === OWNER ? "「我」" : own ? "自己" : `「${c.name}」`;
  const its = `${where}的`;
  switch (c.kind) {
    case "note": {
      const [a, r] = [c.added, c.removed];
      const notes = `${its}${c.key === STATUS_NOTE && c.project !== OWNER && agentOfHome(c.project) === null ? "现状" : "笔记"}`;
      if (a.length && r.length) return ask(`想改${notes}，去掉${some(r)}，写上${some(a)}`, change);
      if (a.length) return ask(`想在${notes}里写上${some(a)}`, write);
      return r.length ? ask(`想从${notes}里删掉${some(r)}`, remove) : ask(`想调整${notes}的顺序和排版`, change);
    }
    case "todo_add":
      return ask(`想在${its}待办里加一条${quoted(c.text, 300)}（${doneBy(c)}）`, write);
    case "todo_remove":
      return ask(`想从${its}待办里删掉${quoted(c.text, 300)}`, remove);
    case "todo_change": {
      const { was, now } = c;
      const to = [now.text !== was.text ? `改成${quoted(now.text, 300)}` : "", now.by !== was.by || now.agent !== was.agent ? `换成${doneBy(now)}` : "", now.done !== was.done ? (now.done ? "标成做完了" : "标成还没做完") : ""].filter(Boolean);
      return ask(`想把${its}待办${quoted(was.text, 300)}${to.join("，") || "原样再存一次"}`, change);
    }
    case "mount": {
      const what = isGiven(c.plugin) ? ` ${c.plugin.name}` : PLUGIN[c.plugin.plugin];
      return ask(c.on ? `想给${where}挂上${what}` : `想从${where}${own ? "那里" : ""}卸下${what}`, change);
    }
  }
}
const isOutside = (d: unknown): d is OutsideHold => !!d && typeof d === "object" && "change" in d && "from" in d;

/** What a line of the notes says, without its list marker. */
export const lineBody = (line: string) => line.trim().replace(/^(?:[-*+]|\d+[.)])\s+/, "");

/** A tool as the record names it to people. */
const toolWords = (tool: string) => (tool === "project_status" ? "改现状" : tool === PROPOSE ? "建项目" : tool === ASK_OWNER || /^memory_(write|edit|delete)$/.test(tool) ? "改笔记" : /^todo_(add|change|remove)$/.test(tool) ? "改待办" : tool === "plugin_mount" || tool === "plugin_unmount" ? "改挂着的插件" : tool);

/** Where a call is made for: the project, as the owner knows it. Nothing for the agent's own, which says no more than who asks. */
const inWhere = (project: string | undefined, called: Called): string => {
  if (project === undefined || agentOfHome(project) !== null) return "";
  return project === OWNER ? "在「我」里" : `在「${called(project) ?? project}」里`;
};

/** Why a call the owner agreed to was not done after all: said in the conversation, with the outcome. */
export const NOT_DONE = {
  gone: (project: string) => `项目「${project}」已经不在了`,
  archived: (project: string) => `「${project}」已经收起来了`,
  left: (project: string) => `agent 已经不参与「${project}」了`,
  renamed: (was: string, now: string) => `「${was}」现在是另一个项目的名字，原来那个改叫「${now}」了`,
  written: (project: string) => `「${project}」的现状在问主人之后又改过，先打开看看现在写的是什么`,
};
/** The kit does not say why a tool is not to be had for the project it was allowed for, or at all. */
const NOT_THERE = "它要用在的那个项目收起来了，或者 agent 不再参与，或者那里用不了这个工具了";
/** These come before anything was done. */
const BEFORE = new Set(["denied", "invalid_input", "not_found", "conflict"]);
/** Why it was not done, read off the outcome as the kit gives it; undefined: it was, or it is not known. */
const notDone = (outcome: string): string | undefined => {
  if (!outcome.startsWith('{"error":')) return undefined;
  let e: { code?: string; message?: string; issues?: { path?: string }[] } | undefined;
  try {
    e = JSON.parse(outcome).error;
  } catch {
    return undefined;
  }
  if (!e?.message || !BEFORE.has(e.code ?? "")) return undefined;
  return e.issues?.some((i) => i.path === PROJECT_FIELD) || e.message.startsWith(`the ${PROJECT_FIELD} it was allowed for`) || e.message.startsWith("there is no tool ") ? NOT_THERE : e.message;
};

/** What the agents' tools call a project, by id. */
type Called = (project: string) => string | undefined;

/** Whom one of an agent's conversations beside the owner's is with; undefined: not known. */
type With = (run: string) => { kind: "contact" | "group"; name: string } | undefined;

export function approvalText(agentName: string, called: Called, withWhom: With = () => undefined): Partial<ApprovalText> {
  /** Who asks: also from which conversation, when it is not the owner's, and for which task. */
  const who = (r: { context?: string; turn: { run?: string } | null }) => {
    const a = r.turn?.run === undefined ? undefined : withWhom(r.turn.run);
    return [...(a ? [a.kind === "contact" ? `和${quoted(a.name, 40)}的对话` : `${quoted(a.name, 40)}的群`] : []), ...(r.context ? [r.context] : []), agentName].join(" · ");
  };
  const callIn = (r: Parameters<ApprovalText["tool"]>[0]) => `想${inWhere(r.turn.mount, called)}${callWords(r.tool, r.mountParam ? without(r.call.input, r.mountParam) : r.call.input)}`;
  return {
    ask: (r) => {
      if (r.kind !== "tool") return undefined;
      const said: { what: string; options?: { once: string; deny: string; stop: string } } | null = r.tool.name === ASK_OWNER ? lineAsk(r.call.input) : r.tool.name === PROPOSE ? proposeAsk(r.call.input, (r.details ?? {}) as Proposed) : isOutside(r.details) ? outsideAsk(r.details, () => callIn(r)) : null;
      if (!said) return undefined;
      const { what, options } = said;
      return { title: then(who(r), what), ...(options ? { options } : {}) };
    },
    // The kit's `input` is the call as JSON; the call itself reads better.
    tool: (r) => then(who(r), `${callIn(r)}${r.reason && r.reason !== kitDefaults.mcp.askReason ? `。${r.reason}` : ""}`),
    runtime: (r) => then(who(r), r.ask.text ? `想${r.ask.text}` : r.ask.tool ? `想用 ${r.ask.tool}` : `想要 ${r.type} 权限`),
    question: (r) => {
      const asked = r.questions.map((q) => q.question).join(" / ");
      if (r.type !== OWNER_SAYS) return then(who(r), `问：${asked}`);
      return then(who(r), `问你：${asked}${/[。？！.?!]$/.test(asked) ? "" : "。"}你回的话它会转告对方`);
    },
    applied: (tool, outcome) => {
      const why = notDone(outcome);
      return why === undefined ? `你允许的 ${toolWords(tool)} 已经执行了${RESULT}${outcome}` : `你允许的 ${toolWords(tool)} 没有执行：${why}`;
    },
    expired: (tool) => `等你允许的 ${toolWords(tool)} 过期了，没有执行；还需要的话会再问你`,
    withdrawn: (tool, began) => (began ? `${toolWords(tool)} 已经允许并在执行，这时那件事被停下了：它可能已经生效` : `${toolWords(tool)} 没有执行，也不会了：那件事被停下了`),
    answered: (tool, d) => (d === "allow" ? `${toolWords(tool)} 被允许了，可以再调用一次` : `${toolWords(tool)} 被拒绝了`),
    outcome: (label, by) => `${label} · ${by}`,
    closed: "不再等这个回答了",
    waiting: (t) => `在等你回答：${t}`,
    replied: (l) => `已回答：${l}`,
    stopped: (t) => `拒绝了，并停下：${t}`,
    options: { once: "允许一次", always: "以后都允许", deny: "拒绝", stop: "拒绝并停下" },
    // Of a tool where it is private: there and nowhere else. The name is what the agent's tools call the project.
    alwaysFor: (name) => `以后在${name === OWNER ? "「我」里" : name === HOME ? "它自己那里" : `「${name}」里`}都允许`,
  };
}

const withPeer = (p: { id: string; name?: string }) => `和「${p.name ?? p.id}」`;

/** What the record says when two agents have talked long without a person looking. */
export const peersText: Pick<AgentPeersText, "notice" | "parked"> = {
  notice: (p, u) => `${withPeer(p)}已经自己聊了 ${u.turns} 轮，再聊 ${u.limit - u.turns} 轮就会停下，等你看一眼`,
  parked: (p, u) => `${withPeer(p)}自己聊了 ${u.turns} 轮，先停下了：你看过或者写一句，才会继续`,
};

/**
 * What is written into an agent's chat when the owner gives it something to do
 * (`Host.handed`), which wakes it: where, and which one. For the agent alone,
 * the app and the messengers do not show it. Not what the item says: that may
 * be in the words of another agent, and this is taken for the owner's doing.
 * It reads them with its tools, where they count as whose they are
 * (`outside.ts`). `name`: the project as the agent's tools take it.
 */
export function handedText(project: string, name: string, todo: string): string {
  return `${whereFor(project, name)}的待办里有一件交给你做：${todo}`;
}

/** A project to an agent: what the owner calls it, and its tools (`name`). */
const whereFor = (project: string, name: string) => (project === OWNER ? `「我」（${name}）` : agentOfHome(project) !== null ? `你自己（${name}）` : `「${name}」`);

/** Text with the project it is about under it, so that the turn it wakes knows: a reminder that is due, what a plugin's code tells. The owner reads it too. */
export const reminderText = (text: string, project: string | undefined, name: string | undefined) => (project === undefined ? text : `${text}\n（属于${whereFor(project, name ?? project)}）`);

const FILE: Record<string, string> = { image: "图片", file: "文件", voice: "语音", audio: "音频", video: "视频" };

/** What stands in a messenger's message for what is not text: part of the record, and read by the people there. */
export const messengerWords: MessengerText = {
  quote: (t) => messengerText.quote(t),
  notTaken: ({ kind, name }, why) => `[${FILE[kind] ?? "文件"}${name ? ` ${name}` : ""}：${why === "too_large" ? "太大了，没有收" : why === "failed" ? "没能取到" : "没有收"}]`,
  notSent: ({ name }) => `[文件 ${name} 没能发出]`,
  voice: (words) => (words === null ? "[语音，没有转成文字]" : `[语音] ${words}`),
  sticker: (emoji) => (emoji ? `[表情 ${emoji}]` : "[表情]"),
  other: () => "[一条这里显示不了的消息]",
  forwarded: (messages, more) => (messages === null ? "[合并转发的消息，没能读到]" : forwardedLines(messages, more).join("\n")),
  added: () => "[把你拉进了这个群]",
};

/** A time on this computer's clock, to the minute. */
const minute = (iso: string) => {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, "0");
  return Number.isNaN(d.getTime()) ? iso : `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

/** Messages forwarded as one: who and when, then what each said under them. */
function forwardedLines(messages: ForwardedMessage[], more: number): string[] {
  const out = ["[合并转发的消息]"];
  for (const m of messages) {
    out.push(`${m.name ?? "某人"}${m.at ? `（${minute(m.at)}）` : ""}：`);
    const body = [...(m.text ? m.text.split("\n") : []), ...m.kept.map((k) => `[${FILE[k] ?? "文件"}]`), ...(m.forwarded ? forwardedLines(m.forwarded, 0) : [])];
    for (const line of body) out.push(`  ${line}`);
  }
  if (more > 0) out.push(`[还有 ${more} 条没写进来]`);
  return out;
}

/**
 * What is written into a conversation when a rule of the agent's fires
 * (`rules.ts`), which wakes it: which rule, what it set itself to do then, and
 * what the plugin told of, in its words. The owner reads it there too.
 */
export function ruleText(r: { id: string; title: string; do: string; remind?: true; stopWhen?: string }, from: { plugin: string; text: string; at?: number } | null): string {
  return [
    `规则「${r.title}」（${r.id}）：${r.do}`,
    ...(from ? [`${then(from.plugin, `说${from.at === undefined ? "" : `（${new Date(from.at).toISOString()} 开始）`}`)}：${from.text}`] : []),
    ...(r.remind ? ["这是给我的提醒：告诉我。"] : []),
    ...(r.stopWhen ? [`直到${r.stopWhen}为止；到那时用 rule_update 关掉它。`] : []),
  ].join("\n");
}

/**
 * What a plugin's code told of that no rule took, written into the agent's
 * chat to be judged (`attention.ts`): woken for it, the agent reads this.
 * For the agent alone, the app does not show it.
 */
export function heardText(plugin: string, kind: string, text: string, at?: number): string {
  return `${then(plugin, `说（${kind}${at === undefined ? "" : `，${new Date(at).toISOString()} 开始`}）`)}：${text}`;
}

/**
 * What is written into an agent's chat when the owner calls it in a group
 * (`channels.ts`), which wakes it: the owner's own words, where they said them,
 * and that the answer goes there. For the agent alone, the app and the
 * messengers do not show it. `group`: what the group is called, when known.
 */
export function groupCallText(group: string | undefined, stream: string, said: string): string {
  const where = group ? `群「${group}」` : "一个群";
  return `主人在${where}里叫你：${said}\n要回的话，用 message_post 写到 ${stream}，群里的人都看得到，别说只该主人知道的；前面聊了什么，用 inbox_read 读它。`;
}
