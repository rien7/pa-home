// Folds what the kit keeps into the protocol's Snapshot. `collect` reads; the
// `*View` functions only map, so they are tested on plain data.

import { parsePlanCall } from "@rien7/agent/context/core";
import type { Inbox, Member, ViewEntry } from "@rien7/agent/inbox";
import type { AskState } from "@rien7/agent/kit";
import { askAt, askOf, kitDefaults, openAsks, type LastingGrant } from "@rien7/agent/kit";
import type { TaskActivity } from "@rien7/agent/kit/crew";
import type { Task, TimelineItem } from "@rien7/agent/run/crew";
import type { Activity, RunState } from "@rien7/agent/kit";
import type {
  AgentProblem,
  AgentView,
  ApartView,
  AskView,
  GrantView,
  HeldBy,
  MemorySummary,
  Message,
  ReminderView,
  Snapshot,
  StreamView,
  TaskLine,
  TaskView,
  TurnOutcome,
  TurnReason,
  TurnStep,
  TurnView,
} from "../../protocol/src/index.ts";
import { ATTACHMENT_PIECE, PROTOCOL } from "../../protocol/src/index.ts";
import { fileURLToPath } from "node:url";
import { Refused } from "./refused.ts";
import { APP, type HostedAgent } from "./agent.ts";
import { appliedParts } from "./approval-text.ts";
import { pluginOfMember } from "./plugin-code.ts";
import { RULE_MEMBER } from "./rules.ts";
import { isKind } from "./channels.ts";
import type { DeskAgent } from "./host.ts";
import { turnProblem } from "./runtimes.ts";
import { scrub } from "./scrub.ts";
import { type Audience, audienceIn } from "./sessions.ts";

const ms = (iso: string | undefined) => (iso ? Date.parse(iso) : 0);

/** An agent's settings and state, without its activity. */
function cardOf(a: DeskAgent): Omit<AgentView, "turn" | "calls" | "next" | "held" | "background" | "workers" | "apart" | "projects"> {
  const { row } = a;
  return {
    id: row.id,
    name: row.name,
    tone: row.tone,
    ...(row.look ? { look: row.look } : {}),
    runtime: row.runtime,
    ...(row.model ? { model: row.model } : {}),
    ...(row.effort ? { effort: row.effort } : {}),
    ...(row.serviceTier ? { serviceTier: row.serviceTier } : {}),
    ...(row.cwd ? { cwd: row.cwd } : {}),
    ...(row.maxWorkers ? { maxWorkers: row.maxWorkers } : {}),
    ...(row.approvals ? { approvals: row.approvals } : {}),
    version: row.version,
    state: a.state,
    ...(a.problem ? { problem: a.problem } : {}),
    up: a.live,
  };
}

/** An agent without what it has open: that is not kept with it. */
type Shown = Omit<AgentView, "projects">;

/** One of its conversations held apart, with whom it is with. */
export function apartView(r: RunState, a: Audience): ApartView {
  return {
    ...(a.kind === "contact" ? { contact: a.name } : { group: a.stream, name: a.name }),
    state: r.state,
    since: r.since,
    ...(r.activity?.turn ? { busy: true } : {}),
    ...(r.error ? { error: r.error } : {}),
    ...(r.retryAt ? { retryAt: r.retryAt } : {}),
    ...(r.runtimeTools === "unlimited" ? { unlimited: true } : {}),
  };
}

/** `lately`: what the last turn of this run says is wrong with its runtime. */
export function agentView(a: DeskAgent, now: Activity | null, lately?: AgentProblem | null, resting = false, apart: ApartView[] = []): Shown {
  const card = cardOf(a);
  if (!now) return { ...card, turn: null, calls: [], next: null, held: [], background: null, workers: 0, apart: [] };
  return {
    ...card,
    // While it tries again, it runs.
    ...(lately && card.state === "running" && !now.turn ? { state: "error" as const, problem: lately } : {}),
    turn: now.turn ? { id: now.turn.id, reason: now.turn.reason as TurnReason, focus: now.turn.focus, startedAt: now.turn.startedAt, ending: now.turn.state === "ending" } : null,
    calls: now.calls.map((c) => ({ id: c.id, tool: c.tool, ...(c.title ? { title: c.title } : {}), startedAt: c.startedAt, ...(c.stream ? { stream: c.stream } : {}), ...(c.askedAt ? { asked: true } : {}) })),
    next: now.next ? { reason: now.next.reason as TurnReason, at: now.next.at } : null,
    held: now.held.map((h) => ({ stream: h.stream, by: resting && h.by === "parked" ? "restart" : (h.by as HeldBy), ...(h.until ? { until: h.until } : {}), ...(h.why ? { why: h.why } : {}) })),
    background: now.background ? { name: now.background.name, startedAt: now.background.startedAt } : null,
    workers: now.workers.length,
    apart,
  };
}

