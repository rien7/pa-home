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
//   GET  /models?runtime=&cwd=           → ModelsView

import { createHash, timingSafeEqual } from "node:crypto";
import type { ServerWebSocket } from "bun";
import { type Command, type Hello, PROTOCOL, type ServerEvent } from "../../protocol/src/index.ts";
import type { Desk } from "./desk.ts";
import { expand } from "./home.ts";
import type { Runtimes } from "./runtimes.ts";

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
      if (!allowed(req)) return json({ error: "unauthorized" }, 401);
      const url = new URL(req.url);
      if (url.pathname === "/hello" && req.method === "GET") return json({ protocol: PROTOCOL } satisfies Hello);
      if (url.pathname === "/events") return srv.upgrade(req) ? undefined : json({ error: "websocket expected" }, 400);
      if (url.pathname === "/snapshot" && req.method === "GET") return json(await desk.snapshot());
      if (url.pathname === "/command" && req.method === "POST") {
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
            case "/install-plan":
              return json(await runtimes.plan(q("runtime"), q("line") || undefined));
            case "/models":
              return json(await runtimes.models(q("runtime"), q("cwd") ? expand(q("cwd")) : undefined));
          }
        } catch (e) {
          return json({ error: e instanceof Error ? e.message : String(e) }, 404);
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
