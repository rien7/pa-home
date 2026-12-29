// pa-home daemon: hosts the owner's agents and serves the desk to the app.
//
//   bun daemon/src/main.ts [--home ~/.pa-home] [--port 4319] [--config pa.config.json]
//   bun daemon/src/main.ts --demo [--port 4319]
//
// The agents are in `<home>/host.db`, made and changed from the app. A
// `pa.config.json` from before that is imported the first time. `--demo` runs
// two agents on a scripted runtime, on data of their own that goes when it
// stops.

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultRuntimes } from "@botiverse/oar";
import { serveMcpTools } from "@botiverse/oar/mcp";
import { findConfig, importConfig } from "./config.ts";
import { demoRuntime, demoTools, seedDemo } from "./demo.ts";
import { createDesk } from "./desk.ts";
import { apiToken, homeDir, writeEndpoint } from "./home.ts";
import { createHost } from "./host.ts";
import { checkRuntime, createRuntimes } from "./runtimes.ts";
import { serveDesk } from "./server.ts";
import { openStore } from "./store.ts";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : (args[i + 1] ?? "");
};
const demo = args.includes("--demo");

const home = homeDir(flag("--home"));
const token = apiToken(home);
// The demo shares the token, so the app finds it, and nothing else.
const data = demo ? mkdtempSync(join(tmpdir(), "pa-home-demo-")) : home;
const store = openStore(join(data, "host.db"));
if (demo) seedDemo(store, data);
else {
  const config = findConfig(home, flag("--config"));
  const taken = config ? importConfig(store, config, home) : null;
  if (taken) console.log(`imported ${config}: ${taken.join(", ") || "nothing new"}; it is not read again`);
}

const host = createHost({
  store,
  home: data,
  runtime: (id, agent) => (id === "demo" ? { runtime: demoRuntime(agent), extra: demoTools() } : { runtime: defaultRuntimes.get(id) }),
  ...(demo ? {} : { serve: serveMcpTools }),
  log: (line) => console.error(line),
});
mkdirSync(join(data, "agents"), { recursive: true, mode: 0o700 });
host.purge();
const purging = setInterval(() => host.purge(), 3_600_000);

// A runtime fixed outside the app (a terminal) is noticed while an agent waits for it.
const runtimes = createRuntimes({ list: demo ? [demoRuntime(() => null)] : defaultRuntimes.list(), onFixed: (id) => void host.retry(id) });
void runtimes.check();
const watching = setInterval(async () => {
  for (const id of host.waitingFor()) {
    const runtime = defaultRuntimes.get(id);
    if (!runtime || !(await checkRuntime(id, runtime).catch(() => null))?.ok) continue;
    await runtimes.check(id).catch(() => undefined);
    await host.retry(id);
  }
}, 60_000);

const desk = createDesk({ host, runtimes });
const port = Number(flag("--port") ?? store.get("port") ?? 4319);
const served = serveDesk(desk, runtimes, { port, token });
const forget = demo ? () => {} : writeEndpoint(home, served.url);
console.log(`pa-home daemon on ${served.url}${demo ? " (demo)" : ""}: ${host.agents().map((a) => a.row.id).join(", ") || "no agents yet"}`);

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  forget();
  clearInterval(purging);
  clearInterval(watching);
  served.stop();
  await desk.close();
  store.close();
  if (demo) rmSync(data, { recursive: true, force: true });
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