/** One agent's share of the snapshot. */
export type Part = Omit<Snapshot, "protocol" | "agents" | keyof Whole> & { agents: Shown[] };

/** What is not any agent's. */
export type Whole = Pick<Snapshot, "now" | "owner" | "settings" | "setAt" | "quietUntil" | "host" | "removed" | "runtimes" | "templates" | "packages" | "devices" | "pairing" | "relay" | "pushTargets" | "pushRefused" | "backup" | "actions" | "projects" | "judge">;

/** An agent whose data is not open now: what it is and its state, beside what it last showed. */
export const stillAgent = (a: DeskAgent, last?: Part): Part => ({
  ...(last ?? { asks: [], tasks: [], turns: [], reminders: [], rules: [], attention: [], streams: [], memory: [], grants: [], bridges: [], contacts: [], strangers: [], groups: [], plugins: [], uses: [], parts: [], usage: [] }),
  agents: [agentView(a, null)],
});

export function askView(agent: string, stream: string, s: AskState, at: number): AskView {
  const d = s.decision;
  return {
    agent,
    stream,
    seq: s.seq,
    id: s.ask.id,
    kind: s.ask.kind,
    title: s.ask.title,
    options: s.ask.options.map((o) => ({ id: o.id, label: o.label, ...(o.lasting ? { lasting: true } : {}) })),
    ...(s.ask.recommended ? { recommended: s.ask.recommended } : {}),
    ...(s.ask.task ? { task: s.ask.task } : {}),
    ...(s.ask.text ? { text: true } : {}),
    ...(s.ask.tool ? { tool: s.ask.tool } : {}),
    ...(s.ask.apply ? { apply: true, expiresAt: at + kitDefaults.approvals.applyMs } : {}),
    at,
    decision:
      d.state === "answered"
        ? { state: "answered", ...(d.choice ? { choice: d.choice } : {}), ...(d.text ? { text: d.text } : {}), by: d.by, at: ms(d.at) }
        : d.state === "closed" || s.ask.done === "closed"
          ? { state: "closed" }
          : { state: "open" },
  };
}

/** A lasting grant as the desk shows it; `title` is the ask's, when it is still read. */
export function grantView(agent: string, g: LastingGrant, title?: string): GrantView {
  const of = (what: string) => (g.principal.startsWith(`${agent}/${what}/`) ? g.principal.slice(agent.length + what.length + 2) : undefined);
  const [worker, run] = [of("crew"), of("run")];
  return {
    agent,
    principal: g.principal,
    what: g.what,
    // What it is limited to stands after the tool's name.
    ...(g.what.startsWith("tool:") ? { tool: g.what.slice(5, g.onlyFor === undefined ? undefined : -(g.onlyFor.length + 1)) } : {}),
    ...(g.onlyFor === undefined ? {} : { project: g.onlyFor }),
    ...(g.what.startsWith("runtime:") ? { runtime: g.what.slice(8) } : {}),
    ...(worker ? { worker } : {}),
    ...(run ? { apart: audienceIn(run) } : {}),
    ...(g.by ? { by: g.by } : {}),
    ...(g.at ? { at: g.at } : {}),
    ...(g.ask ? { ask: { stream: g.ask.stream, seq: g.ask.seq, ...(title ? { title } : {}) } } : {}),
  };
}

/** Plan writes are the plan, not work: they leave the action list. */
const PLAN_TOOLS = new Set(["update_plan", "TodoWrite", "todo_write", "todowrite"]);
const isPlan = (tool: string, input?: string) => PLAN_TOOLS.has(tool) || !!parsePlanCall(tool, input);

