// A project as one archive, made before another version of it takes its place:
// `project.json` (which it is, first so a list need not read further) and
// `notes.json` (all of it, with every version of its notes). It is among the
// agents' exports, and goes with them when it is old.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { firstFile, stamp, tar, whole } from "./archive.ts";
import { type KeptProject, OWNER } from "./projects.ts";
import { Refused } from "./refused.ts";

const FORMAT = 1;
const HEAD = "project.json";
const NOTES = "notes.json";

/** `project.json`. */
export interface ExportedProject {
  format: number;
  exportedAt: number;
  id: string;
  /** Empty: it is the one about the owner. */
  name: string;
}

export const exportProject = (p: KeptProject, dir: string, now: number): Promise<string> =>
  whole(dir, `${p.id}-${stamp(now)}`, ".tar.gz", async (staging) => {
    writeFileSync(join(staging, HEAD), JSON.stringify({ format: FORMAT, exportedAt: now, id: p.id, name: p.name } satisfies ExportedProject, null, 2));
    writeFileSync(join(staging, NOTES), JSON.stringify(p));
    const made = join(staging, "out.tar.gz");
    await tar(["-czf", made, "-C", staging, HEAD, NOTES]);
    return made;
  });

/** What a project's archive says it is; null: it is none. */
export async function exportedProject(path: string): Promise<ExportedProject | null> {
  try {
    const x = JSON.parse((await firstFile(path, HEAD)) ?? "null") as ExportedProject | null;
    return x?.format === FORMAT && (x.id === OWNER || /^p-[a-z0-9]{1,40}$/.test(x.id)) && typeof x.name === "string" ? x : null;
  } catch {
    return null;
  }
}

/** All of it, read by way of a directory of its own under `under`. */
export async function readProject(path: string, under: string): Promise<KeptProject> {
  const of = await exportedProject(path);
  mkdirSync(under, { recursive: true, mode: 0o700 });
  const dir = mkdtempSync(join(under, ".restoring-"));
  try {
    await tar(["-xzf", path, "-C", dir, NOTES]);
    const p = JSON.parse(readFileSync(join(dir, NOTES), "utf8")) as KeptProject;
    if (p.id !== of?.id || !Array.isArray(p.agents) || !Array.isArray(p.revisions) || !Array.isArray(p.lines)) throw new Error("not what it says it is");
    return p;
  } catch (e) {
    throw new Refused("invalid", `it is damaged: ${e instanceof Error ? e.message : String(e)}`, "backup");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
