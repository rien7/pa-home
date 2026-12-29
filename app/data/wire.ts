// How the app reaches a daemon: over HTTP on this machine, or sealed through a
// relay. The same requests either way; only a `Desk` (`desk.ts`) asks them.
import { connect as dial } from "websocket";

import { type Bytes, CODE } from "../../relay/src/frames";
import { type Answered, bytesOf, call, type Caller, channelOf, type KeyPair, openKey, type KeptKey } from "../../sealed/src/index";

/** Of a `Response`, what is read here. */
export interface Answer {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
}
export type Request = { method?: string; headers?: Record<string, string>; body?: string | ArrayBuffer };

/** Why nobody is there: the relay itself is not reached, or the daemon is not at it. */
export type Missing = "relay" | "away";

export interface Wire {
  fetch(path: string, init?: Request): Promise<Answer>;
  /** `/events`, a text at a time; null: over. */
  events(headers: Record<string, string>): Promise<{ read(): Promise<string | null>; close(): void }>;
  /** Of the last try; null when there is none to tell. */
  trouble?(): Missing | null;
  /** The longest pause between two tries, for one that is not on this machine. */
  pauseMs?: number;
  close(): void;
}

export const localWire = (url: string): Wire => ({
  fetch: (path, init) => fetch(`${url}${path}`, init) as Promise<Answer>,
  async events(headers) {
    const socket = await dial(`${url.replace(/^http/, "ws")}/events`, { headers });
    return {
      async read() {
        const text = await socket.read();
        return typeof text === "string" ? text : null;
      },
      close: () => void socket.close(),
    };
  },
  close() {},
});

const answerOf = (r: Answered): Answer => ({
  ok: r.status >= 200 && r.status < 300,
  status: r.status,
  headers: { get: (name) => r.headers[name.toLowerCase()] ?? null },
  json: async () => JSON.parse(new TextDecoder().decode(r.body)),
  arrayBuffer: async () => r.body.buffer.slice(r.body.byteOffset, r.body.byteOffset + r.body.byteLength),
});
/** The daemon does not know this app: as if its token were wrong. */
const NOT_LET_IN: Answered = { status: 401, headers: {}, body: new Uint8Array() };

/** What of a WebSocket connection is used. */
export interface Dialed {
  write(m: Uint8Array): Promise<void>;
  read(): Promise<string | Uint8Array | null>;
  close(): Promise<void>;
  readonly closeCode: number | null;
}

/** To the daemon with the public key `peer`, over one connection that is made when it is needed. */
export function relayWire({ relay, peer, self, connect = dial }: { relay: string; peer: string; self: () => Promise<KeptKey>; connect?: (url: string) => Promise<Dialed> }): Wire {
  let going: Promise<Caller | "refused"> | null = null;
  let trouble: Missing | null = null;
  let closed = false;
  const open = async (): Promise<Caller | "refused"> => {
    const pub = bytesOf(peer)!;
    const channel = await channelOf(pub);
    const own: KeyPair = await openKey(await self());
    const socket = await connect(`${relay}/v1/app?channel=${channel}`).catch((e) => {
      trouble = "relay";
      throw e;
    });
    const pipe = {
      write: (m: Bytes) => socket.write(m),
      async read() {
        const m = await socket.read();
        return m instanceof Uint8Array ? (m as Bytes) : null;
      },
      close: () => void socket.close().catch(() => {}),
    };
    try {
      const caller = await call(pipe, { self: own, peer: pub, channel });
      trouble = null;
      if (closed) caller.close();
      return caller;
    } catch (e) {
      const code = socket.closeCode;
      trouble = code === CODE.busy ? "relay" : "away";
      pipe.close();
      if (code !== CODE.refused) throw e;
      trouble = null;
      return "refused";
    }
  };
  /** The one there is, or is being made: those who ask at once share it. */
  const caller = (): Promise<Caller | "refused"> => {
    if (closed) return Promise.reject(new Error("closed"));
    if (going) return going;
    const mine = open();
    going = mine;
    const done = () => going === mine && (going = null);
    mine.then((c) => (c === "refused" ? done() : c.onOver(done)), done);
    return mine;
  };
  return {
    async fetch(path, { method = "GET", headers = {}, body } = {}) {
      const c = await caller();
      if (c === "refused") return answerOf(NOT_LET_IN);
      return answerOf(await c.ask({ method, path, headers, ...(body === undefined ? {} : { body: typeof body === "string" ? (new TextEncoder().encode(body) as Bytes) : new Uint8Array(body) }) }));
    },
    async events(headers) {
      const c = await caller();
      if (c === "refused") throw new Error("not let in");
      return c.follow({ method: "GET", path: "/events", headers });
    },
    trouble: () => trouble,
    pauseMs: 15_000,
    close() {
      closed = true;
      void going?.then((c) => c !== "refused" && c.close(), () => {});
    },
  };
}
