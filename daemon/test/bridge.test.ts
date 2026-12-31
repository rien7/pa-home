// A runtime that takes no MCP server with a credential (as antigravity): the
// agent's tools reach it through this program's `mcp-bridge`, and without a
// bridge the agent says why it does not run.

import { afterEach, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { join } from "node:path";
import type { McpServer, SessionOptions } from "@botiverse/oar";
import { serveMcpTools } from "@botiverse/oar/mcp";
import { scriptedRuntime } from "@botiverse/oar/testing";
import type { Host } from "../src/host.ts";
import { bridgeCommand } from "../src/instance.ts";
import { makePlace, until } from "./place.ts";

const MAIN = join(import.meta.dir, "../src/main.ts");
const CREDENTIALS = "it keeps them in plain text";
let host: Host | null = null;
afterEach(async () => {
  await host?.close();
  host = null;
});

/** A scripted runtime that refuses entries with credentials, as oar does for one that declares it; `turn` gets each session's options. */
function refusing(turn: (options: SessionOptions) => Promise<void>) {
  const scripted = scriptedRuntime({
    id: "demo",
    turn: async (t) => {
      await turn(t.options);
      t.say("ok");
    },
  });
  return {
    ...scripted,
    refusedSessionOptions: { mcpServerCredentials: CREDENTIALS },
    sessionCapabilities: () => ({ mcpTransports: ["stdio", "http"] as const }),
    session: async (...of: Parameters<typeof scripted.session>) => {
      const credentialed = (of[1].mcpServers ?? []).some((m) => ("headers" in m && Object.keys(m.headers ?? {}).length > 0) || ("env" in m && Object.keys(m.env ?? {}).length > 0));
      if (credentialed) throw Object.assign(new Error(`mcpServers: ${CREDENTIALS}`), { name: "UnsupportedOptionError", option: "mcpServers" });
      return scripted.session(...of);
    },
  };
}

/** Speaks MCP to a stdio server as a runtime would: the tools it lists. */
async function toolsOver(entry: Extract<McpServer, { command: string }>, env: Record<string, string>): Promise<string[]> {
  const child = spawn(entry.command, [...(entry.args ?? [])], { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "inherit"] });
  const replies: { id?: number; result?: { tools?: { name: string }[] } }[] = [];
  let rest = "";
  child.stdout.on("data", (d: Buffer) => {
    rest += d.toString();
    for (let at = rest.indexOf("\n"); at >= 0; at = rest.indexOf("\n")) {
      replies.push(JSON.parse(rest.slice(0, at)));
      rest = rest.slice(at + 1);
    }
  });
  const say = (m: unknown) => child.stdin.write(`${JSON.stringify(m)}\n`);
  say({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  await until(() => replies.some((r) => r.id === 1), "initialized", 15_000);
  say({ jsonrpc: "2.0", method: "notifications/initialized" });
  say({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const listed = await until(() => replies.find((r) => r.id === 2), "listed", 15_000);
  child.stdin.end();
  await new Promise((r) => child.once("exit", r));
  return (listed.result?.tools ?? []).map((t) => t.name);
}

test("its tools go through this program's mcp-bridge: a stdio entry without env, the credential in the session's environment", async () => {
  const place = makePlace();
  place.add({ id: "work", name: "Work" });
  const seen: SessionOptions[] = [];
  host = place.host({
    runtime: () => ({ runtime: refusing(async (o) => void seen.push(o)) }),
    serve: serveMcpTools,
    bridge: { command: process.execPath, args: [MAIN, "mcp-bridge"] },
  });
  await host.idle();
  await until(() => host!.agents()[0]?.state === "running", "running");
  await host.agents()[0]!.hosted!.inbox.append("chat", { author: place.store.owner().id, body: { text: "hi" } }, { basis: null });
  const options = await until(() => seen[0], "a turn", 15_000);
  const entry = options.mcpServers?.find((m) => m.name === "agent");
  expect(entry && "command" in entry ? { command: entry.command, env: entry.env } : entry).toEqual({ command: process.execPath, env: undefined });
  const env = Object.fromEntries(Object.entries(options.env ?? {}).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  expect(env.AGENT_MCP_AUTHORIZATION).toStartWith("Bearer ");
  const tools = await toolsOver(entry as Extract<McpServer, { command: string }>, env);
  expect(tools.length).toBeGreaterThan(0);
  expect(tools).toContain("message_post");
}, 30_000);

test("without a bridge it does not run, and says the runtime refused it", async () => {
  const place = makePlace();
  place.add({ id: "work", name: "Work" });
  host = place.host({ runtime: () => ({ runtime: refusing(async () => {}) }), serve: serveMcpTools });
  await host.idle();
  const a = await until(() => host!.agents().find((x) => x.state === "error"), "refused");
  expect(a.problem).toMatchObject({ kind: "runtime_refused", detail: expect.stringContaining(CREDENTIALS) });
  // Not one the runtime's fixing would bring back.
  expect(host.waitingFor()).toEqual([]);
});

test("bridgeCommand: this program, then mcp-bridge", () => {
  expect(bridgeCommand(["/app/pa-homed"])).toEqual({ command: "/app/pa-homed", args: ["mcp-bridge"] });
  expect(bridgeCommand(["/bin/bun", "/src/main.ts"])).toEqual({ command: "/bin/bun", args: ["/src/main.ts", "mcp-bridge"] });
});