export function taskView(agent: string, t: Task, act: TaskActivity | null, lines: TimelineItem[]): TaskView {
  const running = (act?.running ?? []).filter((r) => !isPlan(r.tool, r.input)).map((r) => ({ at: ms(r.at), tool: r.tool, ...(r.input ? { detail: r.input } : {}), running: true }));
  const done = (act?.actions ?? []).filter((x) => !isPlan(x.tool, x.detail)).map((x) => ({ at: ms(x.at), tool: x.tool, ...(x.detail ? { detail: x.detail } : {}), ...(x.failed ? { failed: true } : {}) })).reverse();
  return {
    agent,
    id: t.id,
    ref: t.ref,
    title: t.title,
    status: t.status,
    worker: t.worker,
    startedAt: ms(t.startedAt),
    lastAt: ms(t.lastAt),
    ...(t.last ? { last: t.last } : {}),
    ...(t.profile ? { profile: t.profile } : {}),
    ...(t.origin ? { origin: t.origin } : {}),
    ...(t.mount ? { project: t.mount } : {}),
    plan: act?.plan ? act.plan.steps.map((s) => ({ text: s.text, state: s.state })) : null,
    actions: [...running, ...done].slice(0, 40),
    lines: lines.map((l): TaskLine => ({ seq: l.seq, at: ms(l.at), kind: l.kind, text: l.text, by: l.by })),
  };
}

type Journaled = Awaited<ReturnType<HostedAgent["journal"]["list"]>>[number];

/** What an entry reads, for a turn that posted it. Null: it is not among those read back. */
type EntryAt = (stream: string, seq: number) => { text: string; ask: boolean } | null;

/**
 * A server's tool is called through `tool_call`, which is told right after it
 * with the same outcome: one step, the tool's own. Only a server's tool has a
 * `-` in its name (the kit gives it the server's before it); after one of the
 * kit's own, a `tool_call` did something else, or failed by itself.
 */
const again = (s: Journaled["steps"][number], before: Journaled["steps"][number] | undefined) => s.kind === "tool" && s.tool === "tool_call" && before?.kind === "tool" && before.tool.includes("-") && before.outcome === s.outcome && before.summary === s.summary;

export function turnView(agent: string, j: Journaled, entryAt: EntryAt = () => null, passed?: ReadonlySet<string>): TurnView {
  const tokens = j.usage ? j.usage.input + j.usage.output : undefined;
  return {
    agent,
    id: j.turn,
    reason: j.reason as TurnReason,
    focus: j.focus,
    startedAt: ms(j.startedAt),
    ...(j.endedAt ? { endedAt: ms(j.endedAt) } : {}),
    ...(j.outcome ? { outcome: j.outcome as TurnOutcome } : {}),
    ...(j.abandoned ? { abandoned: true } : {}),
    ...(j.failure ? { failure: j.failure } : {}),
    ...(j.errorShape ? { errorShape: j.errorShape } : {}),
    ...(j.ms !== undefined ? { ms: j.ms } : {}),
    ...(j.firstOutputMs !== undefined ? { firstOutputMs: j.firstOutputMs } : {}),
    ...(tokens !== undefined ? { tokens } : {}),
    ...(j.usage?.cost ? { cost: j.usage.cost } : {}),
    read: (j.read ?? []).map(({ stream, from, to }) => ({ stream, from, to })),
    posted: (j.posted ?? []).map(({ stream, seq }) => {
      const e = entryAt(stream, seq);
      return { stream, seq, ...(e ? { text: e.text } : {}), ...(e?.ask ? { ask: true } : {}) };
    }),
    // What was never asked of anyone is no step to tell.
    steps: j.steps.filter((s, i) => (s.kind !== "approval" || !passed?.has(s.requestId)) && !again(s, j.steps[i - 1])).map(
      (s): TurnStep =>
        s.kind === "tool"
          ? { kind: "tool", tool: s.tool, outcome: s.outcome, summary: s.summary, ms: s.ms }
          : s.kind === "task"
            ? { kind: "task", text: `${s.state} ${s.taskId}` }
            : { kind: s.kind },
    ),
  };
}

/** The last `limit` entries of a conversation, oldest first: without `before` the kit gives the first ones. */
export async function newest(inbox: Inbox, stream: string, limit: number, before?: number): Promise<ViewEntry[]> {
  const end = before ?? ((await inbox.stream(stream))?.seq ?? 0) + 1;
  return inbox.history(stream, { before: end, limit });
}

/** How many entries back a search of one conversation looks. */
const SEARCHED = 5000;

