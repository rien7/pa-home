// The agents this desktop runs, and the one Snapshot of all of them. Any
// change an agent tells of (activity, a task, an inbox entry) takes a new
// snapshot soon after; what has no events (the journal, reminders) is read
// again on a slow tick. Listeners hear only snapshots that differ.

import type { Command, CommandResult, MemoryView, Message, Snapshot } from "../../protocol/src/index.ts";
import { answerAsk, asksIn } from "@rien7/agent/kit";
import type { HostedAgent } from "./agent.ts";
import { editMemory, memorySummary, memoryView } from "./memory.ts";
import { type AgentCard, agentView, collectAgent, history, merge } from "./snapshot.ts";

export interface DeskAgent {
  card: AgentCard;
  /** Null: it could not start (`error` says why). */
  hosted: HostedAgent | null;
  error?: string;
}

export interface DeskOptions {
  owner: { id: string; name?: string };
  agents: DeskAgent[];
  now?: () => number;
  /** How soon after a change a snapshot is taken. Default 120 ms. */
  settleMs?: number;
  /** How often everything is read again. Default 2 s. */
  tickMs?: number;
}

export interface Desk {
  snapshot(): Promise<Snapshot>;
  /** Hears every new snapshot that differs from the last. */
  on(listener: (s: Snapshot) => void): () => void;
  command(c: Command): Promise<CommandResult>;
  history(agent: string, stream: string, limit?: number): Promise<Message[]>;
  /** One agent's notes in full. */
  memory(agent: string): Promise<MemoryView>;
  close(): Promise<void>;
}

export function createDesk(o: DeskOptions): Desk {
  const now = o.now ?? Date.now;
  const listeners = new Set<(s: Snapshot) => void>();
  let last = "";
  let current: Snapshot | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let taking: Promise<Snapshot> | null = null;
  let closed = false;

  const summaries = new Map(o.agents.flatMap((a) => (a.hosted ? [[a.card.id, memorySummary(a.card.id, (a.hosted as HostedAgent).memory.space, now)] as const] : [])));

  const take = async (): Promise<Snapshot> => {
    const parts = await Promise.all(
      o.agents.map((a) =>
        a.hosted
          ? collectAgent(a.hosted, a.card, summaries.get(a.card.id))
          : Promise.resolve({ agents: [agentView(a.card, null, a.error)], asks: [], tasks: [], turns: [], reminders: [], streams: [], memory: [], grants: [] }),
      ),
    );
    return merge(o.owner, now(), parts);
  };

  const refresh = async () => {
    if (closed) return;
    taking ??= take().finally(() => {
      taking = null;
    });
    const s = await taking;
    current = s;
    // `now` changes every time: compare without it.
    const key = JSON.stringify({ ...s, now: 0 });
    if (key === last) return;
    last = key;
    for (const l of listeners) l(s);
  };

  const soon = () => {
    if (timer || closed) return;
    timer = setTimeout(() => {
      timer = null;
      void refresh();
    }, o.settleMs ?? 120);
  };

  const offs: (() => void)[] = [];
  for (const a of o.agents) {
    if (!a.hosted) continue;
    offs.push(a.hosted.kit.on(soon), a.hosted.crew.crew().on(soon), a.hosted.inbox.on(soon));
  }
  const tick = setInterval(() => void refresh(), o.tickMs ?? 2000);

  const hostedOf = (id: string) => {
    const a = o.agents.find((x) => x.card.id === id);
    if (!a) throw new Error(`no agent ${id}`);
    if (!a.hosted) throw new Error(`agent ${id} is not running`);
    return a.hosted;
  };

  const run = async (c: Command): Promise<void> => {
    const h = hostedOf(c.agent);
    switch (c.kind) {
      case "answer": {
        const state = (await asksIn(h.inbox, c.stream, 200)).find((s) => s.seq === c.seq);
        if (!state) throw new Error("no such ask");
        if (state.decision.state !== "open") throw new Error("already settled");
        await answerAsk(h.inbox, c.stream, { ask: state.ask, seq: c.seq, by: o.owner.id, choice: c.choice });
        return;
      }
      case "text":
        if (!c.text.trim()) throw new Error("empty");
        await h.text(c.text, c.stream);
        return;
      case "stop_task":
        if (!(await h.crew.crew().stop(c.task, undefined, { by: o.owner.id }))) throw new Error("not running");
        return;
      case "note_task":
        if (!c.text.trim()) throw new Error("empty");
        await h.crew.crew().send(c.task, c.text, { by: o.owner.id });
        return;
      case "revoke_grant":
        if (!(await h.approvals.revoke(c.principal, c.what, { by: o.owner.id }))) throw new Error("no such grant");
        return;
      case "memory_edit":
        await editMemory(h.memory.space(), c.edits, now());
        return;
    }
  };

  return {
    async snapshot() {
      if (!current) await refresh();
      return current as Snapshot;
    },
    on(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    async command(c) {
      try {
        await run(c);
        soon();
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },
    history: (agent, stream, limit) => history(hostedOf(agent), stream, limit),
    memory: (agent) => memoryView(agent, hostedOf(agent).memory.space()),
    async close() {
      closed = true;
      clearInterval(tick);
      if (timer) clearTimeout(timer);
      for (const off of offs) off();
      await Promise.all(o.agents.map((a) => a.hosted?.close()));
    },
  };
}
