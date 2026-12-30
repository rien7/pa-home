// Joins a daemon and the apps that follow it, each of which dials out to here.
// What they say to each other is sealed before it comes and opened after it
// left: the relay sees who is connected, when and how much. It writes nothing
// down. Who holds its key may open channels, or whom `authorize` lets; who knows
// a channel's number may knock there, and the daemon lets in or not.

import { createHash, timingSafeEqual } from "node:crypto";
import type { Server, ServerWebSocket } from "bun";
import { CHANNEL, CODE, codeBody, codeOf, frame, HEAD, KIND, MAX_MESSAGE, unframe } from "./frames.ts";

export interface RelayOptions {
  port: number;
  hostname?: string;
  /** What a daemon must carry; not looked at where `authorize` is given. */
  key?: string;
  /**
   * Says for each daemon whether its token may open this channel; null: it may
   * not. When it throws, the daemon is turned away for now. It is asked again
   * while the daemon is there, every few seconds at most: how long an answer
   * holds is its own to say. One that is there leaves for a null only.
   */
  authorize?: (token: string, channel: string) => Promise<Allowed | null>;
  /** Hears of a daemon when it opens its channel and with every beat. */
  seen?: (channel: string) => void;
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
/** What `authorize` lets a daemon have. */
export interface Allowed {
  /** Whose it is: its daemons and its connections are counted by themselves. */
  tenant: string;
  limits: Limits;
}
const LIMITS: Limits = { daemons: 100, apps: 32, waiting: 4 * 1024 * 1024, perMinute: 120 };

export const MIN_KEY = 32;
const MINUTE = 60_000;
/** `authorize` is asked no oftener than this about one that is there. */
const AGAIN = 10_000;

/** `no`: why it is closed as soon as it is open. `again` asks whether it still may; `askedAt`: when it was last. */
type Data = { role: "daemon"; channel: string; no?: number; tenant: string; limits: Limits; apps: Map<number, Socket>; next: number; again?: () => Promise<Allowed | null>; askedAt: number; unsure?: true } | { role: "app"; channel: string; conn: number; daemon: Socket | null };
type Socket = ServerWebSocket<Data>;
type DaemonData = Extract<Data, { role: "daemon" }>;

const digest = (t: string) => createHash("sha256").update(t).digest();

export function serveRelay(o: RelayOptions): { url: string; stop(): Promise<void> } {
  const { authorize, key = "" } = o;
  if (!authorize && key.length < MIN_KEY) throw new Error(`the relay's key is ${MIN_KEY} characters or more`);
  const limits = { ...LIMITS, ...o.limits };
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  const expected = digest(`Bearer ${key}`);
  const daemons = new Map<string, Socket>();
  /** A channel's number lets one knock: not whole in a log. */
  const short = (channel: string) => channel.slice(0, 6);

  let since = now();
  const calls = new Map<string, number>();
  /** Each tenant's are counted apart; with a key there is one, "". */
  const tooOften = (req: Request, server: Server<Data>, { tenant, limits }: Allowed) => {
    if (now() - since >= MINUTE) {
      calls.clear();
      since = now();
    }
    const from = (o.proxied && req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim()) || server.requestIP(req)?.address || "";
    const who = `${tenant} ${from}`;
    const n = (calls.get(who) ?? 0) + 1;
    calls.set(who, n);
    return n > limits.perMinute;
  };

  /** Whoever has not shown yet whose they are. */
  const nobody: Allowed = { tenant: "", limits };

  const appsOf = (daemon: Socket) => (daemon.data as DaemonData).apps;

  const joined = (ws: Socket) => {
    const d = ws.data;
    // Taken first and closed then: a refused handshake does not say why to every client.
    if (d.role === "daemon") {
      if (d.no) return ws.close(d.no);
      const before = daemons.get(d.channel);
      if (!before && [...daemons.values()].filter((x) => (x.data as DaemonData).tenant === d.tenant).length >= d.limits.daemons) return ws.close(CODE.busy);
      daemons.set(d.channel, ws);
      if (before) {
        // It came back before its old connection was known to be dead, or there are two of it.
        for (const app of appsOf(before).values()) app.close(CODE.away);
        before.close(CODE.replaced);
      }
      o.seen?.(d.channel);
      return log(`${short(d.channel)}: open`);
    }
    const daemon = daemons.get(d.channel);
    if (!daemon) return ws.close(CODE.away);
    const to = daemon.data as DaemonData;
    if (to.apps.size >= to.limits.apps) return ws.close(CODE.busy);
    d.daemon = daemon;
    d.conn = to.next;
    to.next = to.next === 0xffff_ffff ? 1 : to.next + 1;
    to.apps.set(d.conn, ws);
    daemon.sendBinary(frame(KIND.open, d.conn));
  };

  /** With what it says, not by the clock: one that says nothing is of no use to anybody. */
  const stillMay = (ws: Socket, d: DaemonData) => {
    if (!d.again || now() - d.askedAt < AGAIN) return;
    d.askedAt = now();
    d.again().then(
      (a) => {
        delete d.unsure;
        if (a) d.limits = a.limits;
        else {
          log(`${short(d.channel)}: may not open it any more`);
          ws.close(CODE.key);
        }
      },
      (e) => {
        if (!d.unsure) log(`${short(d.channel)}: stays, though it cannot be asked for: ${e instanceof Error ? e.message : String(e)}`);
        d.unsure = true;
      },
    );
  };

  const said = (ws: Socket, message: string | Buffer) => {
    const d = ws.data;
    if (typeof message === "string") return ws.close(1003);
    if (d.role === "app") {
      if (!d.daemon) return;
      // Nothing it holds back: what cannot be passed on ends the connection.
      if (d.daemon.getBufferedAmount() > (d.daemon.data as DaemonData).limits.waiting * 4 || !d.daemon.sendBinary(frame(KIND.data, d.conn, message))) ws.close(CODE.busy);
      return;
    }
    if (daemons.get(d.channel) !== ws) return;
    const f = unframe(message);
    if (!f) return ws.close(1002);
    stillMay(ws, d);
    if (f.kind === KIND.beat) {
      o.seen?.(d.channel);
      return void ws.sendBinary(frame(KIND.beat, 0));
    }
    const app = d.apps.get(f.conn);
    if (!app) return;
    // Cut, not closed: who does not read does not read that either.
    if (f.kind === KIND.data && (app.getBufferedAmount() > d.limits.waiting || !app.sendBinary(f.body))) app.terminate();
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
      const often = (whose: Allowed) => (tooOften(req, srv, whose) ? new Response("too often\n", { status: 429 }) : null);
      const join = (data: Data) => (srv.upgrade(req, { data }) ? undefined : new Response("a WebSocket is expected\n", { status: 426 }));
      if (role === "app") return often((daemons.get(channel)?.data as DaemonData | undefined) ?? nobody) ?? join({ role, channel, conn: 0, daemon: null });
      const busy = often(nobody);
      if (busy) return busy;
      const said = req.headers.get("authorization") ?? "";
      const daemon = (a: Allowed, no?: number, again?: DaemonData["again"]) => join({ role, channel, ...(no ? { no } : {}), ...(again ? { again } : {}), askedAt: now(), tenant: a.tenant, limits: a.limits, apps: new Map(), next: 1 });
      if (!authorize) return daemon(nobody, timingSafeEqual(digest(said), expected) ? undefined : CODE.key);
      const token = /^Bearer (\S+)$/i.exec(said)?.[1];
      if (!token) return daemon(nobody, CODE.key);
      return authorize(token, channel).then(
        (a) => (a ? (often(a) ?? daemon(a, undefined, () => authorize(token, channel))) : daemon(nobody, CODE.key)),
        (e) => {
          log(`${short(channel)}: not asked for: ${e instanceof Error ? e.message : String(e)}`);
          return daemon(nobody, CODE.away);
        },
      );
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
