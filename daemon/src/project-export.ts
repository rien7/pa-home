// A project as one archive, made before another version of it takes its place:
// `project.json` (which it is, first so a list need not read further) and
// `notes.json` (all of it, with every version of its notes). It is among the
// agents' exports, and goes with them when it is old.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { firstFile, stamp, tar, whole } from "./archive.ts";
import { OWNER } from "./project-ids.ts";
import { type KeptMounts, onProject } from "./mounts.ts";
import { type KeptProject, type KeptProjects, type KeptRest, madeId, OWNERS } from "./projects.ts";
import { Refused } from "./refused.ts";
import { keptTodos } from "./todos.ts";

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
    return x?.format === FORMAT && (x.id === OWNER || madeId(x.id)) && typeof x.name === "string" ? x : null;
  } catch {
    return null;
  }
}

/** What a project of an archive has beside its notes, looked through. Throws when that is not all there. */
export function keptRest(x: KeptRest): KeptRest {
  if (!Array.isArray(x?.mounts)) throw new Error("it does not say what hangs on it");
  const mounts = x.mounts.flatMap((given): KeptMounts => {
    const m = onProject(given);
    const { own } = given;
    const said = { ...(typeof given.on === "boolean" ? { on: given.on } : {}), ...(typeof given.private === "boolean" ? { private: given.private } : {}), ...(own && Array.isArray(own.names) && own.names.every((n) => typeof n === "string") && typeof own.sealed === "string" ? { own: { names: own.names, sealed: own.sealed } } : {}) };
    return m && Object.keys(said).length ? [{ ...m, ...said }] : [];
  });
  return { mounts, todos: keptTodos(x.todos) };
}

/** Those in `projects.json` of a backup of everything, with what is about the owner first. None is taken when one is not what it should be. */
export function projectsIn(json: string): KeptProject[] {
  try {
    const { owner, projects } = JSON.parse(json) as KeptProjects;
    if (projects.some((p) => !madeId(p.id))) throw new Error("a project has an id that is none");
    return [{ ...owner, ...OWNERS }, ...projects].map((p) => ({ ...p, ...keptRest(p) }));
  } catch (e) {
    throw new Refused("invalid", `its projects are damaged: ${e instanceof Error ? e.message : String(e)}`, "backup");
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
    return { ...p, ...keptRest(p) };
  } catch (e) {
    throw new Refused("invalid", `it is damaged: ${e instanceof Error ? e.message : String(e)}`, "backup");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
