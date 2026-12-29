// Folds what the kit keeps into the protocol's Snapshot. `collect` reads; the
// `*View` functions only map, so they are tested on plain data.

import { parsePlanCall } from "@rien7/agent/context/core";
import type { AskState } from "@rien7/agent/kit";
import { asksIn, kitDefaults, type LastingGrant } from "@rien7/agent/kit";
import type { TaskActivity } from "@rien7/agent/kit/crew";
import type { Task, TimelineItem } from "@rien7/agent/run/crew";
import type { Activity } from "@rien7/agent/kit";
import type {
  AgentView,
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
  Tone,
  TurnOutcome,
  TurnReason,
  TurnStep,
  TurnView,
} from "../../protocol/src/index.ts";
import { PROTOCOL } from "../../protocol/src/index.ts";
import { CHAT, type HostedAgent } from "./agent.ts";

const ms = (iso: string | undefined) => (iso ? Date.parse(iso) : 0);

export interface AgentCard {
  id: string;
  name: string;
  host: string;
  tone: Tone;
}

export function agentView(card: AgentCard, a: Activity | null, error?: string): AgentView {
  if (!a) return { ...card, online: false, ...(error ? { error } : {}), turn: null, calls: [], next: null, held: [], background: null, workers: 0 };
  return {
    ...card,
    online: true,
    turn: a.turn ? { id: a.turn.id, reason: a.turn.reason as TurnReason, focus: a.turn.focus, startedAt: a.turn.startedAt, ending: a.turn.state === "ending" } : null,
    calls: a.calls.map((c) => ({ id: c.id, tool: c.tool, ...(c.title ? { title: c.title } : {}), startedAt: c.startedAt, ...(c.stream ? { stream: c.stream } : {}), ...(c.askedAt ? { asked: true } : {}) })),
    next: a.next ? { reason: a.next.reason as TurnReason, at: a.next.at } : null,
    held: a.held.map((h) => ({ stream: h.stream, by: h.by as HeldBy, ...(h.until ? { until: h.until } : {}) })),
    background: a.background ? { name: a.background.name, startedAt: a.background.startedAt } : null,
    workers: a.workers.length,
  };
}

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
  const worker = g.principal.startsWith(`${agent}/crew/`) ? g.principal.slice(agent.length + 6) : undefined;
  return {
    agent,
    principal: g.principal,
    what: g.what,
    ...(g.what.startsWith("tool:") ? { tool: g.what.slice(5) } : {}),
    ...(g.what.startsWith("runtime:") ? { runtime: g.what.slice(8) } : {}),
    ...(worker ? { worker } : {}),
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
    plan: act?.plan ? act.plan.steps.map((s) => ({ text: s.text, state: s.state })) : null,
    actions: [...running, ...done].slice(0, 40),
    lines: lines.map((l): TaskLine => ({ seq: l.seq, at: ms(l.at), kind: l.kind, text: l.text, by: l.by })),
  };
}

type Journaled = Awaited<ReturnType<HostedAgent["journal"]["list"]>>[number];

export function turnView(agent: string, j: Journaled, said?: string): TurnView {
  const tokens = j.usage ? j.usage.input + j.usage.output : undefined;
  return {
    agent,
    id: j.turn,
    reason: j.reason as TurnReason,
    focus: j.focus,
    startedAt: ms(j.startedAt),
    ...(j.endedAt ? { endedAt: ms(j.endedAt) } : {}),
    ...(j.outcome ? { outcome: j.outcome as TurnOutcome } : {}),
    ...(j.failure ? { failure: j.failure } : {}),
    ...(j.ms !== undefined ? { ms: j.ms } : {}),
    ...(tokens !== undefined ? { tokens } : {}),
    ...(said ? { said } : {}),
    steps: j.steps.map(
      (s): TurnStep =>
        s.kind === "tool"
          ? { kind: "tool", tool: s.tool, outcome: s.outcome, summary: s.summary, ms: s.ms }
          : s.kind === "task"
            ? { kind: "task", text: `${s.state} ${s.taskId}` }
            : { kind: s.kind },
    ),
  };
}

