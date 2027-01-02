// Stand-ins for MCP servers: one over HTTP on this machine, which may want a
// sign-in, and one that is a command. Each has a tool that reads and one that writes.

import { writeFileSync } from "node:fs";
import { join } from "node:path";

type Json = Record<string, any>;

const TOOLS = [
  { name: "look", description: "Look something up", inputSchema: { type: "object", properties: { q: { type: "string" } } }, annotations: { readOnlyHint: true } },
  { name: "add", title: "Add a line", description: "Add a line", inputSchema: { type: "object", properties: { line: { type: "string" } } }, annotations: { destructiveHint: false } },
];

export function fakeMcp() {
  const state = { calls: [] as { tool: string; auth: string | null; key: string | null }[], asked: [] as { path: string; method: string; key: string | null; cookie: string | null; signedIn: boolean; body: string }[], wantsLogin: false, registers: true, down: false, /** What it says of itself. */ about: undefined as string | undefined, /** What a call gives, instead of `did <tool>`. */ gives: undefined as string | undefined, tools: TOOLS as Json[], tokens: new Set<string>(), starts: 0 };
  let n = 0;
  const server = Bun.serve({
    port: 0,
    async fetch(req): Promise<Response> {
      const url = new URL(req.url);
      const base = url.origin;
      if (state.down) return new Response("down", { status: 503 });
      switch (url.pathname) {
        case "/.well-known/oauth-protected-resource":
        case "/.well-known/oauth-protected-resource/mcp":
          return Response.json({ resource: `${base}/mcp`, authorization_servers: [base] });
        case "/.well-known/oauth-authorization-server":
          return Response.json({ issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, ...(state.registers ? { registration_endpoint: `${base}/register` } : {}), response_types_supported: ["code"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"] });
        case "/register":
          return Response.json({ ...((await req.json()) as Json), client_id: "client-1" }, { status: 201 });
        case "/token": {
          const form = new URLSearchParams(await req.text());
          if (form.get("code") !== "good") return Response.json({ error: "invalid_grant" }, { status: 400 });
          const token = `synthetic-token-${++n}`;
          state.tokens.add(token);
          return Response.json({ access_token: token, token_type: "Bearer", expires_in: 3600 });
        }
      }
      if (url.pathname.startsWith("/api/")) {
        const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
        if (state.wantsLogin && !state.tokens.has(token)) return new Response("", { status: 401, headers: { "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` } });
        state.asked.push({ path: url.pathname + url.search, method: req.method, key: req.headers.get("x-key"), cookie: req.headers.get("cookie"), signedIn: state.tokens.has(token), body: await req.text() });
        if (url.pathname === "/api/away") return new Response(null, { status: 302, headers: { location: "https://example.com/" } });
        return Response.json({ lines: ["a"] }, { status: url.pathname === "/api/missing" ? 404 : 200, headers: { "set-cookie": "session=synthetic", etag: "v1" } });
      }
      if (url.pathname !== "/mcp") return new Response("", { status: 404 });
      const auth = req.headers.get("authorization");
      if (state.wantsLogin && !state.tokens.has((auth ?? "").replace(/^Bearer /, "")))
        return new Response("", { status: 401, headers: { "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` } });
      if (req.method !== "POST") return new Response("", { status: 405 });
      const m = (await req.json()) as Json;
      if (m.id === undefined) return new Response(null, { status: 202 });
      if (m.method === "initialize") state.starts++;
      if (m.method === "tools/call") state.calls.push({ tool: m.params.name, auth, key: req.headers.get("x-key") });
      return Response.json(answer(m, state.about, state.tools, state.gives));
    },
  });
  return { url: `http://localhost:${server.port}/mcp`, state, close: () => server.stop(true) };
}

const answer = (m: Json, about?: string, tools: Json[] = TOOLS, gives?: string): Json => ({
  jsonrpc: "2.0",
  id: m.id,
  ...(m.method === "initialize"
    ? { result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "stand-in", version: "1" }, ...(about ? { instructions: about } : {}) } }
    : m.method === "tools/list"
      ? { result: { tools } }
      : m.method === "tools/call"
        ? { result: { content: [{ type: "text", text: gives ?? `did ${m.params.name}` }] } }
        : { error: { code: -32601, message: "no such method" } }),
});

/** A server that is a command: `bun <the file> [slow|broken]`. Its `KEY` has to be there. */
export function commandServer(dir: string): string {
  const path = join(dir, "server with space.ts");
  writeFileSync(
    path,
    `const TOOLS = ${JSON.stringify(TOOLS)};
const answer = ${answer.toString()};
const how = process.argv[2];
if (how === "broken") { console.error("cannot open the ledger with key " + process.env.KEY); process.exit(3); }
if (how === "slow") await Bun.sleep(900);
if (!process.env.KEY) { console.error("KEY is not set"); process.exit(2); }
for await (const line of console) if (line.trim()) { const m = JSON.parse(line); if (m.id !== undefined) console.log(JSON.stringify(answer(m))); }
`,
  );
  return path;
}
