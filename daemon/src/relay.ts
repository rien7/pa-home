// Being reached from elsewhere, through a relay the owner runs: the daemon
// dials out to it and answers there, to devices it let in and, while a code is
// good, to one that wants in. Each device has a sealed channel of its own
// (`sealed/`); inside, its requests go to the API on this machine as they are,
// with the token that is the device's.
//
// Where a hub says who may open a channel, the daemon has a token of it in
// place of the relay's key, and claims its channel there before it dials. The hub
// is behind the relay's address, or at one of its own.
//
// `<home>/relay.json` has the relay's address and key (or that token, and the hub's address), and this daemon's own key
// pair. It is the owner's alone (0600), and in no backup: a copy elsewhere would
// answer in this one's place.

import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Pair, RelayView } from "../../protocol/src/index.ts";
import { type Bytes, CODE, codeBody, frame, KIND, unframe } from "../../relay/src/frames.ts";
import { answer, type Answered, channelOf, type KeptKey, type KeyPair, newKey, openKey, type Pipe, relayAddress, type Service } from "../../sealed/src/index.ts";
import { claim, type Claimed, type HubAt, hubAddress, isToken } from "./hub.ts";
import type { Desk } from "./desk.ts";
import { Refused } from "./refused.ts";
import { SIGNED_IN } from "./server.ts";

interface Kept {
  self: KeptKey;
  relay?: { url: string; key: string; hub?: string };
}

export interface Relay {
  /** Undefined: there is none. */
  view(): RelayView | undefined;
  /** The hub that let it in, while it is connected; null: there is none, or it is not. */
  hub(): HubAt | null;
  /** `hub`: where the hub is, when it is not behind the relay's address; else empty. */
  set(url: string, key: string, hub?: string): Promise<void>;
  off(): void;
  on(f: () => void): () => void;
  /** From here on it answers for this desk, whose API is at `api()`. */
  start(desk: Pick<Desk, "on" | "who" | "known" | "pairing" | "pair">, api: () => string): void;
  close(): void;
}

export interface RelayOptions {
  home: string;
  log?: (line: string) => void;
  /** Milliseconds until the first try again, and the longest. */
  retry?: [number, number];
  beatMs?: number;
  /** The contract a hub has to speak at least (`HubOptions.needs`). */
  needs?: number;
}

const AGAIN: [number, number] = [1000, 60_000];
/** Another daemon has the channel: not back at once, or they would push each other out for ever. One a hub gave to another is not to be had by trying; it may be released. */
const REPLACED_MS = 5 * 60_000;
const BEAT_MS = 25_000;
/** How long one not let in yet may take with its code, and how many of them at a time. */
const PAIR_MS = 60_000;
const PAIRING = 4;
/** Most one may say before it is let in. */
const PAIR_BYTES = 4096;
const MOST = 64 * 1024 * 1024;
/** Of an answer's headers, those the app reads. */
const HEADERS = ["content-type", "x-size", "x-plugin-status", "x-plugin-headers"];

/** Why it was not let in at the hub, for the log. */
const NOT: Record<Exclude<Claimed["got"], "ok">, string> = {
  taken: "its channel is another's at the hub",
  key: "the hub does not take the token",
  hub_old: "the hub is too old for this daemon",
  hub_new: "this daemon is too old for the hub",
  unreachable: "the hub is not reached",
};

const reply = (status: number, body: unknown): Answered => ({ status, headers: { "content-type": "application/json" }, body: new TextEncoder().encode(JSON.stringify(body)) });
const NO = reply(401, { error: "unauthorized" });

/** What came for one app, until it is read. */
function inbox(write: (m: Bytes) => void, close: (code?: number) => void): Pipe & { put(m: Bytes | null): void } {
  const waiting: (Bytes | null)[] = [];
  let reader: ((m: Bytes | null) => void) | null = null;
  let over = false;
  const put = (m: Bytes | null) => {
    if (over) return;
    over = m === null;
    if (reader) {
      reader(m);
      reader = null;
    } else waiting.push(m);
  };
  return {
    put,
    write,
    read: () => (waiting.length ? Promise.resolve(waiting.shift()!) : over ? Promise.resolve(null) : new Promise((r) => (reader = r))),
    close(code) {
      if (over) return;
      put(null);
      close(code);
    },
  };
}