/** Everything one agent shows, read now. A failing part leaves itself empty, not the whole. */
export async function collectAgent(h: HostedAgent, card: AgentCard, notes?: () => Promise<MemorySummary>): Promise<Omit<Snapshot, "protocol" | "now" | "owner">> {
  const id = h.id;
  const crew = h.crew.crew();
  const streams = await h.inbox.streams(id).catch(() => []);
  const items = await h.inbox.list(id).catch(() => []);
  const asks: AskView[] = [];
  for (const s of streams) {
    const states = await asksIn(h.inbox, s.id, 50).catch(() => [] as AskState[]);
    if (!states.length) continue;
    const entries = await h.inbox.history(s.id, { limit: 200 }).catch(() => []);
    const atOf = new Map(entries.map((e) => [e.seq, ms(e.at)]));
    for (const st of states) asks.push(askView(id, s.id, st, atOf.get(st.seq) ?? 0));
  }
  const tasks: TaskView[] = [];
  for (const t of await crew.list({ all: true }).catch(() => [] as Task[])) {
    const [act, lines] = await Promise.all([h.crew.activity(t.id, { actions: 30 }).catch(() => null), crew.timeline(t.id, { limit: 50 }).catch(() => [])]);
    tasks.push(taskView(id, t, act, lines));
  }
  const journaled = await h.journal.list({ limit: 50 }).catch(() => []);
  const askSeqs = new Set(asks.map((a) => `${a.stream}#${a.seq}`));
  // What each turn said: the agent's own last message while it ran, in a stream it was about or its chat.
  const ownIn = new Map<string, { at: number; text: string }[]>();
  const where = (j: Journaled) => [...new Set([...j.focus, CHAT])];
  for (const sid of new Set(journaled.flatMap(where))) {
    const entries = await h.inbox.history(sid, { limit: 200 }).catch(() => []);
    ownIn.set(
      sid,
      // Its asks are asks, not what it said.
      entries.filter((e) => e.kind === "message" && e.author.id === id && !askSeqs.has(`${sid}#${e.seq}`)).map((e) => ({ at: ms(e.at), text: e.text })),
    );
  }
  const saidIn = (j: Journaled) => {
    const from = ms(j.startedAt);
    // The record of a post can land a moment after the turn's end is noted.
    const to = j.endedAt ? ms(j.endedAt) + 250 : Number.POSITIVE_INFINITY;
    const own = where(j).flatMap((f) => ownIn.get(f) ?? []).filter((m) => m.at >= from && m.at <= to);
    return own.sort((a, b) => a.at - b.at).at(-1)?.text;
  };
  const turns = journaled.map((j) => turnView(id, j, saidIn(j)));
  const reminders: ReminderView[] = (await h.reminders.all().catch(() => [])).map((r) => ({ agent: id, id: r.id, at: ms(r.at), text: r.text, stream: r.stream }));
  // Every conversation it is in (its chat even before anyone wrote), with what the inbox says is unread.
  const taskStreams = new Set(tasks.map((t) => t.id));
  const itemOf = new Map(items.map((i) => [i.stream, i]));
  const streamViews: StreamView[] = streams
    .filter((st) => !taskStreams.has(st.id) && !st.parent)
    .map((st) => {
      const i = itemOf.get(st.id);
      return {
        agent: id,
        id: st.id,
        kind: st.kind,
        ...(st.title ? { title: st.title } : {}),
        unread: i?.unread ?? 0,
        waiting: (i?.waiting ?? 0) > 0,
        ...(i?.latest ? { latest: { text: i.latest.text, at: ms(i.latest.at), author: i.latest.author.id } } : {}),
      };
    });
  const grants: GrantView[] = [];
  for (const g of await h.approvals.grants().catch(() => [] as LastingGrant[])) {
    const title = g.ask ? asks.find((a) => a.stream === g.ask!.stream && a.seq === g.ask!.seq)?.title : undefined;
    grants.push(grantView(id, g, title));
  }
  const memory = notes ? [await notes().catch(() => ({ agent: id, notes: 0, lines: 0, updatedAt: null, findings: 0 }))] : [];
  return { agents: [agentView(card, h.kit.activity())], asks, tasks, turns, reminders, streams: streamViews, memory, grants };
}

export function merge(owner: Snapshot["owner"], now: number, parts: Omit<Snapshot, "protocol" | "now" | "owner">[]): Snapshot {
  return {
    protocol: PROTOCOL,
    now,
    owner,
    agents: parts.flatMap((p) => p.agents),
    asks: parts.flatMap((p) => p.asks),
    tasks: parts.flatMap((p) => p.tasks),
    turns: parts.flatMap((p) => p.turns).sort((a, b) => b.startedAt - a.startedAt),
    reminders: parts.flatMap((p) => p.reminders).sort((a, b) => a.at - b.at),
    streams: parts.flatMap((p) => p.streams),
    memory: parts.flatMap((p) => p.memory),
    grants: parts.flatMap((p) => p.grants).sort((a, b) => (b.at ?? 0) - (a.at ?? 0)),
  };
}

export async function history(h: HostedAgent, stream: string, limit = 50): Promise<Message[]> {
  const st = await h.inbox.stream(stream);
  const people = new Set((st?.members ?? []).filter((m) => m.kind === "person").map((m) => m.id));
  const entries = await h.inbox.history(stream, { limit });
  return entries
    .filter((e) => e.kind === "message")
    .map((e) => ({ seq: e.seq, at: ms(e.at), author: e.author.id, person: people.has(e.author.id) || e.author.kind === "person", text: e.text }));
}
