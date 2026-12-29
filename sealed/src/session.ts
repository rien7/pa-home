// What goes through a sealed channel: the daemon's API as it is on its own
// machine, many requests at a time, and one-way streams of texts (`/events`).
// Every message inside is
//   [type, 1 byte][stream, 4 bytes][body]
// A side has at most `WINDOW` bytes of bodies under way that the other has not
// taken yet, so a slow one is waited for here and nothing piles up at the relay.

import type { Bytes } from "../../relay/src/frames.ts";
import { CODE } from "../../relay/src/frames.ts";
import { begin, type Cipher, joined, type KeyPair, meet, textOf } from "./noise.ts";

/** The connection to the relay, or what stands for one app's. */
export interface Pipe {
  write(m: Bytes): Promise<void> | void;
  /** Null: it is over. */
  read(): Promise<Bytes | null>;
  close(code?: number): void;
}

const TYPE = { head: 1, data: 2, end: 3, drop: 4, taken: 5, next: 6, ping: 7, pong: 8, whole: 9 } as const;
type Type = (typeof TYPE)[keyof typeof TYPE];

const PIECE = 32 * 1024;
export const WINDOW = 1024 * 1024;
const ACK = WINDOW / 4;
/** Most a head may be, sealed in one message. */
const MAX_HEAD = 60_000;
/** Most a body may be: an extension's package is 32 MB. */
const MAX_BODY = 64 * 1024 * 1024;
const PING_MS = 20_000;
const SILENT_MS = 50_000;
/** From the first message to the second. */
const MEET_MS = 15_000;

const encode = (v: unknown): Bytes => new TextEncoder().encode(JSON.stringify(v)) as Bytes;
const decode = (b: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(b));
/**
 * `whole`: head, body and end of a small one in one message, [the head's
 * length, 4 bytes][head][body]. As three, the network would hold the second
 * back until the first is confirmed.
 */
const packed = (head: Bytes, body: Uint8Array): Bytes | null => {
  if (4 + head.length + body.length > PIECE) return null;
  const n = new Uint8Array(4);
  new DataView(n.buffer).setUint32(0, head.length);
  return joined(n, head, body);
};
const unpacked = (m: Bytes): [head: unknown, body: Bytes] => {
  const at = 4 + new DataView(m.buffer).getUint32(0);
  return [decode(m.subarray(4, at)), m.slice(at)];
};
const prologueOf = (channel: string): Bytes => new TextEncoder().encode(`pa-home 1 ${channel}`) as Bytes;

export interface Asked {
  method: string;
  /** With its query. */
  path: string;
  headers?: Record<string, string>;
  body?: Bytes;
}
export interface Answered {
  status: number;
  headers: Record<string, string>;
  body: Bytes;
}

