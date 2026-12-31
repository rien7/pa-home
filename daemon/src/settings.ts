// What the owner sets for all agents: how they are written to, when the app
// keeps quiet, what a runtime may do without asking, and how long things are
// kept. Kept in the store;
// everything here takes effect at once, with no agent started again.

import type { ApprovalMode, Settings } from "../../protocol/src/index.ts";
import { Refused } from "./refused.ts";
import { sourceAddress } from "./sources.ts";

export const DEFAULTS: Settings = { notify: true, approvals: "ask", keepRemoved: 7 };

const MODES = new Set<ApprovalMode>(["ask", "allow", "deny"]);
export const isMode = (v: unknown): v is ApprovalMode => MODES.has(v as ApprovalMode);

const DAY = 24 * 60;
const MINUTE = 60_000;

/** Where this machine is; `UTC` when it does not say. */
export const machineZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** The zone by its own name, or null: there is none. */
function zoneOf(given: string): string | null {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: given }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

function languageOf(given: string): string | null {
  try {
    const [tag] = Intl.getCanonicalLocales(given);
    return tag && new Intl.DisplayNames(["en"], { type: "language", fallback: "none" }).of(tag) ? tag : null;
  } catch {
    return null;
  }
}

/**
 * A copy of what the owner set on another computer at `at` is taken over what is
 * here (set at `here`): it was set later, or at the same time to a value whose
 * JSON sorts after, so that every daemon comes to the same one.
 */
export const later = (at: number, value: unknown, here: number | undefined, was: unknown): boolean =>
  at > (here ?? 0) || (at === (here ?? 0) && JSON.stringify(value ?? null) > JSON.stringify(was ?? null));

const refuse = (field: keyof Settings, why: string): never => {
  throw new Refused("invalid", `${field}: ${why}`, field);
};

/** The settings with these changed; null takes one back to its default. Throws `invalid` with the one that is not. */
export function changed(was: Settings, by: { [K in keyof Settings]?: Settings[K] | null }): Settings {
  const next: Settings = { ...was };
  if (by.notify !== undefined) next.notify = by.notify !== false;
  if (by.approvals !== undefined) next.approvals = by.approvals === null ? DEFAULTS.approvals : isMode(by.approvals) ? by.approvals : refuse("approvals", "unknown");
  if (by.timeZone !== undefined) {
    delete next.timeZone;
    if (by.timeZone) next.timeZone = zoneOf(String(by.timeZone).trim()) ?? refuse("timeZone", "no such zone");
  }
  if (by.language !== undefined) {
    delete next.language;
    if (by.language) next.language = languageOf(String(by.language).trim()) ?? refuse("language", "no such language");
  }
  if (by.quiet !== undefined) {
    delete next.quiet;
    if (by.quiet) {
      const { from, to } = by.quiet;
      if (![from, to].every((m) => Number.isInteger(m) && m >= 0 && m < DAY) || from === to) refuse("quiet", "two times of day");
      next.quiet = { from, to };
    }
  }
  if (by.backup !== undefined) {
    delete next.backup;
    if (by.backup) {
      const { every, keep } = by.backup;
      if ((every !== "day" && every !== "week") || !Number.isInteger(keep) || keep < 1 || keep > 100) refuse("backup", "every day or week, 1 to 100 kept");
      next.backup = { every, keep };
    }
  }
  if (by.sources !== undefined) {
    delete next.sources;
    const all = [...new Set((Array.isArray(by.sources) ? by.sources : []).map((x) => sourceAddress(String(x)) ?? refuse("sources", "https only, or this machine")))];
    if (all.length > 20) refuse("sources", "20 at most");
    if (all.length) next.sources = all;
  }
  const days = (k: "keepMessages" | "keepRemoved" | "keepExports", v: unknown) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 3650 ? (v as number) : refuse(k, "1 to 3650 days"));
  if (by.keepRemoved !== undefined) next.keepRemoved = by.keepRemoved === null ? DEFAULTS.keepRemoved : days("keepRemoved", by.keepRemoved);
  for (const k of ["keepMessages", "keepExports"] as const) {
    if (by[k] === undefined) continue;
    delete next[k];
    if (by[k] !== null) next[k] = days(k, by[k]);
  }
  return next;
}

/** Minutes after midnight there. */
function minuteOf(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(ms);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return n("hour") * 60 + n("minute");
}

const ahead = (from: number, to: number) => (to - from + DAY) % DAY;

/** Within quiet hours: when they end. The same moment however often it is asked. */
export function quietUntil(s: Settings, now: number, zone = machineZone()): number | undefined {
  if (!s.quiet) return undefined;
  const at = s.timeZone ?? zone;
  const { from, to } = s.quiet;
  const here = minuteOf(now, at);
  if (ahead(from, here) >= ahead(from, to)) return undefined;
  const end = Math.floor(now / MINUTE) * MINUTE + ahead(here, to) * MINUTE;
  // The clocks change in between: what they moved is made up for.
  const off = ahead(minuteOf(end, at), to);
  return end + (off > DAY / 2 ? off - DAY : off) * MINUTE;
}

/** Out of quiet hours: when they next begin. The same moment however often it is asked. */
export function quietFrom(s: Settings, now: number, zone = machineZone()): number | undefined {
  if (!s.quiet || quietUntil(s, now, zone) !== undefined) return undefined;
  const at = s.timeZone ?? zone;
  const { from } = s.quiet;
  const here = minuteOf(now, at);
  const start = Math.floor(now / MINUTE) * MINUTE + ahead(here, from) * MINUTE;
  const off = ahead(minuteOf(start, at), from);
  return start + (off > DAY / 2 ? off - DAY : off) * MINUTE;
}

/** What every session of an agent is told of the owner. Read by the model only. */
export function ownerNote(s: Settings, zone = machineZone()): string {
  const at = s.timeZone ?? zone;
  const language = s.language && new Intl.DisplayNames(["en"], { type: "language" }).of(s.language);
  return [
    `The owner's time zone is ${at}. A time they name is in it unless they say otherwise; times in the record are UTC. Say times to them in their zone.`,
    ...(language ? [`Write to the owner in ${language}, whatever language the material is in, unless they ask for another.`] : []),
  ].join("\n");
}
