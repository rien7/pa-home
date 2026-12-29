// The desk over HTTP and a WebSocket, on 127.0.0.1 only, and only for who has
// the token (`Authorization: Bearer <token>`, the WebSocket's handshake too):
// any program or web page on this machine can reach the port.
//   GET  /hello                          → Hello
//   GET  /snapshot                       → Snapshot
//   GET  /events (WebSocket)             → ServerEvent, the current one first
//   POST /command  (Command)             → CommandResult
//   GET  /history?agent=&stream=&limit=  → Message[]
//   GET  /memory?agent=                  → MemoryView
//   GET  /install-plan?runtime=&line=    → InstallPlanView
//   GET  /diagnostics                    → DiagnosticsView
//   GET  /models?runtime=&cwd=           → ModelsView
// One path takes no token: a browser is sent back to it from a sign-in the owner
// began in the app, and only an address that names that sign-in does anything.
//   GET  /signed-in?state=&code=         → a page that says how it went

import { createHash, timingSafeEqual } from "node:crypto";
import type { ServerWebSocket } from "bun";
import { type Command, type Hello, PROTOCOL, type ServerEvent } from "../../protocol/src/index.ts";
import type { Desk } from "./desk.ts";
import { expand } from "./home.ts";
import type { Runtimes } from "./runtimes.ts";
import { scrubDeep, scrubText } from "./scrub.ts";

export const SIGNED_IN = "/signed-in";

const escaped = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (say: string, status: number) =>
  new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>pa-home</title><p style="font:16px system-ui;margin:20vh auto;max-width:24em;padding:0 16px;text-align:center">${escaped(say)}</p>`, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'", "referrer-policy": "no-referrer", "cache-control": "no-store" },
  });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const digest = (t: string) => createHash("sha256").update(t).digest();

export interface ServeOptions {
  port: number;
  /** What every call must carry. */
  token: string;
}

export function serveDesk(desk: Desk, runtimes: Pick<Runtimes, "plan" | "models">, { port, token }: ServeOptions): { url: string; stop(): void } {
  if (!token) throw new Error("the local API needs a token");
  const expected = digest(`Bearer ${token}`);
  const allowed = (req: Request) => timingSafeEqual(digest(req.headers.get("authorization") ?? ""), expected);
  const sockets = new Set<ServerWebSocket<unknown>>();
  const off = desk.on((snapshot) => {
    const msg = JSON.stringify({ kind: "snapshot", snapshot } satisfies ServerEvent);
    for (const ws of sockets) ws.send(msg);
  });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(req, srv) {
      const url = new URL(req.url);
      if (url.pathname === SIGNED_IN && req.method === "GET") {
        const r = await desk.signedIn(req.url);
        return r ? page(r.say, r.ok ? 200 : 400) : json({ error: "no such sign-in" }, 404);
      }
      if (!allowed(req)) return json({ error: "unauthorized" }, 401);
      if (url.pathname === "/hello" && req.method === "GET") return json({ protocol: PROTOCOL } satisfies Hello);
      if (url.pathname === "/events") return srv.upgrade(req) ? undefined : json({ error: "websocket expected" }, 400);
      if (url.pathname === "/snapshot" && req.method === "GET") return json(await desk.snapshot());
      if (url.pathname === "/command" && req.method === "POST") {
        // An archive of much takes longer than a connection may be idle.
        srv.timeout(req, 0);
        const body = (await req.json().catch(() => null)) as Command | null;
        if (!body || typeof body !== "object" || !("kind" in body)) return json({ ok: false, error: "bad command" }, 400);
        return json(await desk.command(body));
      }
      if (req.method === "GET") {
        const q = (name: string) => url.searchParams.get(name) ?? "";
        try {
          switch (url.pathname) {
            case "/history":
              return json(await desk.history(q("agent"), q("stream"), Math.min(200, Math.max(1, Number(q("limit") || 50)))));
            case "/memory":
              return json(await desk.memory(q("agent")));
            case "/backups":
              return json(await desk.backups());
            case "/backup":
              return json(await desk.backup(q("path")));
            case "/actions":
              return json(await desk.actions());
            case "/diagnostics":
              return json(await desk.diagnostics());
            case "/install-plan":
              return json(scrubDeep(await runtimes.plan(q("runtime"), q("line") || undefined)));
            case "/models":
              return json(scrubDeep(await runtimes.models(q("runtime"), q("cwd") ? expand(q("cwd")) : undefined)));
          }
        } catch (e) {
          return json({ error: scrubText(e) }, 404);
        }
      }
      return json({ error: "not found" }, 404);
    },
    websocket: {
      async open(ws) {
        sockets.add(ws);
        ws.send(JSON.stringify({ kind: "snapshot", snapshot: await desk.snapshot() } satisfies ServerEvent));
      },
      close(ws) {
        sockets.delete(ws);
      },
      message() {},
    },
  });
  return {
    url: `http://127.0.0.1:${server.port}`,
    stop() {
      off();
      server.stop(true);
    },
  };
}