export function createRelay(o: RelayOptions): Relay {
  const path = join(o.home, "relay.json");
  const log = o.log ?? (() => {});
  const [first, longest] = o.retry ?? AGAIN;
  const read = (): Kept | null => {
    try {
      const kept = JSON.parse(readFileSync(path, "utf8")) as Kept;
      chmodSync(path, 0o600);
      return kept;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw new Error(`${path} cannot be read; remove it to set the relay up again: ${(e as Error).message}`);
      return null;
    }
  };
  const write = (k: Kept) => {
    rmSync(path, { force: true });
    writeFileSync(path, `${JSON.stringify(k)}\n`, { mode: 0o600, flag: "wx" });
  };
  let kept: Kept | null = null;
  try {
    kept = read();
  } catch (e) {
    // The agents do not depend on it.
    log((e as Error).message);
  }

  const listeners = new Set<() => void>();
  let state: RelayView["state"] = "connecting";
  const turn = (s: RelayView["state"]) => {
    if (s === state) return;
    state = s;
    for (const l of listeners) l();
  };
  let desk: Parameters<Relay["start"]>[0] | null = null;
  let api = () => "";
  let ws: WebSocket | null = null;
  /** This daemon's channel, once it was dialled for. */
  let own = "";
  let again: ReturnType<typeof setTimeout> | undefined;
  let beating: ReturnType<typeof setInterval> | undefined;
  let tries = 0;
  /** Names a claim until it is answered. */
  let once: string | null = null;
  /** Another number with every connection asked for: what an older one still says is not listened to. */
  let turnNo = 0;
  type Guest = { pipe: ReturnType<typeof inbox>; device: number | null; close(): void };
  const guests = new Map<number, Guest>();

  /** What one app gets, by its key; null: nothing. */
  const admit = (guest: Guest, peer: string, close: () => void): Service | null => {
    const d = desk!;
    guest.device = d.known(peer);
    guest.close = close;
    if (guest.device === null) {
      if (!d.pairing() || [...guests.values()].filter((g) => g !== guest && g.device === null).length >= PAIRING) return null;
      setTimeout(() => guest.device === null && close(), PAIR_MS).unref?.();
    }
    /** The second lock: the token is that device's, and it was not shut out since. */
    const mine = (headers: Record<string, string> | undefined) => {
      const said = headers?.authorization ?? "";
      return guest.device !== null && said.startsWith("Bearer ") && d.who(said.slice(7)) === guest.device;
    };
    /** Null: it leads elsewhere than to the API. */
    const to = (path: string) => {
      const base = api();
      const url = URL.parse(path, base);
      return path.startsWith("/") && url?.origin === base && url.pathname !== SIGNED_IN ? url : null;
    };
    return {
      most: () => (guest.device === null ? PAIR_BYTES : MOST),
      async answer({ method, path, headers, body }, signal) {
        const url = to(path);
        if (url?.pathname === "/pair" && method === "POST") {
          const said = JSON.parse(new TextDecoder().decode(body.subarray(0, PAIR_BYTES))) as Partial<Pair>;
          // The one it was goes with the new one: not a reason to cut it off.
          guest.device = null;
          const r = await d.pair(String(said.code ?? ""), String(said.name ?? ""), peer).finally(() => (guest.device = d.known(peer)));
          return reply(200, r);
        }
        if (!url || !mine(headers)) return NO;
        const res = await fetch(url, {
          method,
          headers: { authorization: headers.authorization!, ...(headers["content-type"] ? { "content-type": headers["content-type"] } : {}) },
          ...(method === "GET" ? {} : { body }),
          signal,
          redirect: "manual",
          timeout: false,
        } as RequestInit);
        return { status: res.status, headers: Object.fromEntries(HEADERS.flatMap((h) => (res.headers.has(h) ? [[h, res.headers.get(h)!]] : []))), body: new Uint8Array(await res.arrayBuffer()) };
      },
      async follow({ path, headers }, push, end) {
        const url = to(path);
        if (url?.pathname !== "/events" || !mine(headers)) return NO;
        const events = new WebSocket(url.href.replace(/^http/, "ws"), { headers: { authorization: headers!.authorization! } } as never);
        events.onmessage = (e) => push(String(e.data));
        events.onclose = end;
        return () => events.close();
      },
    };
  };

  const drop = () => {
    turnNo++;
    clearTimeout(again);
    clearInterval(beating);
    for (const g of guests.values()) g.pipe.put(null);
    guests.clear();
    const was = ws;
    ws = null;
    was?.close();
  };

  /** Where the hub is that gave the token. */
  const hubAt = ({ url, key, hub }: NonNullable<Kept["relay"]>) => ({ url: hub ?? hubAddress(url)!, token: key, ...(o.needs === undefined ? {} : { needs: o.needs }) });

  const dial = async () => {
    drop();
    const no = turnNo;
    if (!kept?.relay || !desk) return;
    const { url, key } = kept.relay;
    let self: KeyPair;
    let channel: string;
    try {
      self = await openKey(kept.self);
      channel = await channelOf(self.pub);
    } catch (e) {
      log(`relay: its key in ${path} cannot be used: ${(e as Error).message}`);
      return turn("unreachable");
    }
    if (no !== turnNo) return;
    own = channel;
    let over = false;
    const ended = (now: RelayView["state"], why: string) => {
      if (over || no !== turnNo) return;
      over = true;
      if (now !== state) log(`relay: ${why}`);
      drop();
      turn(now);
      const wait = now === "replaced" || now === "taken" ? REPLACED_MS : Math.min(longest, first * 2 ** Math.min(tries++, 16));
      // Not all at the same moment after the relay was gone.
      again = setTimeout(() => void dial(), wait * (0.75 + Math.random() / 2));
    };
    if (isToken(key)) {
      once ??= crypto.randomUUID();
      const c = await claim(hubAt(kept.relay), channel, once);
      if (no !== turnNo) return;
      if (c.got !== "unreachable") once = null;
      if (c.got !== "ok") return ended(c.got, `${NOT[c.got]} (${c.why})`);
    }
    const socket = new WebSocket(`${url}/v1/daemon?channel=${channel}`, { headers: { authorization: `Bearer ${key}` } } as never);
    socket.binaryType = "arraybuffer";
    ws = socket;
    let heard = Date.now();
    const closed = (code: number) => {
      if (code === CODE.key) return ended("key", "it does not take the key");
      if (code === CODE.replaced) return ended("replaced", "another daemon with this one's key took the channel");
      if (code === CODE.busy) return ended("busy", "it takes no more");
      ended("unreachable", `not reached (${code})`);
    };
    const send = (m: Bytes) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(m);
    };
    socket.onopen = () => {
      if (no !== turnNo) return socket.close();
      // Taken in, it may still say no: the first answer to a beat is what counts.
      send(frame(KIND.beat, 0));
      beating = setInterval(() => {
        if (Date.now() - heard > 2.5 * (o.beatMs ?? BEAT_MS)) return closed(0);
        send(frame(KIND.beat, 0));
      }, o.beatMs ?? BEAT_MS);
    };
    socket.onclose = (e) => closed(e.code);
    socket.onmessage = (e) => {
      if (no !== turnNo || typeof e.data === "string") return;
      heard = Date.now();
      const f = unframe(new Uint8Array(e.data as unknown as ArrayBuffer));
      if (!f) return;
      if (f.kind === KIND.beat) {
        tries = 0;
        if (state !== "open") log(`relay: on ${new URL(url).host}`);
        return turn("open");
      }
      if (f.kind === KIND.open) {
        const pipe = inbox(
          (m) => send(frame(KIND.data, f.conn, m)),
          (code = 1000) => {
            guests.delete(f.conn);
            send(frame(KIND.close, f.conn, codeBody(code)));
          },
        );
        const guest: Guest = { pipe, device: null, close: () => pipe.close() };
        guests.set(f.conn, guest);
        void answer(pipe, { self, channel, admit: (peer, close) => admit(guest, peer, close) })
          .catch((e) => log(`relay: a connection failed: ${e instanceof Error ? e.message : String(e)}`))
          .finally(() => pipe.close());
        return;
      }
      const guest = guests.get(f.conn);
      if (f.kind === KIND.data) guest?.pipe.put(f.body);
      else {
        guests.delete(f.conn);
        guest?.pipe.put(null);
      }
    };
  };

  let off = () => {};
  return {
    view: () => (kept?.relay ? { url: kept.relay.url, key: kept.self.x, by: isToken(kept.relay.key) ? "hub" : "key", ...(kept.relay.hub ? { hub: kept.relay.hub } : {}), state } : undefined),
    hub: () => (kept?.relay && isToken(kept.relay.key) && state === "open" ? { ...hubAt(kept.relay), channel: own } : null),
    async set(url, key, hub = "") {
      const at = relayAddress(url);
      if (!at) throw new Refused("invalid", "url: wss only, or this machine", "url");
      if (!/^\S{32,512}$/.test(key.trim())) throw new Refused("invalid", "key: not a relay's key", "key");
      const apart = hub.trim() ? hubAddress(hub) : undefined;
      if (apart === null || (apart && !isToken(key.trim()))) throw new Refused("invalid", apart ? "hub: only with a hub's token" : "hub: https only, or this machine", "hub");
      kept = { self: kept?.self ?? (await newKey()), relay: { url: at, key: key.trim(), ...(apart ? { hub: apart } : {}) } };
      write(kept);
      tries = 0;
      once = null;
      state = "connecting";
      // How it goes is in the view: a hub may take its time to answer.
      void dial();
    },
    off() {
      if (!kept?.relay) throw new Refused("not_found", "there is no relay");
      // The key pair stays: devices that know it find this daemon again on the same relay.
      kept = { self: kept.self };
      write(kept);
      drop();
      log("relay: no longer used");
    },
    on(f) {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    start(d, at) {
      [desk, api] = [d, at];
      off = d.on((s) => {
        const known = new Set(s.devices.map((x) => x.id));
        // Shut out: at once, whatever it is doing.
        for (const g of guests.values()) if (g.device !== null && !known.has(g.device)) g.close();
      });
      void dial();
    },
    close() {
      off();
      drop();
      desk = null;
    },
  };
}