/** Sealed messages out, in order, and in; and whether the other side is still there. */
class Sealed {
  #tail: Promise<unknown> = Promise.resolve();
  #under = 0;
  #untold = 0;
  #room: (() => void)[] = [];
  #heard = Date.now();
  #watch: ReturnType<typeof setInterval>;
  over = false;
  readonly ends: ((code?: number) => void)[] = [];
  constructor(
    readonly pipe: Pipe,
    readonly out: Cipher,
    readonly back: Cipher,
    pings: boolean,
  ) {
    this.#watch = setInterval(() => {
      if (Date.now() - this.#heard > SILENT_MS) this.close();
      else if (pings) this.send(TYPE.ping, 0);
    }, PING_MS);
  }
  send(type: Type, stream: number, body?: Uint8Array): void {
    if (this.over) return;
    const m = new Uint8Array(5 + (body?.length ?? 0));
    m[0] = type;
    new DataView(m.buffer).setUint32(1, stream);
    if (body) m.set(body, 5);
    // In the order of their numbers, whatever takes longer.
    this.#tail = this.#tail.then(async () => this.over || (await this.pipe.write(await this.out.seal(m)))).catch(() => this.close());
  }
  /** A body in pieces, as the other side takes them; false: the stream or the channel ended before. */
  async pour(stream: number, body: Uint8Array, on: () => boolean): Promise<boolean> {
    for (let at = 0; at < body.length; at += PIECE) {
      while (this.#under >= WINDOW && !this.over && on()) await new Promise<void>((r) => this.#room.push(r));
      if (this.over || !on()) return false;
      const piece = body.subarray(at, at + PIECE);
      this.#under += piece.length;
      this.send(TYPE.data, stream, piece);
    }
    return !this.over && on();
  }
  /** Those who wait look again. */
  wake() {
    for (const r of this.#room.splice(0)) r();
  }
  /** Until the channel ends. A message that does not open ends it. */
  async listen(on: (type: Type, stream: number, body: Bytes) => void) {
    try {
      for (;;) {
        const sealed = await this.pipe.read();
        if (!sealed || this.over) break;
        const m = await this.back.open(sealed);
        this.#heard = Date.now();
        if (m.length < 5) break;
        const [type, stream, body] = [m[0] as Type, new DataView(m.buffer).getUint32(1), m.slice(5)];
        if (type === TYPE.ping) this.send(TYPE.pong, 0);
        else if (type === TYPE.taken) {
          this.#under -= new DataView(body.buffer).getUint32(0);
          this.wake();
        } else {
          if (type === TYPE.data) {
            this.#untold += body.length;
            if (this.#untold >= ACK) {
              const n = new Uint8Array(4);
              new DataView(n.buffer).setUint32(0, this.#untold);
              this.#untold = 0;
              this.send(TYPE.taken, 0, n);
            }
          }
          on(type, stream, body);
        }
      }
    } catch {
      // Not from the other side, or cut off: over either way.
    }
    this.close();
  }
  close(code?: number) {
    if (this.over) return;
    this.over = true;
    clearInterval(this.#watch);
    this.pipe.close(code);
    this.wake();
    for (const f of this.ends.splice(0)) f(code);
  }
}

/** Not answered: the channel ended, or the other side let go of it. */
export class Cut extends Error {}

export interface Caller {
  ask(req: Asked, signal?: AbortSignal): Promise<Answered>;
  /** A stream of texts; rejects with the `Answered` when it is refused. */
  follow(req: Omit<Asked, "body">): Promise<{ read(): Promise<string | null>; close(): void }>;
  over(): boolean;
  onOver(f: () => void): void;
  close(): void;
}

type Head = { status: number; headers: Record<string, string> };

/** The app's side. Rejects when the daemon does not let it in, or nobody answers. */
export async function call(pipe: Pipe, { self, peer, channel }: { self: KeyPair; peer: Bytes; channel: string }): Promise<Caller> {
  const { first, finish } = await begin({ self, peer, prologue: prologueOf(channel) });
  const late = setTimeout(() => pipe.close(), MEET_MS);
  const second = await Promise.resolve(pipe.write(first))
    .then(() => pipe.read())
    .finally(() => clearTimeout(late));
  if (!second) throw new Cut("nobody answered");
  const { out, in: back } = await finish(second).catch((e) => {
    pipe.close();
    throw e;
  });
  const ch = new Sealed(pipe, out, back, true);
  type Stream = { head?: Head; parts: Bytes[]; size: number; onHead?(h: Head): void; onEnd(): void; onText?(t: string): void; onDrop(): void };
  const streams = new Map<number, Stream>();
  let last = 0;
  ch.ends.push(() => {
    for (const s of streams.values()) s.onDrop();
    streams.clear();
  });
  void ch.listen((type, id, body) => {
    const s = streams.get(id);
    if (!s) return;
    if (type === TYPE.head) {
      s.head = decode(body) as Head;
      s.onHead?.(s.head);
    } else if (type === TYPE.whole) {
      const [head, all] = unpacked(body);
      s.head = head as Head;
      s.parts = [all];
      s.onHead?.(s.head);
      streams.delete(id);
      s.onEnd();
    } else if (type === TYPE.data) {
      s.size += body.length;
      if (s.size > MAX_BODY) return ch.close();
      s.parts.push(body);
    } else if (type === TYPE.next) {
      const text = new TextDecoder().decode(joined(...s.parts));
      s.parts = [];
      s.size = 0;
      s.onText?.(text);
    } else {
      streams.delete(id);
      if (type === TYPE.end) s.onEnd();
      else s.onDrop();
    }
  });
  const open = (req: Asked, follow: boolean, s: Stream): number => {
    if (ch.over) throw new Cut("the channel is over");
    const id = ++last;
    streams.set(id, s);
    const { body, ...head } = req;
    const [said, given] = [encode({ ...head, headers: head.headers ?? {}, ...(follow ? { follow } : {}) }), body ?? new Uint8Array()];
    const one = packed(said, given);
    if (one) ch.send(TYPE.whole, id, one);
    else {
      ch.send(TYPE.head, id, said);
      void ch.pour(id, given, () => streams.has(id)).then((all) => all && ch.send(TYPE.end, id));
    }
    return id;
  };
  const drop = (id: number) => {
    if (!streams.delete(id)) return;
    ch.send(TYPE.drop, id);
    ch.wake();
  };
  return {
    ask: (req, signal) =>
      new Promise((resolve, reject) => {
        const s: Stream = { parts: [], size: 0, onDrop: () => reject(new Cut("cut off")), onEnd: () => (s.head ? resolve({ ...s.head, body: joined(...s.parts) }) : reject(new Cut("no answer"))) };
        const id = open(req, false, s);
        signal?.addEventListener("abort", () => (drop(id), reject(signal.reason)), { once: true });
      }),
    follow: (req) =>
      new Promise((resolve, reject) => {
        const waiting: (string | null)[] = [];
        let reader: ((t: string | null) => void) | null = null;
        let followed = false;
        const give = (t: string | null) => {
          if (reader) {
            reader(t);
            reader = null;
          } else waiting.push(t);
        };
        const s: Stream = {
          parts: [],
          size: 0,
          onHead(h) {
            if (h.status !== 101) return;
            followed = true;
            resolve({
              read: () => (waiting.length ? Promise.resolve(waiting.shift()!) : ch.over || !streams.has(id) ? Promise.resolve(null) : new Promise((r) => (reader = r))),
              close: () => (drop(id), give(null)),
            });
          },
          // Each is the whole state: one not read yet is out of date.
          onText: (t) => ((waiting.length = 0), give(t)),
          onEnd: () => (followed ? give(null) : reject(s.head ? { ...s.head, body: joined(...s.parts) } : new Cut("no answer"))),
          onDrop: () => (followed ? give(null) : reject(new Cut("cut off"))),
        };
        const id = open(req, true, s);
      }),
    over: () => ch.over,
    onOver: (f) => void (ch.over ? f() : ch.ends.push(() => f())),
    close: () => ch.close(),
  };
}

export interface Service {
  /** Most a request's body may be now. */
  most(): number;
  answer(req: Required<Asked>, signal: AbortSignal): Promise<Answered>;
  /** Hands on texts until the returned function is called or `end` was; an `Answered` refuses. */
  follow(req: Asked, push: (text: string) => void, end: () => void): Promise<(() => void) | Answered>;
}

const STREAMS = 64;

/**
 * The daemon's side of one app's connection, until it ends. `admit` says by
 * the app's key what it gets, before it is answered; null: nothing.
 */
export async function answer(pipe: Pipe, { self, channel, admit }: { self: KeyPair; channel: string; admit(peer: string, close: () => void): Service | null }): Promise<void> {
  const late = setTimeout(() => pipe.close(), MEET_MS);
  const first = await pipe.read().finally(() => clearTimeout(late));
  if (!first) return;
  const met = await meet({ self, prologue: prologueOf(channel), first }).catch(() => null);
  let ch: Sealed | null = null;
  let ended = false;
  const close = () => {
    ended = true;
    ch?.close(CODE.refused);
  };
  const service = met && admit(textOf(met.peer), close);
  if (!met || !service) return pipe.close(CODE.refused);
  const { second, out, in: back } = await met.reply();
  await pipe.write(second);
  ch = new Sealed(pipe, out, back, false);
  if (ended) return ch.close(CODE.refused);

  type Stream = { head: Omit<Asked, "body"> & { follow?: true }; parts: Bytes[]; size: number; asked: boolean; stop: AbortController };
  const streams = new Map<number, Stream>();
  const s = ch;
  const on = (id: number) => streams.has(id);
  const finish = async (id: number, r: Answered) => {
    let head = encode({ status: r.status, headers: r.headers });
    let { body } = r;
    if (head.length > MAX_HEAD || body.length > MAX_BODY) [head, body] = [encode({ status: 502, headers: {} }), new Uint8Array()];
    if (!on(id)) return;
    const one = packed(head, body);
    if (one) s.send(TYPE.whole, id, one);
    else {
      s.send(TYPE.head, id, head);
      if (await s.pour(id, body, () => on(id))) s.send(TYPE.end, id);
    }
    streams.delete(id);
  };
  const follow = async (id: number, st: Stream) => {
    let newest: string | null = null;
    let sending = false;
    let done = false;
    const pump = async () => {
      if (sending) return;
      sending = true;
      while (newest !== null && on(id)) {
        const text = newest;
        newest = null;
        if (await s.pour(id, new TextEncoder().encode(text), () => on(id))) s.send(TYPE.next, id);
      }
      sending = false;
      if (done && on(id)) {
        s.send(TYPE.end, id);
        streams.delete(id);
      }
    };
    const r = await service.follow(
      st.head,
      (text) => {
        // One that waits for the one on its way is replaced: each is the whole state.
        newest = text;
        void pump();
      },
      () => {
        done = true;
        void pump();
      },
    );
    if (typeof r !== "function") return finish(id, r);
    if (!on(id)) return r();
    st.stop.signal.addEventListener("abort", r, { once: true });
    s.send(TYPE.head, id, encode({ status: 101, headers: {} }));
  };
  s.ends.push(() => {
    for (const st of streams.values()) st.stop.abort();
    streams.clear();
  });
  const failed: Answered = { status: 502, headers: {}, body: new Uint8Array() };
  const asked = (id: number, st: Stream) => {
    st.asked = true;
    const { method, path, headers = {} } = st.head;
    const whole = joined(...st.parts);
    st.parts = [];
    void (st.head.follow ? follow(id, st) : service.answer({ method, path, headers, body: whole }, st.stop.signal).then((r) => finish(id, r))).catch(() => finish(id, failed));
  };
  await s.listen((type, id, body) => {
    const st = streams.get(id);
    if (type === TYPE.head || type === TYPE.whole) {
      const [head, all] = type === TYPE.whole ? unpacked(body) : [decode(body), new Uint8Array() as Bytes];
      if (st || streams.size >= STREAMS || all.length > service.most()) return s.close(CODE.busy);
      const made: Stream = { head: head as Stream["head"], parts: [all], size: all.length, asked: false, stop: new AbortController() };
      streams.set(id, made);
      if (type === TYPE.whole) asked(id, made);
    } else if (!st) return;
    else if (type === TYPE.data && !st.asked) {
      st.size += body.length;
      if (st.size > Math.min(MAX_BODY, service.most())) return s.close(CODE.busy);
      st.parts.push(body);
    } else if (type === TYPE.end && !st.asked) asked(id, st);
    else if (type === TYPE.drop) {
      streams.delete(id);
      st.stop.abort();
      s.wake();
    }
  });
}
