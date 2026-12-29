// What the daemon's numbers mean: whether a limit will last until it starts
// again at the pace it is used, and tokens in short.
import type { QuotaWindow, RuntimeView, Snapshot, TokenCount, UsageView } from "../../protocol/src/index.ts";

export type Pace = { level: "ok" } | { level: "soon"; /** When it runs out, if the pace says. */ at?: number } | { level: "out" };

/** From here a limit is near its end whatever the pace. */
const NEAR = 0.9;
/** Below this, or this early in its time, the pace says little. */
const HALF = 0.5;
const EARLY = 0.1;

export function paceOf(w: QuotaWindow, now: number): Pace {
  // It started again since it was read: what was used is past.
  if (w.resetsAt !== undefined && w.resetsAt <= now) return { level: "ok" };
  if (w.used >= 1) return { level: "out" };
  if (w.resetsAt !== undefined && w.ms) {
    const gone = w.ms - (w.resetsAt - now);
    if (w.used >= HALF && gone >= w.ms * EARLY) {
      const at = now + ((1 - w.used) * gone) / w.used;
      if (at < w.resetsAt) return { level: "soon", at };
    }
  }
  return w.used >= NEAR ? { level: "soon" } : { level: "ok" };
}

export type QuotaWarning = { key: string; runtime: RuntimeView; window: QuotaWindow; pace: Exclude<Pace, { level: "ok" }> };

/** The limits of the runtimes these agents run on that are used up or will not last, the first to end first. */
export function quotaWarnings(s: Snapshot, inScope: (agent: string) => boolean = () => true): QuotaWarning[] {
  const used = new Set(s.agents.filter((a) => a.state !== "paused" && inScope(a.id)).map((a) => a.runtime));
  const end = (w: QuotaWarning) => (w.pace.level === "out" ? 0 : (w.pace.at ?? w.window.resetsAt ?? Number.MAX_SAFE_INTEGER));
  return s.runtimes
    .filter((r) => used.has(r.id))
    .flatMap((r) =>
      (r.quota?.windows ?? []).flatMap((window): QuotaWarning[] => {
        const pace = paceOf(window, s.now);
        // The reset is read again each time and may be told a little apart: by the hour it is one.
        return pace.level === "ok" ? [] : [{ key: `${r.id}/${window.id ?? window.label}/${Math.round((window.resetsAt ?? 0) / 3_600_000)}`, runtime: r, window, pace }];
      }),
    )
    .sort((a, b) => end(a) - end(b));
}

/** Tokens in a few characters: 950, 1.2 万, 340 万, 1.5 亿. */
export function short(n: number): string {
  const cut = (x: number) => (x >= 100 ? String(Math.round(x)) : String(Math.round(x * 10) / 10));
  if (n < 10_000) return String(n);
  // 9999.95 万 would round up to a unit that reads as the next.
  if (n < 99_995_000) return `${cut(n / 10_000)} 万`;
  return `${cut(n / 100_000_000)} 亿`;
}

/** What a day is measured by: read anew and written; what the cache gave is told apart. */
export const fresh = (t: TokenCount) => t.input + t.output;

export type DayUse = { day: string; at: number; own: TokenCount; workers: TokenCount; turns: number; total: number; /** Dollars; 0 when the runtime says none. */ cost: number };

/** The last `n` days up to today, the empty ones too. */
export function lastDays(u: UsageView | undefined, now: number, n = 14): DayUse[] {
  const zero = { input: 0, output: 0, cached: 0 };
  const pad = (x: number) => String(x).padStart(2, "0");
  const d = new Date(now);
  return Array.from({ length: n }, (_, i) => {
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (n - 1 - i), 12);
    const day = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
    const got = u?.days.find((x) => x.day === day);
    const own = got?.own ?? zero;
    const workers = got?.workers ?? zero;
    return { day, at: at.getTime(), own, workers, turns: got?.turns ?? 0, total: fresh(own) + fresh(workers), cost: got?.cost ?? 0 };
  });
}
