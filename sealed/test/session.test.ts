import { expect, test } from "bun:test";
import type { Bytes } from "../../relay/src/frames.ts";
import { type Answered, answer, call, type Pipe, type Service, WINDOW } from "../src/session.ts";
import { type KeyPair, newKey, openKey, textOf } from "../src/noise.ts";

/** Two ends of one connection; `through` sees and may change what goes from the daemon. */
function pipes(through: (m: Bytes) => Bytes | null = (m) => m, hold?: () => Promise<void>) {
  const end = () => {
    const q: (Bytes | null)[] = [];
    let reader: ((m: Bytes | null) => void) | null = null;
    let over = false;
    return {
      put(m: Bytes | null) {
        if (over) return;
        if (m === null) over = true;
        if (reader) {
          reader(m);
          reader = null;
        } else q.push(m);
      },
      read: () => (q.length ? Promise.resolve(q.shift()!) : over ? Promise.resolve(null) : new Promise<Bytes | null>((r) => (reader = r))),
    };
  };
  const [toApp, toDaemon] = [end(), end()];
  const codes: (number | undefined)[] = [];
  const shut = (code?: number) => {
    codes.push(code);
    toApp.put(null);
    toDaemon.put(null);
  };
  const seen: Bytes[] = [];
  const app: Pipe = { write: (m) => (seen.push(m), toDaemon.put(m)), read: async () => (await hold?.(), toApp.read()), close: shut };
  const daemon: Pipe = {
    write(m) {
      seen.push(m);
      const t = through(m);
      if (t) toApp.put(t);
    },
    read: toDaemon.read,
    close: shut,
  };
  return { app, daemon, codes, seen };
}

const text = (t: string) => new TextEncoder().encode(t) as Bytes;
const said = (r: Answered) => new TextDecoder().decode(r.body);
const service = (o: Partial<Service> = {}): Service => ({
  most: () => 1 << 26,
  answer: async (r) => ({ status: 200, headers: { "x-was": `${r.method} ${r.path} ${r.headers.a ?? ""}` }, body: r.body }),
  follow: async () => ({ status: 404, headers: {}, body: text("no") }),
  ...o,
});
async function meetUp(s: Service | null, p = pipes(), keys?: { self: KeyPair; daemon: KeyPair }) {
  const self = keys?.self ?? (await openKey(await newKey()));
  const daemon = keys?.daemon ?? (await openKey(await newKey()));
  let peer = "";
  const ended = answer(p.daemon, { self: daemon, channel: "c", admit: (k) => ((peer = k), s) });
  const caller = await call(p.app, { self, peer: daemon.pub, channel: "c" });
  expect(peer).toBe(textOf(self.pub));
  return { caller, ended, ...p };
}

test("requests go through side by side, whole, and nothing of them can be read on the way", async () => {
  const { caller, seen, ended } = await meetUp(service({ answer: async (r) => (r.path === "/slow" && (await Bun.sleep(30)), service().answer(r as never, new AbortController().signal)) }));
  const big = crypto.getRandomValues(new Uint8Array(60_000));
  const body = new Uint8Array(Buffer.concat(Array(50).fill(big)));
  const [slow, large, small] = await Promise.all([caller.ask({ method: "GET", path: "/slow" }), caller.ask({ method: "POST", path: "/x?q=1", headers: { a: "SECRET-HEAD" }, body }), caller.ask({ method: "POST", path: "/y", body: text("SECRET-BODY") })]);
  expect(slow).toMatchObject({ status: 200, headers: { "x-was": "GET /slow " } });
  expect(large.headers["x-was"]).toBe("POST /x?q=1 SECRET-HEAD");
  expect(Buffer.compare(large.body, body)).toBe(0);
  expect(said(small)).toBe("SECRET-BODY");
  expect(seen.some((m) => Buffer.from(m).includes("SECRET"))).toBe(false);
  caller.close();
  await ended;
  await expect(caller.ask({ method: "GET", path: "/" })).rejects.toThrow("over");
});

