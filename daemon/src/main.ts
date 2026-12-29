// pa-home daemon: runs the agents a config names and serves the desk.
//
//   bun daemon/src/main.ts [--config pa.config.json] [--demo] [--port 4319]
//
// `--demo` runs every agent on the scripted demo runtime, in memory.

import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { defaultRuntimes, type Runtime } from "@botiverse/oar";
import { serveMcpTools } from "@botiverse/oar/mcp";
import { type HostedAgent, hostAgent } from "./agent.ts";
import { type Config, readConfig } from "./config.ts";
import { demoRuntime, demoTools } from "./demo.ts";
import { createDesk, type DeskAgent } from "./desk.ts";
import { apiToken, homeDir, writeEndpoint } from "./home.ts";
import { serveDesk } from "./server.ts";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : (args[i + 1] ?? "");
};
const demo = args.includes("--demo");
const config: Config = await readConfig(flag("--config"), demo);
const port = Number(flag("--port") ?? config.port ?? 4319);
const home = (p: string) => (p.startsWith("~/") ? join(homedir(), p.slice(2)) : resolve(p));
const dataDir = home(config.dataDir ?? "~/.pa-home");

async function start(spec: Config["agents"][number]): Promise<DeskAgent> {
  const card = { id: spec.id, name: spec.name, host: spec.host ?? "这台电脑", tone: spec.tone ?? "blue" };
  try {
    let hosted: HostedAgent | null = null;
    const scripted = demo || spec.runtime === "demo";
    const runtime: Runtime = scripted ? demoRuntime(() => hosted) : defaultRuntimes.require(spec.runtime);
    const installation = await runtime.installation?.();
    if (installation?.kind !== "available" && installation?.kind !== undefined) throw new Error(`${spec.runtime}: ${installation.kind}`);
    const dir = join(dataDir, spec.id);
    const cwd = spec.cwd ? home(spec.cwd) : join(dir, "work");
    mkdirSync(cwd, { recursive: true });
    const db = demo ? undefined : new Database(join(dir, "agent.db"));
    hosted = await hostAgent({
      id: spec.id,
      name: spec.name,
      owner: config.owner,
      runtime,
      installation: installation as never,
      sessionOptions: (conversation) => ({ cwd, ...(spec.model ? { model: spec.model } : {}), env: { CONVERSATION: conversation } }),
      ...(db ? { db } : {}),
      ...(demo ? {} : { serve: serveMcpTools }),
      ...(spec.maxWorkers ? { maxWorkers: spec.maxWorkers } : {}),
      ...(scripted ? demoTools() : {}),
    });
    await hosted.start();
    return { card, hosted };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error(`[${spec.id}] did not start: ${error}`);
    return { card, hosted: null, error };
  }
}

mkdirSync(dataDir, { recursive: true });
for (const a of config.agents) mkdirSync(join(dataDir, a.id), { recursive: true });
const agents = await Promise.all(config.agents.map(start));
const desk = createDesk({ owner: config.owner, agents });
const daemonHome = homeDir();
const served = serveDesk(desk, { port, token: apiToken(daemonHome) });
const forget = demo ? () => {} : writeEndpoint(daemonHome, served.url);
console.log(`pa-home daemon on ${served.url}${demo ? " (demo)" : ""}: ${agents.map((a) => `${a.card.id}${a.hosted ? "" : " (down)"}`).join(", ")}`);

const stop = async () => {
  forget();
  served.stop();
  await desk.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