/** A conversation's messages with all of these words (any case), newest first, at most `limit`. */
export async function search(h: HostedAgent, stream: string, q: string, limit = 30): Promise<Message[]> {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const st = await h.inbox.stream(stream);
  if (!st) return [];
  const people = new Set(st.members.filter((m) => m.kind === "person").map((m) => m.id));
  const out: Message[] = [];
  let end = st.seq + 1;
  for (let read = 0; read < SEARCHED && end > 1 && out.length < limit; read += SPAN) {
    const page = await h.inbox.history(stream, { before: end, limit: SPAN });
    if (!page.length) break;
    end = page[0]!.seq;
    for (const e of [...page].reverse()) {
      if (e.kind !== "message" || e.wiped || out.length >= limit) continue;
      const m = messageOf(e, people);
      const hay = `${m.text}\n${(m.files ?? []).join("\n")}`.toLowerCase();
      if (words.every((w) => hay.includes(w))) out.push(m);
    }
  }
  return out;
}

/** A piece of the `index`th file a message came with, and how long all of it is. Only a file on this machine; `not_found` else. */
export async function attachment(h: HostedAgent, stream: string, seq: number, index: number, from: number): Promise<{ bytes: Uint8Array<ArrayBuffer>; size: number; name: string }> {
  const e = (await entriesAt(h.inbox, stream, [seq])).get(seq);
  const f = e && e.kind === "message" && !e.wiped ? e.attachments?.[index] : undefined;
  let path: string | null = null;
  try {
    path = f?.uri.startsWith("file:") ? fileURLToPath(f.uri) : null;
  } catch {}
  const file = path ? Bun.file(path) : null;
  if (!f || !file || !(await file.exists())) throw new Refused("not_found", "no such file");
  return { bytes: new Uint8Array(await file.slice(from, from + ATTACHMENT_PIECE).arrayBuffer()), size: file.size, name: f.name };
}

/** How far one read goes. */
const SPAN = 200;
/** Those entries of a conversation, by seq, however long ago they are: near ones are read together. One that cannot be read is not there. */
export async function entriesAt(inbox: Pick<Inbox, "history">, stream: string, seqs: Iterable<number>): Promise<Map<number, ViewEntry>> {
  const wanted = new Set(seqs);
  const out = new Map<number, ViewEntry>();
  let end = 0;
  for (const seq of [...wanted].sort((a, b) => a - b)) {
    if (seq < end) continue;
    end = seq + SPAN;
    for (const e of await inbox.history(stream, { after: seq - 1, before: end, limit: SPAN }).catch(() => [])) if (wanted.has(e.seq)) out.set(e.seq, e);
  }
  return out;
}

/** The asks among the last entries of a conversation, and those an answer among them is to, which may be from long before. */
async function lately(inbox: Inbox, stream: string): Promise<AskState[]> {
  const last = await newest(inbox, stream, 50);
  const seqs = new Set(last.flatMap((e) => (askOf(e) ? [e.seq] : e.replyTo !== undefined && e.replyTo < last[0]!.seq ? [e.replyTo] : [])));
  return (await Promise.all([...seqs].map((seq) => askAt(inbox, stream, seq)))).filter((a) => a !== null);
}

/** Pages of 50 that are looked through for the last words in a conversation. */
const PAGES = 4;