test("a stream of texts: what waits is replaced by what is newer", async () => {
  let push!: (t: string) => void;
  let stopped = 0;
  const { caller } = await meetUp(service({ follow: async (r, p) => (r.path === "/events" ? ((push = p), p("first"), () => stopped++) : { status: 401, headers: {}, body: text("who?") }) }));
  await expect(caller.follow({ method: "GET", path: "/other" })).rejects.toMatchObject({ status: 401 });
  const s = await caller.follow({ method: "GET", path: "/events" });
  expect(await s.read()).toBe("first");
  const long = "é".repeat(200_000);
  for (let i = 0; i < 50; i++) push(`${i} ${long}`);
  let last = "";
  let read = 0;
  while (!last.startsWith("49 ")) {
    last = (await s.read())!;
    read++;
  }
  expect(last).toBe(`49 ${long}`);
  expect(read).toBeLessThan(10);
  s.close();
  expect(await s.read()).toBeNull();
  for (let i = 0; i < 100 && !stopped; i++) await Bun.sleep(5);
  expect(stopped).toBe(1);
});

test("a side that does not read is waited for: no more than the window is under way", async () => {
  let go!: () => void;
  let held: Promise<void> | null = null;
  const p = pipes(undefined, async () => void (await held));
  const { caller, seen } = await meetUp(service({ answer: async () => ({ status: 200, headers: {}, body: new Uint8Array(4 * WINDOW) }) }), p);
  held = new Promise((r) => (go = r));
  const got = caller.ask({ method: "GET", path: "/big" });
  await Bun.sleep(100);
  const under = seen.reduce((n, m) => n + m.length, 0);
  expect(under).toBeGreaterThan(WINDOW / 2);
  expect(under).toBeLessThan(WINDOW * 1.2);
  held = null;
  go();
  expect((await got).body.length).toBe(4 * WINDOW);
});

test("one let go of is stopped there; a failing one does not end the others", async () => {
  let aborted = 0;
  const { caller } = await meetUp(service({
    answer: (r, signal) => (r.path === "/never" ? new Promise(() => signal.addEventListener("abort", () => aborted++)) : r.path === "/throws" ? Promise.reject(new Error("private detail")) : service().answer(r, signal)),
  }));
  const stop = new AbortController();
  const never = caller.ask({ method: "GET", path: "/never" }, stop.signal);
  const thrown = await caller.ask({ method: "GET", path: "/throws" });
  expect([thrown.status, said(thrown)]).toEqual([502, ""]);
  stop.abort(new Error("enough"));
  await expect(never).rejects.toThrow("enough");
  expect((await caller.ask({ method: "GET", path: "/" })).status).toBe(200);
  expect(aborted).toBe(1);
});

test("who is not let in hears so and no more", async () => {
  const p = pipes();
  await expect(meetUp(null, p)).rejects.toThrow("nobody answered");
  expect(p.codes[0]).toBe(4403);
  // Nor one that has the wrong daemon's key.
  const q = pipes();
  const [self, daemon, other] = await Promise.all([1, 2, 3].map(async () => openKey(await newKey())));
  void answer(q.daemon, { self: daemon!, channel: "c", admit: () => service() });
  await expect(call(q.app, { self: self!, peer: other!.pub, channel: "c" })).rejects.toThrow();
});

test("a message changed, left out or repeated on the way ends the channel", async () => {
  for (const how of ["changed", "dropped", "repeated"]) {
    let n = 0;
    let before: Bytes | null = null;
    const p = pipes((m) => {
      if (++n !== 3) return ((before = m), m);
      if (how === "dropped") return null;
      if (how === "repeated") return before;
      const bad = m.slice();
      bad[9]! ^= 1;
      return bad;
    });
    const { caller } = await meetUp(service(), p);
    const ask = () => caller.ask({ method: "POST", path: "/", body: text("x") });
    // The second message is the first answer: as it was. A gap shows with what comes after it.
    expect((await ask()).status).toBe(200);
    const [a, b] = [ask(), ask()].map((p) => p.then(() => "answered", (e: Error) => e.message));
    expect([await a, await b]).toEqual(["cut off", "cut off"]);
    expect(caller.over()).toBe(true);
  }
});

test("a body larger than one may send ends it", async () => {
  const { caller } = await meetUp(service({ most: () => 100 }));
  expect((await caller.ask({ method: "POST", path: "/", body: new Uint8Array(100) })).status).toBe(200);
  await expect(caller.ask({ method: "POST", path: "/", body: new Uint8Array(101) })).rejects.toThrow();
});
