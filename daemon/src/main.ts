// pa-home daemon: hosts the owner's agents and serves the desk to the app.
//
//   bun daemon/src/main.ts [--home ~/.pa-home] [--port 4319] [--config pa.config.json]
//   bun daemon/src/main.ts --demo [--port 4319]
//   bun daemon/src/main.ts start | stop | restart | status | pair | service install | service uninstall
//   bun daemon/src/main.ts mcp-bridge <url>    (started by a runtime: the agent's tools over stdio)
//
// The agents are in `<home>/host.db`, made and changed from the app. A
// `pa.config.json` from before that is imported the first time. `--demo` runs
// two agents on a scripted runtime, on data of their own that goes when it
// stops.

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultRuntimes } from "@botiverse/oar";
import { serveMcpTools } from "@botiverse/oar/mcp";
import { runMcpBridge } from "@rien7/agent/oar";
import { createBackups } from "./backups.ts";
import { cli, settleDaemon, USAGE } from "./cli.ts";
import { findConfig, importConfig } from "./config.ts";
import { demoRuntime, demoTools, seedDemo } from "./demo.ts";
import { createDevices } from "./devices.ts";
import { createDesk } from "./desk.ts";
import { apiToken, homeDir, sealingKey, writeEndpoint } from "./home.ts";
import { createHost } from "./host.ts";
import { bridgeCommand, holdHome, joinPath, runningDaemon, shellPath, writeLaunch } from "./instance.ts";
import { openLog } from "./log.ts";
import { thisMachine } from "./machine.ts";
import { createPush } from "./push.ts";
import { createRelay } from "./relay.ts";
import { checkRuntime, createRuntimes } from "./runtimes.ts";
import { createSelfUpdate, installedApp } from "./self-update.ts";
import { serveDesk, SIGNED_IN } from "./server.ts";
import { managedBy } from "./service.ts";
import { openStore } from "./store.ts";

const args = process.argv.slice(2);
// A runtime that takes no MCP server with a credential starts this as the agent's tools: nothing else is done, and nothing else said on stdout.
if (args[0] === "mcp-bridge") {
  if (!args[1]) {
    console.error("usage: mcp-bridge <url>");
    process.exit(2);
  }
  await runMcpBridge({ url: args[1] });
  process.exit(0);
}
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : (args[i + 1] ?? "");
};
const demo = args.includes("--demo");

const words = args.filter((a, i) => !a.startsWith("--") && !(args[i - 1]?.startsWith("--") && args[i - 1] !== "--demo"));
if (args.includes("--help")) words.splice(0, words.length, "help");

const home = homeDir(flag("--home"));
if (words.length) {
  const code = await cli(words, { home, detach: true, ...(args.includes("--hub") ? { hub: flag("--hub") } : {}), ...(process.stdout.isTTY ? { waiting: console.log } : {}) });
  if (code === null) console.error(`unknown: ${words.join(" ")}\n\n${USAGE}`);
  process.exit(code ?? 2);
}

