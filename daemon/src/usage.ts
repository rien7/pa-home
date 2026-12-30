// The tokens an agent used, by day (this machine's days) and by who: itself
// or its workers, and what they cost where the runtime says it. Kept for a
// season; written a moment after it grew, and when the agent is let go.

import type { AgentEvent, KeyValue } from "@rien7/agent/kit";
import type { TokenCount, UsageDay, UsageView } from "../../protocol/src/index.ts";

/** How many days are kept, and how many go to the app. */
const KEEP = 100;
const SHOW = 14;
const WRITE_MS = 2000;

type Tokens = { input: number; output: number; cacheRead?: number; cost?: number };

const none = (): TokenCount => ({ input: 0, output: 0, cached: 0 });
const pad = (n: number) => String(n).padStart(2, "0");
export const dayOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export interface Usage {
  hear(e: AgentEvent): void;
  view(agent: string): UsageView;
  close(): Promise<void>;
}

export async function countUsage(o: { kv: KeyValue; onChange(): void; now?: () => number }): Promise<Usage> {
  const now = o.now ?? Date.now;
  let days = ((await o.kv.get("days")) as UsageDay[] | undefined) ?? [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const write = async () => {
    if (timer) clearTimeout(timer);
    timer = null;
    await o.kv.put("days", days);
  };
  /** Today, made when it is first used. A changed day is a new object: the app is sent what it was given. */
  const change = (f: (d: UsageDay) => UsageDay) => {
    const day = dayOf(now());
    const at = days.findIndex((d) => d.day === day);
    const next = f(at < 0 ? { day, own: none(), workers: none(), turns: 0 } : days[at]!);
    days = at < 0 ? [...days, next].slice(-KEEP) : days.map((d, i) => (i === at ? next : d));
    timer ??= setTimeout(() => void write().catch(() => undefined), WRITE_MS);
    o.onChange();
  };
  const plus = (a: TokenCount, t: Tokens): TokenCount => ({ input: a.input + Math.max(0, t.input - (t.cacheRead ?? 0)), output: a.output + t.output, cached: a.cached + (t.cacheRead ?? 0) });

  const hear = (e: AgentEvent, who: "own" | "workers") => {
    if (e.kind === "worker") {
      if (e.event.kind !== "opened" && e.event.kind !== "closed") hear(e.event, "workers");
    } else if (e.kind === "run") {
      // One of its other conversations: as much its own.
      if (e.event.kind === "usage" || e.event.kind === "turn_ended") hear(e.event, who);
    } else if (e.kind === "usage") change((d) => ({ ...d, [who]: plus(d[who], e.tokens), ...(e.tokens.cost ? { cost: (d.cost ?? 0) + e.tokens.cost } : {}) }));
    else if (e.kind === "turn_ended" && who === "own") change((d) => ({ ...d, turns: d.turns + 1 }));
  };
  return {
    hear: (e) => hear(e, "own"),
    view: (agent) => ({ agent, days: days.slice(-SHOW) }),
    async close() {
      if (timer) await write();
    },
  };
}
