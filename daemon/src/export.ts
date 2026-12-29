// An agent's data as one archive: `agent.json` (its settings), `agent.db` (its
// inbox, tasks, notes, journal, grants; its messengers' tokens are in there
// sealed, and the key is not), `files/` (what it was sent) and `work/`, when it
// worked in a directory of its own. A directory the owner chose is theirs: it
// is named in `agent.json`, not copied. The archive is for the owner alone (0600).

import type { Database } from "bun:sqlite";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentRow } from "./store.ts";

export const EXPORT_FORMAT = 1;

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-");

export async function exportAgent(row: AgentRow, db: Database, dir: string, now: number): Promise<string> {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const staging = mkdtempSync(join(dir, ".making-"));
  try {
    const { dir: from, paused: _, removed: __, version: ___, ...settings } = row;
    writeFileSync(join(staging, "agent.json"), JSON.stringify({ format: EXPORT_FORMAT, exportedAt: now, agent: settings }, null, 2));
    // A copy as of one moment, with what is still in the write-ahead log.
    db.query("vacuum into ?").run(join(staging, "agent.db"));
    let path = join(dir, `${row.id}-${stamp(now)}.tar.gz`);
    for (let n = 2; existsSync(path); n++) path = join(dir, `${row.id}-${stamp(now)}-${n}.tar.gz`);
    const own = [...(row.cwd ? [] : ["work"]), "files"].filter((d) => existsSync(join(from, d)));
    const made = join(staging, "out.tar.gz");
    const tar = Bun.spawn(["tar", "-czf", made, "-C", staging, "agent.json", "agent.db", ...(own.length ? ["-C", from, ...own] : [])], { stdout: "ignore", stderr: "pipe" });
    const said = await new Response(tar.stderr).text();
    if ((await tar.exited) !== 0) throw new Error(`could not export ${row.id}: ${said.trim() || "tar failed"}`);
    chmodSync(made, 0o600);
    // Whole or not there.
    renameSync(made, path);
    return path;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
