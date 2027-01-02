// What a tool gave that is longer than the model reads at once is kept here
// whole, a file per call, and the model is told the path: it reads the rest
// with its runtime's own tools, as it reads a file it was sent (`files/`).
//
// Only in the agent's own runs (its turns with the owner, its workers'): a
// conversation with others than the owner has no runtime tools to read it
// with (`sessions.ts`), so there nothing is kept and the model is told to ask
// for less. Nothing here is for later: a file goes after `keepMs`, the
// directory is in no export or backup (`export.ts` takes what it names), and
// it goes with the agent.

import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TurnScope } from "@rien7/agent/kit";
import type { Spill } from "@rien7/agent/tools";

export interface KeptResultsOptions {
  /** The agent's directory for them. */
  dir: string;
  now?: () => number;
  /** How long a turn's files are kept. */
  keepMs?: number;
  /** A longer result is not kept: the model reads its start and asks for less. */
  maxChars?: number;
}

const HOUR = 3_600_000;
const KEEP_MS = 3 * 24 * HOUR;
const MAX_CHARS = 20_000_000;

/** A name that is one path segment, whatever the id was. */
const segment = (id: string) => id.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "_").slice(0, 120) || "_";

const isJson = (text: string) => {
  if (!/^\s*[[{]/.test(text)) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

export function keptResults(o: KeptResultsOptions): Spill<TurnScope> {
  const now = o.now ?? Date.now;
  const keepMs = o.keepMs ?? KEEP_MS;
  let pruned = Number.NEGATIVE_INFINITY;

  /** A turn's files that are older than kept go, at most once an hour. */
  const prune = async () => {
    if (now() - pruned < HOUR) return;
    pruned = now();
    const names = await readdir(o.dir).catch(() => [] as string[]);
    for (const name of names) {
      const at = join(o.dir, name);
      const s = await stat(at).catch(() => null);
      if (s && s.mtimeMs < now() - keepMs) await rm(at, { recursive: true, force: true }).catch(() => undefined);
    }
  };

  return async ({ text, call, scope }) => {
    await prune();
    if (scope.run !== undefined || text.length > (o.maxChars ?? MAX_CHARS)) return null;
    const turn = join(o.dir, segment(scope.turn));
    await mkdir(turn, { recursive: true, mode: 0o700 });
    const file = join(turn, `${segment(call.id)}.${isJson(text) ? "json" : "txt"}`);
    await writeFile(file, text, { mode: 0o600 });
    return file;
  };
}
