// What looks like a secret goes here, in one place, before anything raw leaves
// the daemon: what tools were called with, what programs and servers said,
// why something failed. The app, its answers and the log all get it from here.
//
// The owner's own words are left as they are (conversations, notes, contacts,
// settings), and so is what is only good for being used: a sign-in's address
// and code, the link to a bot.

import { maskDeep, maskTokens } from "@rien7/agent/tools";
import type { ActionView, Snapshot } from "../../protocol/src/index.ts";

/** `v` with only these fields masked. */
const only = <T extends object>(v: T, ...fields: (keyof T)[]): T => {
  const out = { ...v };
  for (const f of fields) if (out[f] !== undefined) out[f] = maskDeep(out[f]);
  return out;
};

export const scrub = (s: Snapshot): Snapshot => ({
  ...s,
  agents: s.agents.map((a) => only(a, "problem", "calls", "background")),
  asks: s.asks.map((a) => only(a, "title", "options", "task")),
  tasks: maskDeep(s.tasks),
  turns: maskDeep(s.turns),
  reminders: s.reminders.map((r) => only(r, "text")),
  projects: s.projects.map((p) => only(p, "status")),
  bridges: s.bridges.map((b) => only(b, "connection")),
  plugins: s.plugins.map((p) => only(p, "detail")),
  packages: s.packages.map((p) => only(p, "servers", "problems")),
  uses: s.uses.map((p) => only(p, "detail")),
  parts: s.parts.map((p) => only(p, "detail")),
  backup: only(s.backup, "problem"),
  runtimes: s.runtimes.map((r) => ({ ...only(r, "install", "auth"), ...(r.job ? { job: only(r.job, "reason", "detail", "step") } : {}) })),
});

/** The owner's log: what they were asked may be a command as it was to be run. */
export const scrubActions = (list: ActionView[]): ActionView[] => list.map((a) => (a.did.kind === "answer" ? { ...a, did: only(a.did, "title", "choice") } : a));

/** An error, or a line for the log. */
export const scrubText = (e: unknown): string => maskTokens(e instanceof Error ? e.message : String(e));
export const scrubDeep = maskDeep;
