// Joins a daemon and the apps that follow it, each of which dials out to here.
// What they say to each other is sealed before it comes and opened after it
// left: the relay sees who is connected, when and how much. It writes nothing
// down. Who holds its key may open channels; who knows a channel's number may
// knock there, and the daemon lets in or not.

import { createHash, timingSafeEqual } from "node:crypto";
import type { Server, ServerWebSocket } from "bun";
import { CHANNEL, CODE, codeBody, codeOf, frame, HEAD, KIND, MAX_MESSAGE, unframe } from "./frames.ts";

export interface RelayOptions {
  port: number;
  hostname?: string;
  /** What a daemon must carry. */
  key: string;
  /** A proxy in front says who calls (`X-Forwarded-For`). Without one anybody could. */
  proxied?: boolean;
  log?: (line: string) => void;
  now?: () => number;
  limits?: Partial<Limits>;
}

export interface Limits {
  daemons: number;
  /** Per daemon. */
  apps: number;
  /** Bytes that may wait for one app: the two sides keep to 1 MB by themselves. */
  waiting: number;
  /** Connections from one address in a minute. */
  perMinute: number;
}
const LIMITS: Limits = { daemons: 100, apps: 32, waiting: 4 * 1024 * 1024, perMinute: 120 };

export const MIN_KEY = 32;
const MINUTE = 60_000;

type Data = { role: "daemon"; channel: string; ok: boolean; apps: Map<number, Socket>; next: number } | { role: "app"; channel: string; ok: boolean; conn: number; daemon: Socket | null };
type Socket = ServerWebSocket<Data>;
type DaemonData = Extract<Data, { role: "daemon" }>;

const digest = (t: string) => createHash("sha256").update(t).digest();

export function serveRelay(o: RelayOptions): { url: string; stop(): Promise<void> } {
  if (o.key.length < MIN_KEY) throw new Error(`the relay's key is ${MIN_KEY} characters or more`);
  const limits = { ...LIMITS, ...o.limits };
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  const expected = digest(`Bearer ${o.key}`);
  const daemons = new Map<string, Socket>();
  /** A channel's number lets one knock: not whole in a log. */
  const short = (channel: string) => channel.slice(0, 6);

  let since = now();
  const calls = new Map<string, number>();
  const tooOften = (req: Request, server: Server<Data>) => {
    if (now() - since >= MINUTE) {
      calls.clear();
      since = now();
    }
    const from = (o.proxied && req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim()) || server.requestIP(req)?.address || "";
    const n = (calls.get(from) ?? 0) + 1;
    calls.set(from, n);
    return n > limits.perMinute;
  };

  const appsOf = (daemon: Socket) => (daemon.data as DaemonData).apps;

  const joined = (ws: Socket) => {
    const d = ws.data;
    // Taken first and closed then: a refused handshake does not say why to every client.
    if (!d.ok) return ws.close(d.role === "daemon" ? CODE.key : CODE.busy);
    if (d.role === "daemon") {
      const before = daemons.get(d.channel);
      if (!before && daemons.size >= limits.daemons) return ws.close(CODE.busy);
      daemons.set(d.channel, ws);
      if (before) {
        // It came back before its old connection was known to be dead, or there are two of it.
        for (const app of appsOf(before).values()) app.close(CODE.away);
        before.close(CODE.replaced);
      }
      return log(`${short(d.channel)}: open`);
    }
    const daemon = daemons.get(d.channel);
    if (!daemon) return ws.close(CODE.away);
    const to = daemon.data as DaemonData;
    if (to.apps.size >= limits.apps) return ws.close(CODE.busy);
    d.daemon = daemon;
    d.conn = to.next;
    to.next = to.next === 0xffff_ffff ? 1 : to.next + 1;
    to.apps.set(d.conn, ws);
    daemon.sendBinary(frame(KIND.open, d.conn));
  };

  const said = (ws: Socket, message: string | Buffer) => {
    const d = ws.data;
    if (typeof message === "string") return ws.close(1003);
    if (d.role === "app") {
      if (!d.daemon) return;
      // Nothing it holds back: what cannot be passed on ends the connection.
      if (d.daemon.getBufferedAmount() > limits.waiting * 4 || !d.daemon.sendBinary(frame(KIND.data, d.conn, message))) ws.close(CODE.busy);
      return;
    }
    if (daemons.get(d.channel) !== ws) return;
    const f = unframe(message);
    if (!f) return ws.close(1002);
    if (f.kind === KIND.beat) return void ws.sendBinary(frame(KIND.beat, 0));
    const app = d.apps.get(f.conn);
    if (!app) return;
    // Cut, not closed: who does not read does not read that either.
    if (f.kind === KIND.data && (app.getBufferedAmount() > limits.waiting || !app.sendBinary(f.body))) app.terminate();
    if (f.kind === KIND.close) {
      const code = codeOf(f.body);
      app.close(code >= 4000 && code < 5000 ? code : 1000);
    }
  };

  const left = (ws: Socket) => {
    const d = ws.data;
    if (d.role === "app") {
      if (d.daemon && appsOf(d.daemon).delete(d.conn)) d.daemon.sendBinary(frame(KIND.close, d.conn, codeBody(1000)));
      return;
    }
    if (daemons.get(d.channel) !== ws) return;
    daemons.delete(d.channel);
    for (const app of d.apps.values()) app.close(CODE.away);
    log(`${short(d.channel)}: gone`);
  };

  const server = Bun.serve<Data>({
    hostname: o.hostname ?? "0.0.0.0",
    port: o.port,
    fetch(req, srv) {
      const url = new URL(req.url);
      const role = /\/v1\/(daemon|app)$/.exec(url.pathname)?.[1] as Data["role"] | undefined;
      if (!role) return url.pathname === "/" || url.pathname === "/health" ? new Response("pa-home relay\n") : new Response("not found\n", { status: 404 });
      // Nobody's web page has anything to do here.
      if (req.headers.has("origin")) return new Response("not from a page\n", { status: 403 });
      const channel = url.searchParams.get("channel") ?? "";
      if (!CHANNEL.test(channel)) return new Response("no such channel\n", { status: 400 });
      if (tooOften(req, srv)) return new Response("too often\n", { status: 429 });
      const data: Data = role === "daemon" ? { role, channel, ok: timingSafeEqual(digest(req.headers.get("authorization") ?? ""), expected), apps: new Map(), next: 1 } : { role, channel, ok: true, conn: 0, daemon: null };
      return srv.upgrade(req, { data }) ? undefined : new Response("a WebSocket is expected\n", { status: 426 });
    },
    websocket: {
      maxPayloadLength: MAX_MESSAGE + HEAD,
      // Who does not answer a ping is gone.
      idleTimeout: 60,
      sendPings: true,
      backpressureLimit: 64 * 1024 * 1024,
      open: joined,
      message: said,
      close: left,
    },
  });
  return {
    url: `ws://127.0.0.1:${server.port}`,
    stop: () => server.stop(true),
  };
}
