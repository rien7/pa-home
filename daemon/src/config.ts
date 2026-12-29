// pa.config.json: how agents were set up before the daemon kept them itself.
// One that is there is imported once (`importConfig`), then never read again.
//
// {
//   "owner": { "id": "owner", "name": "…" },
//   "port": 4319,
//   "dataDir": "~/.pa-home",
//   "agents": [
//     { "id": "work", "name": "…", "tone": "blue", "runtime": "claude", "model": "…", "cwd": "~/…" }
//   ]
// }
//
// `runtime` is an oar runtime id (claude, codex, …) or `demo`.

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Tone } from "../../protocol/src/index.ts";
import { expand } from "./home.ts";
import type { Store } from "./store.ts";

export interface ConfigAgent {
  id: string;
  name: string;
  host?: string;
  tone?: Tone;
  runtime: string;
  model?: string;
  cwd?: string;
  maxWorkers?: number;
}

export interface Config {
  owner: { id: string; name?: string };
  port?: number;
  dataDir?: string;
  agents: ConfigAgent[];
}

const TONES = new Set(["green", "blue", "violet"]);
const ID = /^[a-z][a-z0-9-]{0,31}$/;

export function parseConfig(raw: unknown): Config {
  const c = raw as Config;
  if (!c || typeof c !== "object") throw new Error("config: not an object");
  if (!c.owner?.id) throw new Error("config: owner.id is required");
  if (!Array.isArray(c.agents) || !c.agents.length) throw new Error("config: agents is empty");
  const seen = new Set<string>();
  for (const a of c.agents) {
    if (!ID.test(a.id ?? "")) throw new Error(`config: agent id ${JSON.stringify(a.id)} must be lowercase letters, digits, dashes`);
    if (seen.has(a.id)) throw new Error(`config: agent ${a.id} twice`);
    seen.add(a.id);
    if (!a.name) throw new Error(`config: agent ${a.id} has no name`);
    if (!a.runtime) throw new Error(`config: agent ${a.id} has no runtime`);
    if (a.tone && !TONES.has(a.tone)) throw new Error(`config: agent ${a.id} tone must be green, blue or violet`);
  }
  return c;
}

/** Where a config may be, the first that is there: named, beside the daemon, or in its directory. */
export function findConfig(home: string, named?: string): string | null {
  if (named) return resolve(named);
  return [resolve("pa.config.json"), join(home, "pa.config.json")].find((p) => existsSync(p)) ?? null;
}

/**
 * Takes a config file's owner, port and agents into the store, once: from then
 * on the store is what counts, and the file is not read again. Agents keep
 * their data where the config had it. Returns the ids taken, or null when a
 * config was taken before.
 */
export function importConfig(store: Store, path: string, home: string, now = Date.now()): string[] | null {
  if (store.get("imported")) return null;
  const config = parseConfig(JSON.parse(readFileSync(path, "utf8")));
  const data = config.dataDir ? expand(config.dataDir) : home;
  const fresh = config.agents.filter((a) => !store.agent(a.id));
  store.tx(() => {
    if (!store.agents().length) store.setOwner(config.owner);
    if (config.port) store.set("port", String(config.port));
    for (const [i, a] of fresh.entries())
      store.add({
        id: a.id,
        name: a.name,
        tone: a.tone ?? "blue",
        host: a.host ?? "",
        runtime: a.runtime,
        ...(a.model ? { model: a.model } : {}),
        ...(a.cwd ? { cwd: a.cwd } : {}),
        ...(a.maxWorkers ? { maxWorkers: a.maxWorkers } : {}),
        dir: join(data, a.id),
        paused: false,
        createdAt: now + i,
      });
    store.set("imported", JSON.stringify({ path, at: now }));
  });
  return fresh.map((a) => a.id);
}
