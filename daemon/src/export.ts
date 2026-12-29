// An agent's data as one archive: `agent.json` (its settings, and what its own
// project has beside the notes), `agent.db` (its
// inbox, tasks, notes, journal, grants; its messengers' tokens are in there
// sealed, and the key is not), `files/` (what it was sent), `packages/` (what its
// plugins keep) and `work/`, when it worked in a directory of its own. A directory the owner chose is theirs: it
// is named in `agent.json`, not copied. The archive is for the owner alone (0600).

import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentSpec } from "../../protocol/src/index.ts";
import { firstFile, stamp, tar, whole } from "./archive.ts";
import { keptRest } from "./project-export.ts";
import type { KeptRest } from "./projects.ts";
import { Refused } from "./refused.ts";
import type { AgentRow } from "./store.ts";

export const EXPORT_FORMAT = 1;

/** `agent.json`. */
export interface Exported {
  format: number;
  exportedAt: number;
  agent: AgentSpec & { id: string; createdAt: number };
  /** Which plugins hang on its own project, and what there is to do there: that is in `host.db`. */
  home: KeptRest;
}

/** A copy as of one moment, beside whoever writes to it. */
async function copyDb(from: string, to: string): Promise<void> {
  const db = new Database(from, { readonly: true });
  try {
    for (let n = 0; ; n++) {
      try {
        db.query("vacuum into ?").run(to);
        return;
      } catch (e) {
        // A write is being finished on another connection, which waits for this thread.
        if ((e as { code?: string }).code !== "SQLITE_BUSY" || n > 100) throw e;
        rmSync(to, { force: true });
        await Bun.sleep(20);
      }
    }
  } finally {
    db.close();
  }
}

/** Writes the archive into `dir`; the agent may be running. */
export async function exportAgent(row: AgentRow, home: KeptRest, dir: string, now: number, name = `${row.id}-${stamp(now)}`): Promise<string> {
  try {
    return await whole(dir, name, ".tar.gz", async (staging) => {
      const { dir: from, paused: _, removed: __, version: ___, ...agent } = row;
      writeFileSync(join(staging, "agent.json"), JSON.stringify({ format: EXPORT_FORMAT, exportedAt: now, agent, home } satisfies Exported, null, 2));
      if (existsSync(join(from, "agent.db"))) await copyDb(join(from, "agent.db"), join(staging, "agent.db"));
      const own = [...(row.cwd ? [] : ["work"]), "files", "packages"].filter((d) => existsSync(join(from, d)));
      const made = join(staging, "out.tar.gz");
      await tar(["-czf", made, "-C", staging, "agent.json", ...(existsSync(join(staging, "agent.db")) ? ["agent.db"] : []), ...(own.length ? ["-C", from, ...own] : [])], true);
      return made;
    });
  } catch (e) {
    throw new Error(`could not export ${row.id}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** What an agent's archive says it is; null: it is none. */
export async function exported(path: string): Promise<Exported | null> {
  try {
    const x = JSON.parse((await firstFile(path, "agent.json")) ?? "null") as Exported | null;
    return x?.agent && typeof x.agent.id === "string" && /^[a-z][a-z0-9-]{0,40}$/.test(x.agent.id) && x.format === EXPORT_FORMAT ? x : null;
  } catch {
    return null;
  }
}

/** Unpacks an agent's archive into a new directory under `under`, and looks it through: whose it is, and that its data is whole. */
export async function unpack(path: string, under: string): Promise<{ dir: string; of: Exported }> {
  const of = await exported(path);
  if (!of) throw new Refused("invalid", "not an agent's archive", "backup");
  try {
    of.home = keptRest(of.home);
  } catch (e) {
    throw new Refused("invalid", `it is damaged: ${e instanceof Error ? e.message : String(e)}`, "backup");
  }
  const names = (await tar(["-tf", path])).split("\n").filter(Boolean);
  if (!names.every((n) => /^(\.\/)?(agent\.json$|agent\.db$|(files|packages|work)(\/|$))/.test(n) && !n.split("/").includes(".."))) throw new Refused("invalid", "it holds what no export has", "backup");
  mkdirSync(under, { recursive: true, mode: 0o700 });
  const dir = mkdtempSync(join(under, ".restoring-"));
  try {
    await tar(["-xf", path, "-C", dir]);
    if (existsSync(join(dir, "agent.db"))) {
      const db = new Database(join(dir, "agent.db"), { readonly: true });
      try {
        const { quick_check } = db.query("pragma quick_check").get() as { quick_check: string };
        if (quick_check !== "ok") throw new Error(quick_check);
      } finally {
        db.close();
      }
    }
    return { dir, of };
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw new Refused("invalid", `it is damaged: ${e instanceof Error ? e.message : String(e)}`, "backup");
  }
}

/** Puts what was unpacked in the place of what an agent has; what it replaces goes, once all of it is there. */
export function putInPlace(from: string, to: string): void {
  mkdirSync(to, { recursive: true, mode: 0o700 });
  const aside = mkdtempSync(join(to, ".before-"));
  const was: string[] = [];
  const now: string[] = [];
  // Its own work directory stays when the archive has none.
  const over = ["agent.db", "agent.db-wal", "agent.db-shm", "agent.db-journal", "files", "packages", ...(existsSync(join(from, "work")) ? ["work"] : [])];
  try {
    for (const f of over)
      if (existsSync(join(to, f))) {
        renameSync(join(to, f), join(aside, f));
        was.push(f);
      }
    for (const f of ["agent.db", "files", "packages", "work"])
      if (existsSync(join(from, f))) {
        renameSync(join(from, f), join(to, f));
        now.push(f);
      }
  } catch (e) {
    for (const f of now) rmSync(join(to, f), { recursive: true, force: true });
    // Should this fail as well, what it had is still in `aside`.
    for (const f of was) renameSync(join(aside, f), join(to, f));
    rmSync(aside, { recursive: true, force: true });
    throw e;
  }
  rmSync(aside, { recursive: true, force: true });
}