/** Everything one agent shows, read now. A failing part leaves itself empty, not the whole. */
export async function collectAgent(a: DeskAgent, h: HostedAgent, notes?: () => Promise<MemorySummary>, resting = false): Promise<Part> {
  const id = h.id;
  const crew = h.crew.crew();
  const all = await h.inbox.streams(id).catch(() => []);
  // Where a conversation held apart is told what became of what it asked: nobody writes there, and it is of that conversation.
  const [streams, own] = [all.filter((s) => s.kind !== "run"), new Set(all.flatMap((s) => (s.kind === "run" ? [s.id] : [])))];
  const instead = (run: string | undefined) => streams.find((s) => run !== undefined && h.channels.runOf(s) === run)?.id;
  const items = await h.inbox.list(id).catch(() => []);
  const asks: AskView[] = [];
  // What waits for an answer is all of it here, however long ago it was asked; of what was settled, the last.
  const open = await openAsks(h.inbox, { member: id }).catch(() => []);
  for (const s of streams) {
    const settled = await lately(h.inbox, s.id).catch(() => [] as AskState[]);
    const states = [...new Map([...open.filter((o) => o.stream === s.id), ...settled].map((st) => [st.seq, st])).values()].sort((x, y) => x.seq - y.seq);
    if (!states.length) continue;
    const entries = await entriesAt(h.inbox, s.id, states.map((st) => st.seq));
    for (const st of states) asks.push(askView(id, s.id, st, ms(entries.get(st.seq)?.at ?? "") || 0));
  }
  const tasks: TaskView[] = [];
  for (const t of await crew.list({ all: true }).catch(() => [] as Task[])) {
    const [act, lines] = await Promise.all([h.crew.activity(t.id, { actions: 30 }).catch(() => null), crew.timeline(t.id, { limit: 50 }).catch(() => [])]);
    tasks.push(taskView(id, t, act, lines));
  }
  const journaled = await h.journal.list({ limit: 50 }).catch(() => []);
  // What the turns posted, read back; what they gave their workers is on the tasks.
  const taskIds = new Set(tasks.map((t) => t.id));
  const told = journaled.map((j) => ({
    ...j,
    ...(j.posted ? { posted: j.posted.filter((p) => !taskIds.has(p.stream)) } : {}),
    ...(j.read ? { read: j.read.filter((r) => !own.has(r.stream)) } : {}),
    focus: [...new Set(j.focus.flatMap((f) => (own.has(f) ? (instead(j.run) ?? []) : [f])))],
  }));
  const texts = new Map<string, { text: string; ask: boolean }>();
  const posts = told.flatMap((j) => j.posted ?? []);
  for (const sid of new Set(posts.map((p) => p.stream))) {
    const entries = await entriesAt(h.inbox, sid, posts.filter((p) => p.stream === sid).map((p) => p.seq));
    // Without its words when it was forgotten.
    for (const e of entries.values()) if (!e.wiped) texts.set(`${sid}#${e.seq}`, { text: e.text, ask: askOf(e) !== undefined });
  }
  const passed = await h.passed();
  const turns = told.map((j) => turnView(id, j, (stream, seq) => texts.get(`${stream}#${seq}`) ?? null, passed));
  const reminders: ReminderView[] = (await h.reminders.all().catch(() => [])).map((r) => ({ agent: id, id: r.id, at: ms(r.at), text: r.text, stream: r.stream, ...(r.mount ? { project: r.mount } : {}) }));
  const rules = await h.rules.view(id).catch(() => []);
  const attention = await h.attention.view(id).then((v) => [v]).catch(() => []);
  // Every conversation it is in (its chat even before anyone wrote), with what the inbox says is unread.
  const itemOf = new Map(items.map((i) => [i.stream, i]));
  /** Only the agent is told it: what the owner did (`HostedAgent.happened`), what a rule says, what a plugin's code tells. */
  const agentOnly = (m: Member) => m.kind === "system" && (m.id === APP.id || m.id === RULE_MEMBER.id || pluginOfMember(m) !== null);
  /** The last one there, but for what only the agent is told. */
  const latestOf = async (st: { id: string; seq: number }) => {
    const l = itemOf.get(st.id)?.latest;
    if (!l || !agentOnly(l.author)) return l && { ...l, text: appliedParts(l.text, l.data).text };
    let e: ViewEntry | undefined;
    // Further back while there is only the agent's own, and what it was told; not through all there is, for one line.
    for (let page = 0, end = st.seq + 1; !e && page < PAGES && end > 1; page++, end -= 50) {
      const entries = await newest(h.inbox, st.id, 50, end).catch(() => null);
      if (!entries) return;
      e = entries.findLast((x) => !agentOnly(x.author) && x.author.id !== id);
    }
    return e && { text: e.wiped ? "" : appliedParts(e.text, e.data).text.replace(/\s+/g, " ").trim().slice(0, 80), at: e.at, author: e.author };
  };
  const streamViews: StreamView[] = await Promise.all(streams
    .filter((st) => !taskIds.has(st.id) && !st.parent)
    .map(async (st) => {
      const i = itemOf.get(st.id);
      const latest = await latestOf(st);
      return {
        agent: id,
        id: st.id,
        kind: st.kind,
        ...(st.title ? { title: st.title } : {}),
        ...(h.channels.contactOf(st.id) ? { contact: h.channels.contactOf(st.id)! } : {}),
        ...(st.bindings.length ? { bridges: [...new Set(st.bindings.map((b) => b.bridge))].filter(isKind) } : {}),
        unread: i?.unread ?? 0,
        waiting: (i?.waiting ?? 0) > 0,
        // Without words: it was forgotten.
        ...(latest?.text ? { latest: { text: latest.text, at: ms(latest.at), author: latest.author.id } } : {}),
      };
    }));
  const grants: GrantView[] = [];
  for (const g of await h.approvals.grants().catch(() => [] as LastingGrant[])) {
    const title = g.ask ? asks.find((a) => a.stream === g.ask!.stream && a.seq === g.ask!.seq)?.title : undefined;
    grants.push(grantView(id, g, title));
  }
  const memory = notes ? [await notes().catch(() => ({ agent: id, notes: 0, lines: 0, updatedAt: null, findings: 0 }))] : [];
  const lastEnd = turns.filter((t) => t.outcome && (t.endedAt ?? 0) >= a.startedAt).sort((x, y) => (y.endedAt ?? 0) - (x.endedAt ?? 0))[0];
  const kind = lastEnd?.outcome === "failed" ? turnProblem(lastEnd.failure) : null;
  const recent: AgentProblem | null = kind ? { kind, ...(kind === "runtime_refused" && lastEnd?.errorShape ? { detail: lastEnd.errorShape } : {}) } : null;
  const now = a.live ? h.kit.activity() : null;
  const apart: ApartView[] = [];
  for (const r of now?.runs ?? []) {
    const whom = await h.channels.audience(r.run);
    // One with nobody to be with any more is not one that failed.
    if (whom) apart.push(apartView(r, whom));
  }
  return { agents: [agentView(a, now, recent, resting, apart)], asks, tasks, turns, reminders, rules, attention, streams: streamViews, memory, grants, ...h.channels.view(a.live), plugins: h.servers.view(id, a.live), uses: h.packages.uses(id), parts: [...h.servers.parts(id, a.live), ...h.packages.parts(id, a.live)], usage: [h.usage.view(id)] };
}

