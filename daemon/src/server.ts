// The desk over HTTP and a WebSocket, on 127.0.0.1 only, and only for who has
// the token (`Authorization: Bearer <token>`, the WebSocket's handshake too):
// any program or web page on this machine can reach the port.
//   GET  /hello                          → Hello
//   GET  /snapshot                       → Snapshot
//   GET  /events (WebSocket)             → ServerEvent, the current one first
//   POST /command  (Command)             → CommandResult
//   GET  /history?agent=&stream=&limit=  → Message[]
//   GET  /memory?agent=                  → MemoryView

import { createHash, timingSafeEqual } from "node:crypto";
import type { ServerWebSocket } from "bun";
import { type Command, type Hello, PROTOCOL, type ServerEvent } from "../../protocol/src/index.ts";
import type { Desk } from "./desk.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const digest = (t: string) => createHash("sha256").update(t).digest();

export interface ServeOptions {
  port: number;
  /** What every call must carry. */
  token: string;
}

export function serveDesk(desk: Desk, { port, token }: ServeOptions): { url: string; stop(): void } {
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
      if (url.pathname === "/history" && req.method === "GET") {
        const agent = url.searchParams.get("agent") ?? "";
        const stream = url.searchParams.get("stream") ?? "";
        const limit = Number(url.searchParams.get("limit") ?? 50);
        try {
          return json(await desk.history(agent, stream, Math.min(200, Math.max(1, limit))));
        } catch (e) {
          return json({ error: e instanceof Error ? e.message : String(e) }, 404);
        }
      }
      if (url.pathname === "/memory" && req.method === "GET") {
        try {
          return json(await desk.memory(url.searchParams.get("agent") ?? ""));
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