const log = demo ? (line: string) => console.log(line) : openLog(home);
// A runtime's process does not always go when its session is closed, and is then waited for, 10 s: with that a conversation is not opened anew, nor another in its place.
process.env.OAR_KILL_GRACE_MS ??= "1000";
if (!demo) {
  if (!holdHome(home)) {
    console.log(`another daemon runs on ${home}`);
    process.exit(0);
  }
  writeLaunch(home);
  const shell = await shellPath();
  if (shell === null) log(`the login shell (${process.env.SHELL ?? "none named"}) gave no PATH: runtimes are looked for on ${process.env.PATH ?? "no PATH"}`);
  process.env.PATH = joinPath(process.env.PATH, shell);
  // Said before it ends: a service has no terminal to say it on.
  process.on("uncaughtException", (e) => {
    log(`stopped by an error: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
    process.exit(1);
  });
  process.on("unhandledRejection", (e) => log(`not handled: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`));
}
const token = apiToken(home);
// The demo shares the token, so the app finds it, and nothing else.
const data = demo ? mkdtempSync(join(tmpdir(), "pa-home-demo-")) : home;
const store = openStore(join(data, "host.db"));
if (demo) seedDemo(store, data);
else {
  const config = findConfig(home, flag("--config"));
  const taken = config ? importConfig(store, config, home) : null;
  if (taken) log(`imported ${config}: ${taken.join(", ") || "nothing new"}; it is not read again`);
}

const host = createHost({
  store,
  home: data,
  runtime: (id, agent) => (id === "demo" ? { runtime: demoRuntime(agent), extra: demoTools() } : { runtime: defaultRuntimes.get(id) }),
  ...(demo ? {} : { serve: serveMcpTools, bridge: bridgeCommand() }),
  key: sealingKey(data),
  log,
});
mkdirSync(join(data, "agents"), { recursive: true, mode: 0o700 });
const backups = createBackups({ host, log });
const tidy = () => {
  host.purge();
  void backups.tick().catch((e) => log(`tidying: ${e instanceof Error ? e.message : String(e)}`));
};
host.purge();
// Not while everything comes up.
const firstTidy = setTimeout(tidy, 60_000);
const tidying = setInterval(tidy, 3_600_000);

// A runtime fixed outside the app (a terminal) is noticed while an agent waits for it.
const runtimes = createRuntimes({ list: demo ? [demoRuntime(() => null)] : defaultRuntimes.list(), onFixed: (id) => (void host.retry(id), readQuota()) });
void runtimes.check();
const watching = setInterval(async () => {
  for (const id of host.waitingFor()) {
    const runtime = defaultRuntimes.get(id);
    if (!runtime || !(await checkRuntime(id, runtime).catch(() => null))?.ok) continue;
    await runtimes.check(id).catch(() => undefined);
    await host.retry(id);
  }
}, 60_000);

// How much of the accounts' limits is used: also by what else the owner runs on them.
const readQuota = () => demo ? undefined : void runtimes.readQuota(host.runtimesInUse()).catch((e) => log(`limits: ${e instanceof Error ? e.message : String(e)}`));
const metering = demo ? undefined : setInterval(readQuota, 15 * 60_000);
if (!demo) readQuota();

const relay = createRelay({ home: data, log });
const push = createPush({ store: store.push, relay, log });
// Taken now: once an update is in, the program this runs from is another.
const installed = demo ? null : installedApp();
const updates = installed
  ? createSelfUpdate({
      installed,
      home: data,
      log,
      appOpen: () => served.appOpen(),
      async replace() {
        const on = await runningDaemon(home);
        if (on) await settleDaemon(home, on);
        // A service manager starts the new one; one that ends with an error, that is.
        if (managedBy()) return stop(75);
        spawn(installed.daemon, ["restart", "now", "--home", home], { detached: true, stdio: "ignore", cwd: home }).unref();
      },
    })
  : undefined;
const desk = createDesk({ host, runtimes, backups, devices: createDevices({ store: store.devices }), relay, push, ...(updates ? { updates } : {}), machine: thisMachine({ home: data, ...(demo ? { service: null } : {}) }), callback: () => `${served.url}${SIGNED_IN}` });
const given = flag("--port");
const serve = (port: number) => serveDesk(desk, runtimes, { port, token });
const listen = () => {
  try {
    return serve(Number(given ?? store.get("port") ?? 4319));
  } catch (e) {
    // Another program is there. The app reads where it is instead, so any port will do, unless one was asked for.
    if (given !== undefined || (e as { code?: string }).code !== "EADDRINUSE") throw e;
  }
  try {
    // Where it was before: another computer's tunnel ends there.
    return serve(Number(store.get("port_other") ?? 0));
  } catch {
    return serve(0);
  }
};
const served = listen();
if (given === undefined && !demo) store.set("port_other", new URL(served.url).port);
push.start(desk);
relay.start(desk, () => served.url);
const forget = demo ? () => {} : writeEndpoint(home, served.url);
log(`pa-home daemon on ${served.url}${demo ? " (demo)" : ""}: ${host.agents().map((a) => a.row.id).join(", ") || "no agents yet"}`);

/** Less than `stopDaemon` waits. */
const CLOSE_MS = 20_000;
let stopping = false;
const stop = async (code = 0) => {
  if (stopping) return;
  stopping = true;
  forget();
  clearTimeout(firstTidy);
  clearInterval(tidying);
  clearInterval(watching);
  clearInterval(metering);
  push.close();
  served.stop();
  // Bounded: whoever waits for this to end starts the next one, and what was cut off goes on there.
  await Promise.race([desk.close(), new Promise((r) => setTimeout(r, CLOSE_MS))]);
  store.close();
  log("stopped");
  if (demo) rmSync(data, { recursive: true, force: true });
  process.exit(code);
};
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
