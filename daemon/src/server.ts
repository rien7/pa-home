// The desk over HTTP and a WebSocket, on 127.0.0.1 only, and only for who has
// the token (`Authorization: Bearer <token>`, the WebSocket's handshake too):
// any program or web page on this machine can reach the port.
//   GET  /hello                          → Hello
//   GET  /snapshot                       → Snapshot
//   GET  /events (WebSocket)             → ServerEvent, the current one first
//   POST /command  (Command)             → CommandResult
//   GET  /history?agent=&stream=&limit=&before=  → Message[] (the newest, or those before seq `before`)
//   GET  /memory?project=                → MemoryView
//   GET  /install-plan?runtime=&line=    → InstallPlanView
//   GET  /diagnostics                    → DiagnosticsView
//   GET  /models?runtime=&cwd=           → ModelsView
//   GET  /archive?path=&from=            → a piece of it, `x-size` all of it
//   GET  /attachment?agent=&stream=&seq=&index=&from= → a piece of a file a message came with, `x-size` all of it
//   GET  /search?agent=&stream=&q=&limit= → Message[] with those words, newest first
//   POST /archive?size=&from=&id=        (a piece) → ArchiveTaken
//   POST /file?agent=&size=&from=&id=&name=&type= (a piece) → FileTaken
//   GET  /extensions                     → SourceView[]
//   GET  /extension?source=&id=&host=    → the package's bytes (host: the app it is for; none: pa-home)
//   GET  /trust?agent=&package=&name=[&project=] → TrustView
//   GET  /options?agent=&package=&setting=[&values=] → SettingOptions (`values`: JSON, picks not saved yet)
//   POST /plugins/<agent>/<plugin>/<part>/fetch (FetchAsk) → what that part's server answers
// One path takes no token: a browser is sent back to it from a sign-in the owner
// began in the app, and only an address that names that sign-in does anything.
//   GET  /signed-in?state=&code=         → a page that says how it went

import { createHash, timingSafeEqual } from "node:crypto";
import type { ServerWebSocket } from "bun";
import { ARCHIVE_PIECE, type ArchiveTaken, type Command, FILE_PIECE, type FileTaken, type FetchAsk, type FetchRefused, type Hello, OLDEST_APP, type PackageRefused, type Pair, PROTOCOL, type ServerEvent } from "../../protocol/src/index.ts";
import type { Desk } from "./desk.ts";
import { Refused } from "./refused.ts";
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

/** Most a request for a plugin's server may be. */
const MAX_ASKED = 8 * 1024 * 1024;
const REFUSED: Record<FetchRefused["reason"], number> = { invalid: 400, elsewhere: 403, not_found: 404, not_running: 409, needs_login: 409, unsettled: 503, too_large: 413, unreachable: 502 };
const refused = (r: FetchRefused) => json(r, REFUSED[r.reason]);
const NO_PACKAGE: Record<PackageRefused["reason"], number> = { not_found: 404, invalid: 502, too_large: 413, unreachable: 502, damaged: 502, other: 502 };
const named = (t: string) => {
  try {
    return decodeURIComponent(t);
  } catch {
    return "";
  }
};

const digest = (t: string) => createHash("sha256").update(t).digest();

export interface ServeOptions {
  port: number;
  /** What every call must carry. */
  token: string;
}

/** What the owner picked and has not saved: names and their values, nothing else. */
function picksOf(said: string | null): Record<string, string> | undefined {
  if (!said || said.length > 8192) return undefined;
  try {
    const v = JSON.parse(said) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string" && e[1].length <= 1000));
  } catch {
    return undefined;
  }
}

