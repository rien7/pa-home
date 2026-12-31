// An agent's rules: what it does when a time comes, or when something happens
// that a plugin's code tells of (`PluginApi.emit`). The agent sets them with
// its tools (the domain `rules`); the owner sees them, and may pause or remove
// one (`desk.ts`), which they can undo.
//
// When one fires, a line is written into the conversation it was set in (the
// owner's chat when that is gone), and that wakes the agent:
// - as something that happened (the kit's `auto`: a few times an hour for
//   all of the agent), or at once when it is a reminder of the owner's;
// - by the time (`rules`, a system member), or by the plugin whose event it
//   was (`plugin:<name>`), so what that tells counts as from outside
//   (`outside.ts`).
// A time that passed while the agent was down fires once when it is back;
// `before` fires only while what it is before has not begun.
//
// What a plugin tells of is kept a while (`KEEP_MS`), those that say when
// they will be until a day after, so `before` can be set for what is told of
// already, and `rule_test` has something to try a condition on.
// What the tools say is read by the model only, so it is in English.

import { createHash } from "node:crypto";
import type { Inbox, Member } from "@rien7/agent/inbox";
import { type AgentPlugin, type KeyValue, postAs, type TurnScope } from "@rien7/agent/kit";
import { defineTool, fail, ok, s, type ToolResult } from "@rien7/agent/tools";
import type { PluginEventKind, RuleCondition, RuleView, RuleWhen } from "../../protocol/src/index.ts";
import { reminderText, ruleText } from "./approval-text.ts";
import { memberOf } from "./plugin-code.ts";
import { Refused } from "./refused.ts";

/** The domain the tools are listed under, and the kit plugin's name. */
export const RULES = "rules";
/** Who writes what a rule of a time says. */
export const RULE_MEMBER: Member = { id: "rules", kind: "system", name: "rules" };
export const RULE_TOOLS = { events: "rule_events", test: "rule_test", create: "rule_create", update: "rule_update", remove: "rule_remove", list: "rule_list" } as const;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** How long what a plugin told of is kept, beyond when it said it would be. */
export const KEEP_MS = 7 * DAY;
/** The most kept of what plugins told of. */
const MAX_EVENTS = 2000;
/** The most rules one agent has. */
export const MAX_RULES = 100;
/** The clock is set again at least this often: a change of zone, of the clocks, is caught. */
const TICK_MAX = 6 * HOUR;
const MAX_KEY = 200;
const MAX_TEXT = 2000;
const MAX_RECORD = 20_000;
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const OPS = new Set<RuleCondition["op"]>(["eq", "ne", "contains", "regex", "gt", "lt", "in", "exists"]);

/** A rule as it is kept. */
export interface Rule {
  id: string;
  title: string;
  do: string;
  when: RuleWhen;
  match?: RuleCondition[];
  remind?: true;
  stopWhen?: string;
  until?: number;
  count?: number;
  fired: number;
  lastAt?: number;
  on: boolean;
  ended?: true;
  project?: string;
  /** Where it was set. */
  stream: string;
  createdAt: number;
  /** Of a time: what came up to here is done. */
  seen: number;
  /** Of `before`: what it fired for, `<plugin> <key> <at>`. */
  done?: string[];
}

/** What a plugin told of, as it is kept. */
export interface Happened {
  plugin: string;
  kind: string;
  key: string;
  text: string;
  at?: number;
  record?: Record<string, unknown>;
  /** When it was told, last. */
  told: number;
}

export interface RulesOptions {
  inbox: Inbox;
  kv: KeyValue;
  /** The owner's conversation: where what a rule says goes when its own is not there. */
  chat: string;
  /** The owner's time zone, now. */
  zone(): string;
  /** The plugins the agent has whose code tells of something, and of what. */
  kinds(): { plugin: string; events: PluginEventKind[] }[];
  /** What a project is called, by its id. */
  called(project: string): string | undefined;
  onChange(): void;
  log(line: string): void;
  now?: () => number;
  id?: () => string;
}

export interface Rules {
  /** Its tools, and the clock while the agent runs. */
  plugin: AgentPlugin;
  /** A plugin's code tells of something (`PluginApi.emit`): checked, it throws for what is not right. What it is when it is new or other than it was, and whether a rule fired for it (none does for what is `standing`); null: it was told of already, or is gone. */
  emit(plugin: string, event: unknown): Promise<{ e: Happened; fired: boolean; standing?: true } | null>;
  /** What is kept of what a plugin told of, by its key. */
  happened(plugin: string, key: string): Promise<Happened | undefined>;
  /** All that is kept of what plugins told of. */
  kept(): Promise<Happened[]>;
  view(agent: string): Promise<RuleView[]>;
  /** The owner lets it go on, or not. Refused (`not_found`) for one not there, or ended. */
  set(id: string, on: boolean): Promise<{ title: string; changed: boolean }>;
  /** Removed by the owner: what it was, to put back. */
  remove(id: string): Promise<Rule>;
  putBack(rule: Rule): Promise<void>;
}

