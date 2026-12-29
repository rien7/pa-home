// pa.config.json: who the owner is and which agents run where.
//
// {
//   "owner": { "id": "owner", "name": "…" },
//   "port": 4319,
//   "dataDir": "~/.pa-desktop",
//   "agents": [
//     { "id": "work", "name": "…", "tone": "blue", "runtime": "claude", "model": "…", "cwd": "~/…" }
//   ]
// }
//
// `runtime` is an oar runtime id (claude, codex, …) or `demo`.

import { readFile } from "node:fs/promises";
import type { Tone } from "../../protocol/src/index.ts";

export interface AgentSpec {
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
  agents: AgentSpec[];
}

/** Two agents on the demo runtime, for `--demo` without a config. */
export const demoConfig: Config = {
  owner: { id: "owner", name: "我" },
  agents: [
    { id: "work", name: "工作 PA", host: "这台电脑", tone: "blue", runtime: "demo" },
    { id: "life", name: "生活 PA", host: "这台电脑", tone: "green", runtime: "demo" },
  ],
};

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

export async function readConfig(path: string | undefined, demo: boolean): Promise<Config> {
  if (!path && demo) return demoConfig;
  const text = await readFile(path ?? "pa.config.json", "utf8");
  return parseConfig(JSON.parse(text));
}