export function serveDesk(desk: Desk, runtimes: Pick<Runtimes, "plan" | "models">, { port, token }: ServeOptions): { url: string; stop(): void; /** Whether the app on this machine follows it now. */ appOpen(): boolean } {
  if (!token) throw new Error("the local API needs a token");
  const expected = digest(`Bearer ${token}`);
  /** `own`: the app on this machine; a number: another device; null: nobody. */
  const who = (req: Request): "own" | number | null => {
    const said = req.headers.get("authorization") ?? "";
    if (timingSafeEqual(digest(said), expected)) return "own";
    return said.startsWith("Bearer ") ? desk.who(said.slice(7)) : null;
  };
  type Data = { who: "own" | number };
  const sockets = new Set<ServerWebSocket<Data>>();
  const off = desk.on((snapshot) => {
    const msg = JSON.stringify({ kind: "snapshot", snapshot } satisfies ServerEvent);
    const known = new Set(snapshot.devices.map((d) => d.id));
    for (const ws of sockets)
      // Shut out: it hears no more.
      if (ws.data.who !== "own" && !known.has(ws.data.who)) ws.close(1008, "shut out");
      else ws.send(msg);
  });
  const server = Bun.serve<Data>({
    hostname: "127.0.0.1",
    port,
    async fetch(req, srv) {
      const url = new URL(req.url);
      if (url.pathname === SIGNED_IN && req.method === "GET") {
        const r = await desk.signedIn(req.url);
        return r ? page(r.say, r.ok ? 200 : 400) : json({ error: "no such sign-in" }, 404);
      }
      if (url.pathname === "/pair" && req.method === "POST") {
        // A web page may send plain text here, but not this, and has an origin.
        if (req.headers.has("origin") || !req.headers.get("content-type")?.startsWith("application/json")) return json({ error: "not from a page" }, 403);
        const body = (await req.json().catch(() => null)) as Partial<Pair> | null;
        return json(await desk.pair(String(body?.code ?? ""), String(body?.name ?? "")));
      }
      const from = who(req);
      if (from === null) return json({ error: "unauthorized" }, 401);
      if (url.pathname === "/hello" && req.method === "GET") return json({ protocol: PROTOCOL, oldest: OLDEST_APP } satisfies Hello);
      if (url.pathname === "/events") return srv.upgrade(req, { data: { who: from } }) ? undefined : json({ error: "websocket expected" }, 400);
      if (url.pathname === "/snapshot" && req.method === "GET") return json(await desk.snapshot());
      if (url.pathname === "/command" && req.method === "POST") {
        // An archive of much takes longer than a connection may be idle.
        srv.timeout(req, 0);
        const body = (await req.json().catch(() => null)) as Command | null;
        if (!body || typeof body !== "object" || !("kind" in body)) return json({ ok: false, error: "bad command" }, 400);
        return json(await desk.command(body, from === "own" ? null : from));
      }
      const to = req.method === "POST" && /^\/plugins\/([^/]+)\/([^/]+)\/([^/]+)\/fetch$/.exec(url.pathname);
      if (to) {
        srv.timeout(req, 0);
        const [agent, plugin, part] = to.slice(1).map(named) as [string, string, string];
        if (Number(req.headers.get("content-length") ?? 0) > MAX_ASKED) return refused({ reason: "too_large", error: `more than ${MAX_ASKED >> 20} MB` });
        const ask = (await req.json().catch(() => null)) as FetchAsk | null;
        const r = ask ? await desk.fetch({ agent, plugin, part }, ask, req.signal) : { reason: "invalid" as const, error: "not a request" };
        // As data, whatever it is: a server's page is never one of ours.
        return "reason" in r ? refused(r) : new Response(r.body, { headers: { "content-type": "application/octet-stream", "x-content-type-options": "nosniff", "x-plugin-status": String(r.status), "x-plugin-headers": encodeURIComponent(JSON.stringify(r.headers)) } });
      }
      if (url.pathname === "/archive" && req.method === "POST") {
        srv.timeout(req, 0);
        const q = (name: string) => url.searchParams.get(name);
        if (Number(req.headers.get("content-length") ?? 0) > ARCHIVE_PIECE) return json({ ok: false, error: "too much at once" } satisfies ArchiveTaken, 413);
        try {
          const id = q("id");
          return json({ ok: true, ...(await desk.take({ ...(id ? { id } : {}), from: Number(q("from") ?? 0), size: Number(q("size") ?? 0), bytes: new Uint8Array(await req.arrayBuffer()) })) } satisfies ArchiveTaken);
        } catch (e) {
          return json({ ok: false, error: scrubText(e) } satisfies ArchiveTaken, 400);
        }
      }
      if (url.pathname === "/file" && req.method === "POST") {
        srv.timeout(req, 0);
        const q = (name: string) => url.searchParams.get(name) ?? undefined;
        if (Number(req.headers.get("content-length") ?? 0) > FILE_PIECE) return json({ ok: false, error: "too much at once", code: "too_much" } satisfies FileTaken, 413);
        try {
          const id = q("id");
          const piece = { ...(id ? { id } : {}), ...(q("name") ? { name: q("name") } : {}), ...(q("type") ? { type: q("type") } : {}), from: Number(q("from") ?? 0), size: Number(q("size") ?? 0), bytes: new Uint8Array(await req.arrayBuffer()) };
          return json({ ok: true, ...(await desk.takeFile(q("agent") ?? "", piece)) } satisfies FileTaken);
        } catch (e) {
          return json({ ok: false, error: scrubText(e), ...(e instanceof Refused ? { code: e.code } : {}) } satisfies FileTaken, 400);
        }
      }
      if (req.method === "GET") {
        const q = (name: string) => url.searchParams.get(name) ?? "";
        try {
          switch (url.pathname) {
            case "/history": {
              const before = Number(q("before"));
              return json(await desk.history(q("agent"), q("stream"), Math.min(200, Math.max(1, Number(q("limit") || 50))), Number.isInteger(before) && before > 0 ? before : undefined));
            }
            case "/search":
              return json(await desk.search(q("agent"), q("stream"), q("q").slice(0, 200), Math.min(100, Math.max(1, Number(q("limit") || 30)))));
            case "/attachment": {
              const [seq, index, from] = [Number(q("seq")), Number(q("index")), Number(q("from") || 0)];
              if (![seq, index, from].every((n) => Number.isSafeInteger(n) && n >= 0)) return json({ error: "bad piece" }, 400);
              const { bytes, size } = await desk.attachment(q("agent"), q("stream"), seq, index, from);
              return new Response(bytes, { headers: { "content-type": "application/octet-stream", "x-content-type-options": "nosniff", "x-size": String(size) } });
            }
            case "/memory":
              return json(await desk.memory(q("project")));
            case "/backups":
              return json(await desk.backups());
            case "/backup":
              return json(await desk.backup(q("path")));
            case "/archive": {
              const { bytes, size } = await desk.piece(q("path"), Math.max(0, Number(q("from") || 0)));
              return new Response(bytes, { headers: { "content-type": "application/octet-stream", "x-content-type-options": "nosniff", "x-size": String(size) } });
            }
            case "/extensions":
              srv.timeout(req, 0);
              return json(await desk.extensions(req.signal));
            case "/extension": {
              srv.timeout(req, 0);
              const r = await desk.extension(q("source"), q("id"), req.signal, q("host") || undefined);
              return "reason" in r ? json(r, NO_PACKAGE[r.reason]) : new Response(r, { headers: { "content-type": "application/octet-stream", "x-content-type-options": "nosniff" } });
            }
            case "/actions":
              return json(await desk.actions());
            case "/diagnostics":
              return json(await desk.diagnostics());
            case "/trust":
              return json(await desk.trust(q("agent"), q("package"), { name: q("name"), ...(q("project") ? { project: q("project") } : {}) }));
            case "/options":
              return json(await desk.options(q("agent"), q("package"), q("setting"), req.signal, picksOf(url.searchParams.get("values"))));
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
    appOpen: () => [...sockets].some((ws) => ws.data.who === "own"),
    stop() {
      off();
      server.stop(true);
    },
  };
}