// ——— time ———

/** How far the zone is ahead of UTC then. */
function offsetAt(ms: number, zone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(ms);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - Math.floor(ms / 1000) * 1000;
}

/** That day and time there. A time the clocks skip is had as the one after it. */
function zoned(y: number, m: number, d: number, hh: number, mm: number, zone: string): number {
  const wall = Date.UTC(y, m, d, hh, mm);
  const first = wall - offsetAt(wall, zone);
  return wall - offsetAt(first, zone);
}

/** The day there, then. */
function dayAt(ms: number, zone: string): { y: number; m: number; d: number } {
  const local = new Date(ms + offsetAt(ms, zone));
  return { y: local.getUTCFullYear(), m: local.getUTCMonth(), d: local.getUTCDate() };
}

/** The first time after `after` that it says; undefined: there is none (an event's, or no more). */
export function nextTime(when: RuleWhen, after: number, zone: string): number | undefined {
  switch (when.kind) {
    case "times":
      return when.at.filter((t) => t > after).sort((a, b) => a - b)[0];
    case "hours": {
      const step = when.every * HOUR;
      if (after < when.from) return when.from;
      return when.from + (Math.floor((after - when.from) / step) + 1) * step;
    }
    case "daily": {
      const [hh, mm] = when.at.split(":").map(Number) as [number, number];
      const { y, m, d } = dayAt(after, zone);
      for (let i = 0; i <= 8; i++) {
        const weekday = new Date(Date.UTC(y, m, d + i)).getUTCDay();
        if (when.weekdays?.length && !when.weekdays.includes(weekday)) continue;
        const t = zoned(y, m, d + i, hh, mm, zone);
        if (t > after) return t;
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

// ——— conditions ———

const valueAt = (record: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((at, k) => (at !== null && typeof at === "object" ? (at as Record<string, unknown>)[k] : undefined), record);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function holds(c: RuleCondition, record: unknown): boolean {
  const v = valueAt(record, c.path);
  switch (c.op) {
    case "exists":
      return v !== undefined && v !== null;
    case "eq":
      return same(v, c.value);
    case "ne":
      return !same(v, c.value);
    case "contains":
      return Array.isArray(v) ? v.some((x) => same(x, c.value)) : typeof v === "string" && typeof c.value === "string" && v.toLowerCase().includes(c.value.toLowerCase());
    case "regex":
      return typeof c.value === "string" && v !== undefined && v !== null && new RegExp(c.value, "i").test(typeof v === "string" ? v : JSON.stringify(v));
    case "in":
      return Array.isArray(c.value) && c.value.some((x) => same(x, v));
    case "gt":
    case "lt": {
      if (!((typeof v === "number" && typeof c.value === "number") || (typeof v === "string" && typeof c.value === "string"))) return false;
      return c.op === "gt" ? v > c.value : v < c.value;
    }
  }
}

/** Every condition holds of the record. */
export const matches = (match: RuleCondition[] | undefined, record: unknown) => (match ?? []).every((c) => holds(c, record ?? {}));

// ——— what is given ———

/** What a plugin's code told of, checked; null: it is gone. A string: what is wrong. `standing`: what is the case, not news (`Happening.standing`). */
export function happenedOf(plugin: string, given: unknown, declared: readonly string[], now: number): (Happened & { standing?: true }) | { gone: string } | string {
  if (!given || typeof given !== "object" || Array.isArray(given)) return "an event is an object";
  const e = given as Record<string, unknown>;
  if (typeof e.kind !== "string" || !declared.includes(e.kind)) return declared.length ? `kind is one of ${declared.join(", ")} (plugin.json \`events\`), not ${JSON.stringify(e.kind)}` : "the plugin tells of no events: plugin.json has no `events`";
  if (typeof e.key !== "string" || !e.key || e.key.length > MAX_KEY) return `a key is a string of 1 to ${MAX_KEY} characters`;
  if (e.gone === true) return { gone: e.key };
  if (typeof e.text !== "string" || !e.text.trim()) return "text says what happened, for the agent";
  if (e.at !== undefined && (typeof e.at !== "number" || !Number.isFinite(e.at))) return "at is a time in ms";
  if (e.record !== undefined && (!e.record || typeof e.record !== "object" || Array.isArray(e.record))) return "a record is an object";
  if (e.record !== undefined && JSON.stringify(e.record).length > MAX_RECORD) return `a record is at most ${MAX_RECORD} characters as JSON`;
  if (e.standing !== undefined && e.standing !== true) return "standing is true, or absent";
  return {
    ...(e.standing === true ? { standing: true as const } : {}),
    plugin,
    kind: e.kind,
    key: e.key,
    text: e.text.trim().slice(0, MAX_TEXT),
    ...(e.at === undefined ? {} : { at: e.at as number }),
    ...(e.record === undefined ? {} : { record: JSON.parse(JSON.stringify(e.record)) as Record<string, unknown> }),
    told: now,
  };
}

/** When, as the tools are given it. */
interface WhenInput {
  kind: RuleWhen["kind"];
  at?: string[];
  time?: string;
  weekdays?: number[];
  every?: number;
  from?: string;
  plugin?: string;
  event?: string;
  minutes?: number;
}

const iso = (t: number) => new Date(t).toISOString();

/** `when` as it is kept; a string: what is wrong. */
function whenOf(w: WhenInput, now: number, has: RulesOptions["kinds"]): RuleWhen | string {
  const event = () => {
    if (!w.plugin || !w.event) return "plugin and event: what a plugin you have tells of (rule_events)";
    const p = has().find((x) => x.plugin === w.plugin);
    if (!p) return `you have no plugin ${w.plugin} that tells of events. ${told(has())}`;
    if (!p.events.some((x) => x.kind === w.event)) return `${w.plugin} tells of ${p.events.map((x) => x.kind).join(", ")}, not ${w.event}`;
    return null;
  };
  switch (w.kind) {
    case "times": {
      const at = (w.at ?? []).map((x) => Date.parse(x));
      if (!at.length || at.some(Number.isNaN)) return "at: ISO times with their offsets";
      if (!at.some((t) => t > now)) return "at: every one of these times has passed";
      return { kind: "times", at: [...new Set(at)].sort((a, b) => a - b) };
    }
    case "daily":
      if (!w.time || !HHMM.test(w.time)) return "time: HH:MM, in the owner's time zone";
      if (w.weekdays?.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return "weekdays: 0 (Sunday) to 6";
      return { kind: "daily", at: w.time, ...(w.weekdays?.length ? { weekdays: [...new Set(w.weekdays)].sort() } : {}) };
    case "hours": {
      const from = w.from === undefined ? now : Date.parse(w.from);
      if (!w.every || w.every < 0.25 || w.every > 24 * 7) return "every: hours apart, from 0.25 to 168";
      if (Number.isNaN(from)) return "from: an ISO time with its offset";
      return { kind: "hours", every: w.every, from };
    }
    case "event": {
      const wrong = event();
      return wrong ?? { kind: "event", plugin: w.plugin!, event: w.event! };
    }
    case "before": {
      const wrong = event();
      if (wrong) return wrong;
      if (!w.minutes || !Number.isInteger(w.minutes) || w.minutes < 1 || w.minutes > 7 * 24 * 60) return "minutes: how long before, 1 to 10080";
      return { kind: "before", plugin: w.plugin!, event: w.event!, minutes: w.minutes };
    }
  }
}

function conditionsOf(given: { path: string; op: string; value?: unknown }[]): RuleCondition[] | string {
  const out: RuleCondition[] = [];
  for (const c of given) {
    if (!OPS.has(c.op as RuleCondition["op"])) return `op is one of ${[...OPS].join(", ")}`;
    if (!c.path.trim()) return "path: the keys of the record, with dots between";
    if (c.op !== "exists" && c.value === undefined) return `${c.op} needs a value`;
    if (c.op === "in" && !Array.isArray(c.value)) return "in needs an array";
    if (c.op === "regex") {
      if (typeof c.value !== "string") return "regex needs a string";
      try {
        new RegExp(c.value, "i");
      } catch {
        return `not a regular expression: ${c.value}`;
      }
    }
    out.push({ path: c.path.trim(), op: c.op as RuleCondition["op"], ...(c.value === undefined ? {} : { value: c.value }) });
  }
  return out;
}

const told = (kinds: { plugin: string; events: PluginEventKind[] }[]) =>
  kinds.length ? `Those that do: ${kinds.map((k) => `${k.plugin} (${k.events.map((e) => e.kind).join(", ")})`).join("; ")}.` : "None of your plugins tells of any.";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function whenWords(w: RuleWhen, zone: string): string {
  switch (w.kind) {
    case "times":
      return `at ${w.at.map(iso).join(", ")}`;
    case "daily":
      return `daily at ${w.at} (${zone})${w.weekdays?.length ? ` on ${w.weekdays.map((d) => WEEKDAYS[d]).join(", ")}` : ""}`;
    case "hours":
      return `every ${w.every}h from ${iso(w.from)}`;
    case "event":
      return `when ${w.plugin} tells of ${w.event}`;
    case "before":
      return `${w.minutes} min before what ${w.plugin} tells of as ${w.event}`;
  }
}

const isRule = (v: unknown): v is Rule => {
  const r = v as Rule;
  return !!r && typeof r === "object" && typeof r.id === "string" && typeof r.title === "string" && typeof r.do === "string" && !!r.when && typeof r.when.kind === "string" && typeof r.stream === "string" && typeof r.seen === "number";
};
const isHappened = (v: unknown): v is Happened => {
  const e = v as Happened;
  return !!e && typeof e === "object" && typeof e.plugin === "string" && typeof e.kind === "string" && typeof e.key === "string" && typeof e.text === "string" && typeof e.told === "number";
};

const RULE = "rule/";
const EVENT = "event/";
const eventKey = (plugin: string, key: string) => `${EVENT}${encodeURIComponent(plugin)}/${encodeURIComponent(key)}`;
const doneKey = (e: Pick<Happened, "plugin" | "key" | "at">) => `${e.plugin} ${e.key} ${e.at}`;
/** It is kept no longer. */
const stale = (e: Happened, now: number) => (e.at === undefined ? e.told + KEEP_MS : Math.max(e.at + DAY, e.told + KEEP_MS)) < now;

export function createRules(o: RulesOptions): Rules {
  const now = o.now ?? Date.now;
  let n = 0;
  const newId = o.id ?? (() => `rule${now().toString(36)}${(++n).toString(36)}`);
  const rules = new Map<string, Rule>();
  const events = new Map<string, Happened>();
  let loaded: Promise<void> | null = null;
  const load = () =>
    (loaded ??= (async () => {
      for (const e of await o.kv.list(RULE)) if (isRule(e.value)) rules.set(e.value.id, e.value);
      for (const e of await o.kv.list(EVENT)) if (isHappened(e.value)) events.set(e.key, e.value);
    })());
  let queue: Promise<unknown> = Promise.resolve();
  /** One after another: the clock, what is told, and what is changed. */
  const serial = <T>(f: () => Promise<T>): Promise<T> => {
    const r = queue.then(load).then(f);
    queue = r.catch(() => undefined);
    return r;
  };
  const save = async (r: Rule) => {
    rules.set(r.id, r);
    await o.kv.put(`${RULE}${r.id}`, r);
  };

  /** By `until`, `count`, or its last time. */
  const over = (r: Rule, t: number) => (r.until !== undefined && t >= r.until) || (r.count !== undefined && r.fired >= r.count) || (r.when.kind === "times" && nextTime(r.when, r.seen, o.zone()) === undefined);
  const live = (r: Rule) => r.on && !r.ended;
  const ofKind = (r: Rule, e: Happened) => (r.when.kind === "event" || r.when.kind === "before") && r.when.plugin === e.plugin && r.when.event === e.kind;

  /** What it is before: those it has yet to fire for. */
  const ahead = (r: Rule, t: number) => {
    if (r.when.kind !== "before") return [];
    const minutes = r.when.minutes;
    return [...events.values()].filter((e) => ofKind(r, e) && e.at !== undefined && e.at > t && !r.done?.includes(doneKey(e)) && matches(r.match, e.record)).map((e) => ({ e, from: e.at! - minutes * MINUTE }));
  };
  /** When it fires next, as far as that is known. */
  const nextOf = (r: Rule, t: number) => {
    if (!live(r)) return undefined;
    const at = r.when.kind === "before" ? Math.min(...ahead(r, t).map((x) => Math.max(x.from, t))) : nextTime(r.when, r.seen, o.zone());
    return at === undefined || !Number.isFinite(at) || (r.until !== undefined && at >= r.until) ? undefined : at;
  };

  type Why = { kind: "time" } | { kind: "event" | "before"; e: Happened };
  async function fire(r: Rule, why: Why, t: number, key: string) {
    const stream = (await o.inbox.stream(r.stream)) ? r.stream : o.chat;
    const plugin = why.kind === "time" ? null : why.e.plugin;
    const text = reminderText(ruleText(r, why.kind === "time" ? null : { plugin: why.e.plugin, text: why.e.text, ...(why.kind === "before" && why.e.at !== undefined ? { at: why.e.at } : {}) }), r.project, r.project === undefined ? undefined : o.called(r.project));
    const data = { rule: r.id, ...(r.project === undefined ? {} : { mount: r.project }), ...(why.kind === "time" ? {} : { event: { plugin: why.e.plugin, kind: why.e.kind, key: why.e.key } }) };
    try {
      // A reminder of the owner's wakes it at once, as the owner's doing does; else as something that happened.
      await postAs(o.inbox, stream, plugin === null ? RULE_MEMBER : memberOf(plugin), { text, data }, `${RULES}:${r.id}:${key}`, { kind: "event", ...(r.remind ? {} : { wake: "auto" as const }) });
    } catch (e) {
      // Said already, before the daemon stopped.
      o.log(`rule ${r.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
    r.fired++;
    r.lastAt = t;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  const arm = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (!running) return;
    const t = now();
    const soon = Math.min(t + TICK_MAX, ...[...rules.values()].flatMap((r) => [nextOf(r, t) ?? Number.POSITIVE_INFINITY, live(r) && r.until !== undefined ? r.until : Number.POSITIVE_INFINITY]));
    timer = setTimeout(() => void tick().catch((e) => o.log(`rules: ${e instanceof Error ? e.message : String(e)}`)), Math.max(0, soon - t));
  };
  const tick = () =>
    serial(async () => {
      const t = now();
      let changed = false;
      try {
        for (const r of rules.values()) {
          if (!live(r)) continue;
          let dirty = false;
          if (r.when.kind === "before") {
            const due = ahead(r, t).filter((x) => x.from <= t);
            for (const { e } of due) {
              if (r.count !== undefined && r.fired >= r.count) break;
              await fire(r, { kind: "before", e }, t, `b:${doneKey(e)}`);
              r.done = [...(r.done ?? []), doneKey(e)];
            }
            // What is over, or no more told of, is forgotten.
            const kept = (r.done ?? []).filter((k) => [...events.values()].some((e) => doneKey(e) === k));
            if (due.length || kept.length !== (r.done ?? []).length) {
              r.done = kept;
              dirty = true;
            }
          } else if (r.when.kind !== "event") {
            const at = nextTime(r.when, r.seen, o.zone());
            if (at !== undefined && at <= t && (r.until === undefined || at < r.until)) {
              // However many passed meanwhile: once.
              await fire(r, { kind: "time" }, t, `t:${at}`);
              r.seen = t;
              dirty = true;
            }
          }
          if (over(r, t)) {
            r.ended = true;
            dirty = true;
          }
          if (dirty) await save(r);
          changed ||= dirty;
        }
        for (const [k, e] of events)
          if (stale(e, t)) {
            events.delete(k);
            await o.kv.put(k, undefined);
          }
      } finally {
        if (changed) o.onChange();
        // Whatever went wrong, the clock is set again.
        arm();
      }
    });

  const emit = (plugin: string, given: unknown) =>
    serial(async (): Promise<{ e: Happened; fired: boolean; standing?: true } | null> => {
      const declared = o.kinds().find((k) => k.plugin === plugin)?.events.map((e) => e.kind) ?? [];
      const given_ = happenedOf(plugin, given, declared, now());
      if (typeof given_ === "string") throw new Error(given_);
      if ("gone" in given_) {
        const k = eventKey(plugin, given_.gone);
        if (!events.delete(k)) return null;
        await o.kv.put(k, undefined);
        arm();
        return null;
      }
      const { standing, ...e } = given_;
      const k = eventKey(plugin, e.key);
      const was = events.get(k);
      const fresh = !was || !same([was.kind, was.text, was.at, was.record], [e.kind, e.text, e.at, e.record]);
      events.set(k, e);
      await o.kv.put(k, e);
      if (events.size > MAX_EVENTS) {
        const oldest = [...events.entries()].sort((a, b) => a[1].told - b[1].told).slice(0, events.size - MAX_EVENTS);
        for (const [x] of oldest) {
          events.delete(x);
          await o.kv.put(x, undefined);
        }
      }
      if (!fresh) return null;
      // What is the case is kept for `before` and for what the agent looks at, not news to fire on.
      if (standing) {
        arm();
        return { e, fired: false, standing };
      }
      const t = now();
      const digest = createHash("sha256").update(JSON.stringify([e.kind, e.text, e.at, e.record])).digest("hex").slice(0, 16);
      let changed = false;
      for (const r of rules.values()) {
        if (!live(r) || r.when.kind !== "event" || !ofKind(r, e) || !matches(r.match, e.record)) continue;
        await fire(r, { kind: "event", e }, t, `e:${e.key}:${digest}`);
        if (over(r, t)) r.ended = true;
        await save(r);
        changed = true;
      }
      if (changed) o.onChange();
      arm();
      return { e, fired: changed };
    });

  const line = (r: Rule, t: number) => {
    const next = nextOf(r, t);
    const project = r.project === undefined ? undefined : (o.called(r.project) ?? r.project);
    return [
      `${r.id} [${r.ended ? "ended" : r.on ? "on" : "off"}] "${r.title}": ${whenWords(r.when, o.zone())}`,
      `do: ${r.do}`,
      ...(r.match?.length ? [`match: ${r.match.map((c) => `${c.path} ${c.op}${c.value === undefined ? "" : ` ${JSON.stringify(c.value)}`}`).join(" and ")}`] : []),
      ...(r.remind ? ["a reminder of the owner's"] : []),
      ...(r.stopWhen ? [`stops when: ${r.stopWhen}`] : []),
      ...(r.until !== undefined ? [`until ${iso(r.until)}`] : []),
      `fired ${r.fired}${r.count === undefined ? "" : ` of at most ${r.count}`} times${r.lastAt === undefined ? "" : `, last ${iso(r.lastAt)}`}`,
      ...(next === undefined ? [] : [`next ${iso(next)}`]),
      ...(project === undefined ? [] : [`project ${project}`]),
    ].join("; ");
  };
  const eventLine = (e: Happened) => `- ${e.plugin} ${e.kind} ${e.key}${e.at === undefined ? "" : ` at ${iso(e.at)}`}: ${e.text.replace(/\s+/g, " ").slice(0, 300)}${e.record ? `\n  record: ${JSON.stringify(e.record).slice(0, 600)}` : ""}`;
  const recent = (plugin?: string, kind?: string) =>
    [...events.values()].filter((e) => (plugin === undefined || e.plugin === plugin) && (kind === undefined || e.kind === kind)).sort((a, b) => b.told - a.told);

  const when = s
    .object({
      kind: s.enum(["times", "daily", "hours", "event", "before"]),
      at: s.array(s.string(), { min: 1, max: 50 }).optional().describe("times: ISO times with their offsets."),
      time: s.string().optional().describe("daily: HH:MM in the owner's time zone."),
      weekdays: s.array(s.integer({ min: 0, max: 6 }), { max: 7 }).optional().describe("daily: only on these, 0 is Sunday. Default: every day."),
      every: s.number({ min: 0.25, max: 168 }).optional().describe("hours: how many hours apart."),
      from: s.string().optional().describe("hours: the first time, ISO with its offset. Default: now."),
      plugin: s.string().optional().describe("event, before: the plugin that tells of it (rule_events)."),
      event: s.string().optional().describe("event, before: the kind of event it tells of."),
      minutes: s.integer({ min: 1, max: 10080 }).optional().describe("before: how many minutes before it begins."),
    })
    .describe("When it fires: `times`, at these; `daily`, at a time of day; `hours`, every so many hours; `event`, when a plugin tells of something; `before`, so long before what a plugin tells of will begin.");
  const condition = s.object({ path: s.string({ min: 1 }).describe("Keys into the event's record, dots between."), op: s.enum(["eq", "ne", "contains", "regex", "gt", "lt", "in", "exists"]), value: s.unknown().optional() });
  const match = s.array(condition, { max: 20 }).describe("Of an event or before: what its record must be; all of them hold.");
  const id = s.string({ min: 1 }).describe("As rule_list gives it.");
  const refused = (why: string): ToolResult<never> => fail("invalid_input", why, { retry: "fix_input" });

  const ABOUT = `Rules (the domain ${RULES}): what you do of yourself when a time comes, or when something happens that a plugin of yours tells of. When one fires, a line in the conversation it was set in says which and what to do, and you are woken as by something that happened: a few times an hour at most. A reminder of the owner's (\`remind\`) wakes you at once, to tell them.`;
  const HOW = `Set one when the owner asks for something to be done again and again, or once something happens; for one thing at one time, a reminder will do. Say in \`do\` what to do then, in words you will understand without this conversation. rule_events says what your plugins tell of, with recent ones; rule_test tries a rule on them before you set it. \`stop_when\`: when it is to stop, in words; once that is so, end it with rule_update (on: false) or rule_remove. The owner sees your rules, and may pause or remove one.`;

  const plugin: AgentPlugin = {
    name: RULES,
    setup: () => ({
      instructions: ABOUT,
      tools: [
        {
          exposure: "discover",
          domain: { name: RULES, about: "Rules: what you do when a time comes or something happens." },
          instructions: HOW,
          mounts: { as: "label" },
          scope: (t: TurnScope) => t,
          tools: [
            defineTool({
              name: RULE_TOOLS.events,
              description: "What your plugins tell of, that a rule can watch, with what they told of lately and its record.",
              input: s.object({ plugin: s.string().optional(), event: s.string().optional() }),
              effect: "read",
              idempotent: true,
              run: (input) =>
                serial(async () => {
                  const kinds = o.kinds().filter((k) => input.plugin === undefined || k.plugin === input.plugin);
                  const lately = recent(input.plugin, input.event).slice(0, 20);
                  const text = [
                    told(kinds),
                    ...kinds.flatMap((k) => k.events.map((e) => `- ${k.plugin} ${e.kind}${e.description ? `: ${e.description}` : ""}`)),
                    lately.length ? "Lately:" : "Nothing told of lately.",
                    ...lately.map(eventLine),
                  ].join("\n");
                  return ok({ kinds, from: [...new Set(lately.map((e) => e.plugin))] }, text);
                }),
            }),
            defineTool({
              name: RULE_TOOLS.test,
              description: "Try a rule without setting it: when it would fire next, and which of what was told of lately it would fire for.",
              input: s.object({ when, match: match.optional() }),
              effect: "read",
              idempotent: true,
              run: (input) =>
                serial(async () => {
                  const t = now();
                  const w = whenOf(input.when, t, o.kinds);
                  if (typeof w === "string") return refused(w);
                  const m = conditionsOf(input.match ?? []);
                  if (typeof m === "string") return refused(m);
                  if (w.kind === "event" || w.kind === "before") {
                    const all = recent(w.plugin, w.event);
                    const hit = all.filter((e) => matches(m, e.record) && (w.kind === "event" || (e.at !== undefined && e.at > t)));
                    const head = `Of ${all.length} ${w.event} told of lately, it fires for ${hit.length}${w.kind === "before" ? " that are yet to begin" : ""}.`;
                    return ok({ from: [...new Set(all.map((e) => e.plugin))], matched: hit.length, of: all.length }, [head, ...hit.slice(0, 10).map(eventLine)].join("\n"));
                  }
                  const times: number[] = [];
                  for (let at = nextTime(w, t, o.zone()); at !== undefined && times.length < 5; at = nextTime(w, at, o.zone())) times.push(at);
                  return ok({ from: [], times }, times.length ? `Next: ${times.map(iso).join(", ")}` : "It would never fire.");
                }),
            }),
            defineTool({
              name: RULE_TOOLS.create,
              description: "Set a rule: what you do when a time comes or something happens.",
              input: s.object({
                title: s.string({ min: 1, max: 80 }).describe("A few words the owner sees it by, in their language."),
                do: s.string({ min: 1, max: MAX_TEXT }).describe("What you are to do when it fires."),
                when,
                match: match.optional(),
                remind: s.boolean().optional().describe("It is a reminder of the owner's: you are woken at once, to tell them."),
                stop_when: s.string({ max: 500 }).optional().describe("When it is to stop, in words."),
                until: s.string().optional().describe("It ends then: an ISO time with its offset."),
                count: s.integer({ min: 1, max: 10000 }).optional().describe("It ends once it fired so often."),
              }),
              effect: "write",
              run: (input, c: { scope: TurnScope }) =>
                serial(async () => {
                  const t = now();
                  if ([...rules.values()].filter((r) => !r.ended).length >= MAX_RULES) return fail("denied", `you have ${MAX_RULES} rules: remove some first`);
                  const w = whenOf(input.when, t, o.kinds);
                  if (typeof w === "string") return refused(w);
                  const m = conditionsOf(input.match ?? []);
                  if (typeof m === "string") return refused(m);
                  if (m.length && w.kind !== "event" && w.kind !== "before") return refused("match is for a rule of an event or before");
                  const until = input.until === undefined ? undefined : Date.parse(input.until);
                  if (until !== undefined && (Number.isNaN(until) || until <= t)) return refused("until: an ISO time to come");
                  const r: Rule = {
                    id: newId(),
                    title: input.title.trim(),
                    do: input.do.trim(),
                    when: w,
                    ...(m.length ? { match: m } : {}),
                    ...(input.remind ? { remind: true as const } : {}),
                    ...(input.stop_when?.trim() ? { stopWhen: input.stop_when.trim() } : {}),
                    ...(until === undefined ? {} : { until }),
                    ...(input.count === undefined ? {} : { count: input.count }),
                    fired: 0,
                    on: true,
                    ...(c.scope.mount === undefined ? {} : { project: c.scope.mount }),
                    stream: c.scope.stream ?? o.chat,
                    createdAt: t,
                    seen: t,
                  };
                  await save(r);
                  o.onChange();
                  arm();
                  return ok({ id: r.id }, `Set. ${line(r, t)}`);
                }),
            }),
            defineTool({
              name: RULE_TOOLS.list,
              description: "List your rules: on, paused, or ended, with when they fire next.",
              input: s.object({}),
              effect: "read",
              idempotent: true,
              run: (_input, c: { scope: TurnScope }) =>
                serial(async () => {
                  const t = now();
                  const all = [...rules.values()].filter((r) => c.scope.mount === undefined || r.project === c.scope.mount).sort((a, b) => a.createdAt - b.createdAt);
                  return ok(all.map((r) => ({ id: r.id, title: r.title })), all.length ? all.map((r) => line(r, t)).join("\n") : "No rules.");
                }),
            }),
          ],
        },
        {
          exposure: "discover",
          domain: { name: RULES },
          mounts: { as: "none" },
          scope: (t: TurnScope) => t,
          tools: [
            defineTool({
              name: RULE_TOOLS.update,
              description: "Change a rule, pause it (on: false) or let it go on. What is not given stays; null takes it away.",
              input: s.object({
                rule: id,
                on: s.boolean().optional(),
                title: s.string({ min: 1, max: 80 }).optional(),
                do: s.string({ min: 1, max: MAX_TEXT }).optional(),
                when: when.optional(),
                match: match.nullable().optional(),
                remind: s.boolean().optional(),
                stop_when: s.string({ max: 500 }).nullable().optional(),
                until: s.string().nullable().optional(),
                count: s.integer({ min: 1, max: 10000 }).nullable().optional(),
              }),
              effect: "write",
              run: (input) =>
                serial(async () => {
                  const t = now();
                  const was = rules.get(input.rule);
                  if (!was) return fail("not_found", `no rule ${input.rule}`, { retry: "fix_input" });
                  const r: Rule = { ...was };
                  if (input.when !== undefined) {
                    const w = whenOf(input.when, t, o.kinds);
                    if (typeof w === "string") return refused(w);
                    r.when = w;
                    r.seen = t;
                    delete r.done;
                  }
                  if (input.match !== undefined) {
                    const m = conditionsOf(input.match ?? []);
                    if (typeof m === "string") return refused(m);
                    if (m.length) r.match = m;
                    else delete r.match;
                  }
                  if (r.match?.length && r.when.kind !== "event" && r.when.kind !== "before") return refused("match is for a rule of an event or before");
                  if (input.until !== undefined) {
                    const until = input.until === null ? undefined : Date.parse(input.until);
                    if (until !== undefined && Number.isNaN(until)) return refused("until: an ISO time with its offset");
                    if (until === undefined) delete r.until;
                    else r.until = until;
                  }
                  if (input.count !== undefined) {
                    if (input.count === null) delete r.count;
                    else r.count = input.count;
                  }
                  if (input.title !== undefined) r.title = input.title.trim();
                  if (input.do !== undefined) r.do = input.do.trim();
                  if (input.remind !== undefined) {
                    if (input.remind) r.remind = true;
                    else delete r.remind;
                  }
                  if (input.stop_when !== undefined) {
                    if (input.stop_when?.trim()) r.stopWhen = input.stop_when.trim();
                    else delete r.stopWhen;
                  }
                  if (input.on !== undefined) r.on = input.on;
                  if (over(r, t)) r.ended = true;
                  else delete r.ended;
                  await save(r);
                  o.onChange();
                  arm();
                  return ok({ id: r.id }, `${r.ended ? "It has ended. " : ""}${line(r, t)}`);
                }),
            }),
            defineTool({
              name: RULE_TOOLS.remove,
              description: "Remove a rule.",
              input: s.object({ rule: id }),
              effect: "destructive",
              idempotent: true,
              run: (input) =>
                serial(async () => {
                  if (!rules.delete(input.rule)) return ok({ id: input.rule }, "There was none.");
                  await o.kv.put(`${RULE}${input.rule}`, undefined);
                  o.onChange();
                  arm();
                  return ok({ id: input.rule }, "Removed.");
                }),
            }),
          ],
        },
      ],
      async start() {
        running = true;
        await tick();
      },
      async close() {
        running = false;
        arm();
      },
    }),
  };

  const known = (id: string) => {
    const r = rules.get(id);
    if (!r) throw new Refused("not_found", `no rule ${id}`);
    return r;
  };
  return {
    plugin,
    emit,
    async happened(plugin, key) {
      await load();
      return events.get(eventKey(plugin, key));
    },
    async kept() {
      await load();
      return [...events.values()];
    },
    view: (agent) =>
      serial(async () => {
        const t = now();
        const has = new Set(o.kinds().map((k) => k.plugin));
        return [...rules.values()]
          .sort((a, b) => a.createdAt - b.createdAt)
          .map((r): RuleView => {
            const next = nextOf(r, t);
            const watches = r.when.kind === "event" || r.when.kind === "before" ? r.when.plugin : null;
            return {
              agent,
              id: r.id,
              title: r.title,
              do: r.do,
              when: r.when,
              ...(r.match ? { match: r.match } : {}),
              ...(r.remind ? { remind: true as const } : {}),
              ...(r.stopWhen ? { stopWhen: r.stopWhen } : {}),
              ...(r.until === undefined ? {} : { until: r.until }),
              ...(r.count === undefined ? {} : { count: r.count }),
              fired: r.fired,
              ...(r.lastAt === undefined ? {} : { lastAt: r.lastAt }),
              ...(next === undefined ? {} : { nextAt: next }),
              state: r.ended ? "ended" : r.on ? "on" : "off",
              ...(r.project === undefined ? {} : { project: r.project }),
              createdAt: r.createdAt,
              ...(watches !== null && !has.has(watches) ? { missing: true as const } : {}),
            };
          });
      }),
    set: (id, on) =>
      serial(async () => {
        const r = known(id);
        if (r.ended) throw new Refused("not_found", `rule ${id} has ended`);
        if (r.on === on) return { title: r.title, changed: false };
        await save({ ...r, on });
        o.onChange();
        arm();
        return { title: r.title, changed: true };
      }),
    remove: (id) =>
      serial(async () => {
        const r = known(id);
        rules.delete(id);
        await o.kv.put(`${RULE}${id}`, undefined);
        o.onChange();
        arm();
        return r;
      }),
    putBack: (rule) =>
      serial(async () => {
        if (!isRule(rule)) throw new Refused("invalid", "that is no rule");
        // What came meanwhile is not had again.
        await save({ ...rule, seen: Math.max(rule.seen, now()) });
        o.onChange();
        arm();
      }),
  };
}
