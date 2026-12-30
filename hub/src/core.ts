// The hub's HTTP: who calls, what they may, and one transaction for what
// they ask. What can be asked is in `contract.ts`.

import { CONTRACT, type Failure, type Hello, type Principal, type Scope } from "./contract.ts";
import { Failed, STATUS } from "./failed.ts";
import { object, whole } from "./input.ts";
import { allowed, opOf } from "./ops.ts";
import { hash, type Store } from "./store.ts";

/** Most a body may be: the longest there is is a push subscription. */
const MOST = 64 * 1024;
/** How long an answer is kept for who asks again with its key. */
export const ANSWER_MS = 24 * 60 * 60_000;

export interface CoreOptions {
  store: Store;
  port: number;
  hostname?: string;
  log?: (line: string) => void;
  now?: () => number;
}

/** What was sent, up to `MOST`. */
async function bodyOf(req: Request): Promise<unknown> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of req.body ?? []) {
    size += part.length;
    if (size > MOST) throw new Failed("too_large", `more than ${MOST} bytes`);
    parts.push(part);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch {
    throw new Failed("validation", "the body is not JSON");
  }
}

export function serveCore({ store, port, hostname = "0.0.0.0", log = () => {}, now = Date.now }: CoreOptions): { url: string; stop(): Promise<void> } {
  const caller = (req: Request): Principal => {
    const token = /^Bearer (\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
    const p = token ? store.byToken(token) : null;
    if (!p) throw new Failed("unauthorized", "no principal has this token");
    return p;
  };
  const need = (p: Principal, scope: Scope) => {
    if (!allowed(p, scope)) throw new Failed("forbidden", `it takes the scope ${scope}`, { scope });
  };

  const operate = async (req: Request, name: string): Promise<unknown> => {
    const by = caller(req);
    const op = opOf(name);
    if (!op) throw new Failed("not_found", "no such operation");
    need(by, op.scope);
    const key = op.kind === "command" ? req.headers.get("idempotency-key") : null;
    if (key !== null && !/^[\x21-\x7e]{1,200}$/.test(key)) throw new Failed("validation", "Idempotency-Key: 1 to 200 characters without spaces are expected");
    const input = op.read(object(await bodyOf(req)));
    const at = now();
    return store.whole(() => {
      if (key === null) return op.run({ store, by, now: at }, input);
      // Read by the operation, an input always has its fields in one order.
      const asked = hash(JSON.stringify([name, input]));
      store.forgetAnswers(at - ANSWER_MS);
      const before = store.answer(by.id, key);
      if (before && before.input !== asked) throw new Failed("conflict", "this Idempotency-Key came with another input");
      if (before) return JSON.parse(before.answer) as unknown;
      const out = op.run({ store, by, now: at }, input);
      store.keepAnswer(by, key, asked, JSON.stringify(out), at);
      return out;
    });
  };

  const changes = (req: Request, q: URLSearchParams) => {
    const by = caller(req);
    // It names channels, and a channel's number lets one knock.
    need(by, "push:send");
    return store.changes(by.tenant, whole(q, "after", 0, 0, Number.MAX_SAFE_INTEGER), whole(q, "limit", 100, 1, 500));
  };

  const server = Bun.serve({
    hostname,
    port,
    async fetch(req) {
      const url = new URL(req.url);
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) return new Response("pa-hub\n");
      if (req.method === "GET" && url.pathname === "/healthz") {
        try {
          store.check();
          return new Response("ok\n");
        } catch (e) {
          log(`/healthz: ${e instanceof Error ? e.message : String(e)}`);
          return new Response("the database does not answer\n", { status: 503 });
        }
      }
      try {
        const name = /^\/v1\/ops\/([a-z.]+)$/.exec(url.pathname)?.[1];
        if (req.method === "POST" && name) return Response.json(await operate(req, name));
        if (req.method === "GET" && url.pathname === "/v1/hello") return Response.json({ contract: CONTRACT } satisfies Hello);
        if (req.method === "GET" && url.pathname === "/v1/changes") return Response.json(changes(req, url.searchParams));
        throw new Failed("not_found", "nothing is here");
      } catch (e) {
        const f = e instanceof Failed ? e : new Failed("internal", "it failed; the hub's log says why");
        if (f !== e) log(`${req.method} ${url.pathname}: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
        const said: Failure = { error: { code: f.code, message: f.message, ...(f.details ? { details: f.details } : {}) } };
        return Response.json(said, { status: STATUS[f.code] });
      }
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) };
}
