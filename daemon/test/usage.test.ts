import { afterEach, beforeEach, expect, test } from "bun:test";
import type { AccountUsageSnapshot, Runtime } from "@botiverse/oar";
import { memoryKv } from "@rien7/agent/kit";
import type { Snapshot } from "../../protocol/src/index.ts";
import { demoRuntime } from "../src/demo.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { createRuntimes, quotaView } from "../src/runtimes.ts";
import { countUsage, dayOf } from "../src/usage.ts";
import { makePlace, type Place, until } from "./place.ts";

const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
const grew = (input: number, output: number, cacheRead?: number) => ({ kind: "usage", turn: null, tokens: { input, output, ...(cacheRead ? { cacheRead } : {}) } }) as never;

test("tokens are counted by day and by who used them, what came from the cache apart, and outlive a restart", async () => {
  const kv = memoryKv();
  let now = at(28, 23);
  let told = 0;
  const o = { kv, now: () => now, onChange: () => void told++ };
  const u = await countUsage(o);
  u.hear(grew(1000, 50, 900));
  u.hear({ kind: "worker", agent: "w", event: grew(300, 20) });
  u.hear({ kind: "worker", agent: "w", event: { kind: "opened" } });
  u.hear({ kind: "turn_ended" } as never);
  u.hear({ kind: "worker", agent: "w", event: { kind: "turn_ended" } as never });
  now = at(29, 1);
  u.hear(grew(10, 1));
  expect(told).toBe(4);
  const days = [
    { day: "2026-12-28", own: { input: 100, output: 50, cached: 900 }, workers: { input: 300, output: 20, cached: 0 }, turns: 1 },
    { day: "2026-12-29", own: { input: 10, output: 1, cached: 0 }, workers: { input: 0, output: 0, cached: 0 }, turns: 0 },
  ];
  expect(u.view("a")).toEqual({ agent: "a", days });
  await u.close();
  expect((await countUsage(o)).view("a").days).toEqual(days);
});

test("what it cost is added up where the runtime says it, and absent where it does not", async () => {
  const u = await countUsage({ kv: memoryKv(), now: () => at(29, 9), onChange: () => {} });
  u.hear({ kind: "usage", turn: null, tokens: { input: 10, output: 1 } } as never);
  expect(u.view("a").days[0]).not.toHaveProperty("cost");
  u.hear({ kind: "usage", turn: null, tokens: { input: 10, output: 1, cost: 0.25 } } as never);
  u.hear({ kind: "worker", agent: "w", event: { kind: "usage", turn: null, tokens: { input: 10, output: 1, cost: 0.5 } } } as never);
  expect(u.view("a").days[0]?.cost).toBe(0.75);
  await u.close();
});

test("a fortnight goes to the app, a season is kept", async () => {
  const kv = memoryKv();
  let now = 0;
  const u = await countUsage({ kv, now: () => now, onChange: () => {} });
  for (let i = 0; i < 120; i++) {
    now = new Date(2026, 0, 1 + i, 12).getTime();
    u.hear(grew(1, 1));
  }
  expect(u.view("a").days.length).toBe(14);
  expect(u.view("a").days.at(-1)!.day).toBe(dayOf(now));
  await u.close();
  expect(((await kv.get("days")) as unknown[]).length).toBe(100);
});

const said: AccountUsageSnapshot = {
  kind: "available",
  rateLimited: false,
  windows: [
    { id: "five_hour", label: "Current session", usedRatio: 0.25, resetsAt: "2026-12-29T12:00:00.000Z" as never, durationMs: 18_000_000, scope: { kind: "account" } },
    { label: "Week", usedRatio: 0.5, scope: { kind: "model", name: "Big" } },
  ],
  credits: { available: true, balance: "12.5" },
};

test("an account's limits, and what is kept of them when a read comes to nothing", () => {
  const v = quotaView(said, 5);
  expect(v).toEqual({
    at: 5,
    limited: false,
    windows: [
      { id: "five_hour", label: "Current session", used: 0.25, resetsAt: Date.parse("2026-12-29T12:00:00Z"), ms: 18_000_000 },
      { label: "Week", used: 0.5, of: "Big" },
    ],
    credits: { available: true, balance: "12.5" },
  });
  expect(quotaView(null, 9, v)).toEqual({ ...v, problem: "failed" });
  expect(quotaView({ kind: "reauth_required" }, 9)).toEqual({ at: 9, limited: false, windows: [], problem: "signed_out" });
  expect(quotaView({ kind: "unsupported" }, 9).problem).toBe("unsupported");
});

let place: Place;
let desk: Desk;
beforeEach(() => {
  place = makePlace();
});
afterEach(async () => {
  await desk?.close();
  place.gone();
});

test("turns are counted, and only the accounts of runtimes in use are read", async () => {
  let reads = 0;
  const metered = (id: string) => ({ ...demoRuntime(() => null), id, accountUsage: async () => (reads++, said) }) as unknown as Runtime;
  place.add({ id: "work", name: "Work", runtime: "used" });
  const host = place.host();
  const runtimes = createRuntimes({ list: [metered("used"), metered("idle")] });
  desk = createDesk({ host, runtimes, settleMs: 5, tickMs: 50 });
  const see = <T>(f: (s: Snapshot) => T, what: string) => until(async () => f(await desk.snapshot()) as never, what) as Promise<NonNullable<T>>;
  await see((s) => s.agents[0]?.state === "running", "it runs");
  expect(await desk.command({ kind: "quota_check" })).toEqual({ ok: true });
  expect(reads).toBe(1);
  const s = await see((x) => x.runtimes.find((r) => r.quota) && x, "limits");
  expect(s.runtimes.map((r) => r.quota?.windows.length)).toEqual([2, undefined]);

  await desk.command({ kind: "text", agent: "work", text: "整理桌面" });
  const d = await see((x) => x.usage[0]!.days.find((y) => y.turns && y.workers.output), "a day with both");
  expect(d!.day).toBe(dayOf(Date.now()));
  expect(d!.own.output).toBeGreaterThan(0);
  // Paused, nobody runs on it.
  await desk.command({ kind: "agent_pause", agent: "work" });
  await desk.command({ kind: "quota_check" });
  await see((x) => !x.runtimes.some((r) => r.quota), "no limits");
});
