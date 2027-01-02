// An agent's settings as the owner gives them: what is refused, and what a
// change of them asks for.

import { statSync } from "node:fs";
import { type AgentField, type AgentSpec, LOOK, type Look, type LookPart, type Tone, TONES } from "../../protocol/src/index.ts";
import { expand } from "./home.ts";
import { Refused } from "./refused.ts";
import { isMode } from "./settings.ts";

const MAX_WORKERS = 8;

const refuse = (field: AgentField, why: string): never => {
  throw new Refused("invalid", `${field}: ${why}`, field);
};

/** Why it is no directory to work in, as a person writes one; null: it is one. */
export function notDir(path: string): string | null {
  if (!path.startsWith("/") && path !== "~" && !path.startsWith("~/")) return "not an absolute path";
  try {
    if (statSync(expand(path)).isDirectory()) return null;
  } catch {
    // Not there.
  }
  return "no such directory";
}

/** The settings, trimmed and whole; throws `invalid` with the field that is not. */
export function cleanSpec(given: AgentSpec): AgentSpec {
  if (!given || typeof given !== "object") return refuse("name", "no settings");
  const text = (field: AgentField, v: unknown): string => (v === undefined || v === null ? "" : typeof v === "string" ? v.trim() : refuse(field, "not text"));
  const name = text("name", given.name);
  if (!name) refuse("name", "empty");
  if (name.length > 40) refuse("name", "too long");
  if (!(TONES as readonly Tone[]).includes(given.tone)) refuse("tone", "unknown");
  const look = cleanLook(given.look);
  const runtime = text("runtime", given.runtime);
  if (!runtime) refuse("runtime", "empty");
  const model = text("model", given.model);
  // What the model takes is the runtime's to say, when a session opens: here only that it is a name.
  const effort = text("effort", given.effort);
  if (effort.length > 40) refuse("effort", "too long");
  const serviceTier = text("serviceTier", given.serviceTier);
  if (serviceTier.length > 40 || serviceTier === "default") refuse("serviceTier", serviceTier === "default" ? "the standard tier is none" : "too long");
  const cwd = text("cwd", given.cwd);
  const wrong = cwd ? notDir(cwd) : null;
  if (wrong) refuse("cwd", wrong);
  const n = given.maxWorkers;
  if (n !== undefined && n !== null && (!Number.isInteger(n) || n < 1 || n > MAX_WORKERS)) refuse("maxWorkers", `1 to ${MAX_WORKERS}`);
  const mode = given.approvals;
  if (mode !== undefined && mode !== null && !isMode(mode)) refuse("approvals", "unknown");
  return { name, tone: given.tone, ...(look ? { look } : {}), runtime, ...(model ? { model } : {}), ...(effort ? { effort } : {}), ...(serviceTier ? { serviceTier } : {}), ...(cwd ? { cwd } : {}), ...(n ? { maxWorkers: n } : {}), ...(mode ? { approvals: mode } : {}) };
}

/** The parts of a face, each known; a part at its first is left out, and no parts at all is none. */
export function cleanLook(given: unknown): Look | undefined {
  if (given === undefined || given === null) return undefined;
  if (typeof given !== "object" || Array.isArray(given)) return refuse("look", "not parts");
  const out: Record<string, string> = {};
  for (const [part, v] of Object.entries(given)) {
    const list = (LOOK as Record<string, readonly string[]>)[part];
    if (!list) refuse("look", `no part ${part}`);
    if (v === undefined || v === null) continue;
    if (typeof v !== "string" || !list!.includes(v)) refuse("look", `${part}: unknown`);
    if (v !== list![0]) out[part as LookPart] = v as string;
  }
  return Object.keys(out).length ? (out as Look) : undefined;
}

/** Whether the agent must start again for the change; its face is only shown. */
export const needsRestart = (a: AgentSpec, b: AgentSpec): boolean =>
  a.name !== b.name || a.runtime !== b.runtime || (a.model ?? "") !== (b.model ?? "") || (a.effort ?? "") !== (b.effort ?? "") || (a.serviceTier ?? "") !== (b.serviceTier ?? "") || (a.cwd ?? "") !== (b.cwd ?? "") || (a.maxWorkers ?? 0) !== (b.maxWorkers ?? 0);