/** `opened`: the projects an agent has open. */
export function merge(whole: Whole, parts: Part[], opened: (agent: string) => string[]): Snapshot {
  return scrub({
    protocol: PROTOCOL,
    ...whole,
    agents: parts.flatMap((p) => p.agents.map((a) => ({ ...a, projects: opened(a.id) }))),
    asks: parts.flatMap((p) => p.asks),
    tasks: parts.flatMap((p) => p.tasks),
    turns: parts.flatMap((p) => p.turns).sort((a, b) => b.startedAt - a.startedAt),
    reminders: parts.flatMap((p) => p.reminders).sort((a, b) => a.at - b.at),
    rules: parts.flatMap((p) => p.rules),
    attention: parts.flatMap((p) => p.attention),
    streams: parts.flatMap((p) => p.streams),
    memory: parts.flatMap((p) => p.memory),
    bridges: parts.flatMap((p) => p.bridges),
    contacts: parts.flatMap((p) => p.contacts),
    usage: parts.flatMap((p) => p.usage),
    plugins: parts.flatMap((p) => p.plugins),
    uses: parts.flatMap((p) => p.uses),
    parts: parts.flatMap((p) => p.parts),
    strangers: parts.flatMap((p) => p.strangers).sort((a, b) => b.at - a.at),
    groups: parts.flatMap((p) => p.groups).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)),
    grants: parts.flatMap((p) => p.grants).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)),
  });
}

/** How many pages back a read for older messages goes while it finds none. */
const BACK = 20;

/**
 * The messages of the newest `limit` entries, or of those before seq
 * `before`; then, while those hold none, of the ones further back, so none
 * means there is nothing before.
 */
export async function history(h: HostedAgent, stream: string, limit = 50, before?: number): Promise<Message[]> {
  const st = await h.inbox.stream(stream);
  const people = new Set((st?.members ?? []).filter((m) => m.kind === "person").map((m) => m.id));
  const said = (e: ViewEntry) => e.kind === "message" && !e.wiped;
  let entries = await newest(h.inbox, stream, limit, before);
  for (let page = 1; before !== undefined && page < BACK && entries.length && !entries.some(said); page++) entries = await newest(h.inbox, stream, limit, entries[0]!.seq);
  return entries
    .filter(said)
    .map((e) => messageOf(e, people));
}

/** An entry as a message the app shows; `people`: the conversation's members who are persons. */
const messageOf = (e: ViewEntry, people: Set<string>): Message => ({ seq: e.seq, at: ms(e.at), author: e.author.id, person: people.has(e.author.id) || e.author.kind === "person", ...(e.author.kind === "system" ? { system: true as const } : {}), ...appliedParts(e.text, e.data), ...(e.via ? { via: e.via } : {}), ...(e.attachments?.length ? { files: e.attachments.map((f) => f.name) } : {}) });
