// Where and when the owner is woken: against a real hub, with a relay in
// name only and a desk that says what the test wants.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { serveCore } from "../../hub/src/core.ts";
import { openStore as openHub } from "../../hub/src/store.ts";
import type { Snapshot } from "../../protocol/src/index.ts";
import type { HubAt } from "../src/hub.ts";
import { createPush, type Push } from "../src/push.ts";
import { openStore, type Store } from "../src/store.ts";
import { makePlace, type Place, until } from "./place.ts";

const CHANNEL = "c".repeat(22);
const TEXT = "{count} 件事等你";
const at = (topic: string) => `https://ntfy.example.com/${topic}`;
let hub: ReturnType<typeof openHub>;
let core: ReturnType<typeof serveCore>;
/** In front of the hub: what it was asked, and when `ill`, what it says instead. */
let proxy: ReturnType<typeof Bun.serve>;
let asked: { op: string; once: string | null; input: { count?: number; device?: number } }[];
let ill: (() => Response | Promise<Response>) | null;
let tenant: string;
let token: string;
let place: Place;
let push: Push | null = null;
const lines: string[] = [];

/** The relay: whether it is connected, by a hub. */
let up: boolean;
let turned = new Set<() => void>();
const turn = (to: boolean) => {
  up = to;
  for (const f of turned) f();
};
/** The desk: what it says last. */
let hears: ((s: Snapshot) => void) | null = null;
let last: { open: number; notify: boolean; quiet: boolean };
const say = (s: Partial<typeof last>) => {
  last = { ...last, ...s };
  const ask = (state: string, i: number) => ({ id: `a${i}`, decision: { state } });
  // One that was answered does not wait.
  hears?.({ asks: [ask("answered", -1), ...Array.from({ length: last.open }, (_, i) => ask("open", i))], settings: { notify: last.notify }, pushTargets: push!.list(), ...(last.quiet ? { quietUntil: 1 } : {}) } as unknown as Snapshot);
};

beforeEach(() => {
  [asked, ill, up, turned, hears, last] = [[], null, false, new Set(), null, { open: 0, notify: true, quiet: false }];
  lines.length = 0;
  hub = openHub(":memory:");
  tenant = hub.addTenant("one", {}, 0).id;
  const p = hub.addPrincipal({ tenant, name: "home", kind: "daemon", scopes: ["relay:open", "push:wake", "push:target"] }, 0);
  token = p.token;
  hub.claim(tenant, CHANNEL, p.principal.id, 0);
  core = serveCore({ store: hub, port: 0, hostname: "127.0.0.1" });
  proxy = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const { pathname } = new URL(req.url);
      const body = await req.text();
      asked.push({ op: pathname.slice(8), once: req.headers.get("idempotency-key"), input: JSON.parse(body) });
      return ill ? ill() : fetch(`${core.url}${pathname}`, { method: "POST", headers: req.headers, body });
    },
  });
  place = makePlace();
});
afterEach(async () => {
  push?.close();
  push = null;
  await proxy.stop(true);
  await core.stop();
  hub.close();
  place.gone();
});

function open(store: Store = place.store, settleMs = 30) {
  push?.close();
  const here = (): HubAt | null => (up ? { url: `http://127.0.0.1:${proxy.port}`, token, channel: CHANNEL, waitMs: 500 } : null);
  push = createPush({ store: store.push, relay: { hub: here, on: (f) => (turned.add(f), () => turned.delete(f)) }, settleMs, retry: [10, 40], now: () => 7, log: (l) => lines.push(l) });
  push.start({ on: (l) => ((hears = l), () => (hears = null)) });
}
const add = (topic: string, text = TEXT) => push!.add({ address: at(topic), text, device: null });
const there = () => hub.targets(tenant, CHANNEL).map((t) => [t.device, t.address, t.text]);
const wakes = () => asked.filter((a) => a.op === "push.wake.send").map((a) => a.input.count);
const counts = (...n: number[]) => until(() => JSON.stringify(wakes()) === JSON.stringify(n), `the counts ${n}, not ${wakes()}`);
/** Longer than a number has to stay. */
const quietly = () => Bun.sleep(120);
/** Connected, with one place to wake them and nothing that waits, all told. */
const settled = async () => {
  open();
  add("one");
  turn(true);
  say({});
  await counts(0);
  await until(() => there().length === 1, "the target");
  asked = [];
};

test("where they are woken is kept, and what is no such place is not taken", () => {
  open();
  expect(push!.add({ address: "https://NTFY.example.com/one", text: TEXT, device: 4 })).toEqual({ id: 1, via: "ntfy", address: at("one"), text: TEXT, device: 4, at: 7 });
  expect(add("two")).toEqual({ id: 2, via: "ntfy", address: at("two"), text: TEXT, at: 7 });
  const refused = (f: () => unknown) => {
    try {
      f();
    } catch (e) {
      const { code, field } = e as { code?: string; field?: string };
      return [code, field];
    }
    return null;
  };
  for (const address of ["", "x", "http://ntfy.example.com/x", "https://ntfy.example.com", "https://ntfy.example.com/a/b", "https://ntfy.example.com/x?auth=1", "https://me:pw@ntfy.example.com/x", at("x".repeat(65))]) expect(refused(() => push!.add({ address, text: TEXT, device: null }))).toEqual(["invalid", "address"]);
  for (const text of ["", "no number", `{count}${"字".repeat(194)}`]) expect(refused(() => add("x", text))).toEqual(["invalid", "text"]);
  expect(refused(() => add("one"))).toEqual(["taken", "address"]);
  expect(push!.remove(1).address).toBe(at("one"));
  expect(refused(() => push!.remove(1))).toEqual(["not_found", undefined]);
  // As it is in the file, and no number is used twice: the hub knows them by it.
  const file = openStore(join(place.dir, "host.db"));
  expect(file.push.list().map((t) => t.id)).toEqual([2]);
  file.close();
  push!.remove(2);
  expect(add("three").id).toBeGreaterThan(2);
});

test("connected, the hub is made to have what is here: what it lacks, what differs, what it has too many of", async () => {
  open();
  for (const t of ["lacking", "differing", "same"]) add(t);
  const set = (device: number, topic: string, text = TEXT) => hub.setTarget({ tenant, channel: CHANNEL, device, via: "ntfy", address: at(topic), text }, 0);
  set(2, "differing", "{count} of before");
  set(3, "same");
  set(9, "surplus");
  await quietly();
  expect(asked).toEqual([]);
  turn(true);
  // One at a time: the one it lacks is there before the one that differs is made the same.
  await until(() => Bun.deepEquals(there(), [[1, at("lacking"), TEXT], [2, at("differing"), TEXT], [3, at("same"), TEXT]]), "the same as here");
  // What is the same is left alone.
  await until(() => asked.length === 4, "all it asked");
  expect(asked.map((a) => [a.op, a.input.device])).toEqual([["push.target.list", undefined], ["push.target.remove", 9], ["push.target.set", 1], ["push.target.set", 2]]);
  // From then on at once.
  add("later");
  await until(() => there().length === 4, "the one added");
  push!.remove(1);
  await until(() => there().length === 3, "the one removed");
  // Changed while it was away, it is found out when it is back.
  turn(false);
  push!.remove(2);
  await quietly();
  expect(there().length).toBe(3);
  turn(true);
  await until(() => there().length === 2, "after it was away");
  expect(there().map((t) => t[0])).toEqual([3, 4]);
});

test("more that wait are told, once they stay, and that none do; fewer are not, and from there more are news again", async () => {
  await settled();
  for (const open of [1, 2, 3]) say({ open });
  await counts(3);
  await quietly();
  // It came and went: nothing to tell.
  say({ open: 4 });
  say({ open: 3 });
  await quietly();
  expect(wakes()).toEqual([3]);
  // One was answered.
  say({ open: 2 });
  await quietly();
  expect(wakes()).toEqual([3]);
  say({ open: 3 });
  await counts(3, 3);
  say({ open: 0 });
  await counts(3, 3, 0);
  // Two are two, however alike.
  const keys = asked.filter((a) => a.op === "push.wake.send").map((a) => a.once);
  expect([keys.every(Boolean), new Set(keys).size]).toEqual([true, 3]);
});

test("who wants no notices gets none, nor what came meanwhile; without a place to send to there is nothing to send", async () => {
  await settled();
  say({ notify: false });
  say({ open: 2 });
  await quietly();
  turn(false);
  turn(true);
  await quietly();
  say({ notify: true });
  await quietly();
  expect(wakes()).toEqual([]);
  say({ open: 3 });
  await counts(3);
  push!.remove(1);
  say({ open: 4 });
  await quietly();
  expect(wakes()).toEqual([3]);
});

test("nothing within quiet hours; at their end once, if something waits", async () => {
  await settled();
  say({ open: 1 });
  await counts(1);
  // On its way when they begin.
  say({ open: 2 });
  say({ quiet: true });
  say({ open: 3 });
  turn(false);
  turn(true);
  await quietly();
  expect(wakes()).toEqual([1]);
  say({ quiet: false });
  await counts(1, 3);
  // The next night it is all answered.
  say({ quiet: true });
  say({ open: 0 });
  await quietly();
  say({ quiet: false });
  await quietly();
  expect(wakes()).toEqual([1, 3]);
  // And the same number as before is news again.
  say({ open: 3 });
  await counts(1, 3, 3);
});

test("what changed while it was not connected is told once it is, and what is told is not told again", async () => {
  await settled();
  turn(false);
  say({ open: 2 });
  await quietly();
  say({ open: 5 });
  await quietly();
  expect(wakes()).toEqual([]);
  turn(true);
  await counts(5);
  turn(false);
  turn(true);
  await quietly();
  expect(wakes()).toEqual([5]);
  // A daemon that starts does not know what was told.
  open();
  say({});
  await counts(5, 5);
});

test("a hub that is ill holds nobody up; it is asked again until it has it all, with the same wake", async () => {
  await settled();
  ill = () => new Response("a proxy's page", { status: 502 });
  const none = wakes();
  add("two");
  say({ open: 2 });
  // Both came back before the hub was asked anything: neither waits for it.
  expect(wakes()).toEqual(none);
  await until(() => wakes().length > 2, "it tries again");
  const keys = () => new Set(asked.filter((a) => a.op === "push.wake.send" && a.input.count === 2).map((a) => a.once));
  expect(keys().size).toBe(1);
  ill = null;
  await until(() => hub.wakes(tenant, 0, 9).items.at(-1)?.count === 2 && there().length === 2, "it has both");
  expect(keys().size).toBe(1);
  const before = asked.length;
  await quietly();
  expect(asked.length).toBe(before);
  // Said once, and when it is over; without the topic.
  expect(lines).toEqual(["push: the hub did not take it (it answers 502, not as a hub)", "push: the hub has it now"]);
});

test("what the hub did not get yet and is no longer so is let go of, but none is told", async () => {
  await settled();
  say({ open: 2 });
  await counts(2);
  turn(false);
  say({ open: 5 });
  await quietly();
  say({ open: 1 });
  await quietly();
  turn(true);
  await quietly();
  expect(wakes()).toEqual([2]);
  // One is what they know of.
  say({ open: 2 });
  await counts(2, 2);

  // On its way while there come to be fewer: still more than were told before it, and no more than those.
  const onItsWay = async (open: number, then: number) => {
    let answer = () => {};
    ill = () => new Promise((r) => (answer = () => r(Response.json({ id: "w" }))));
    say({ open });
    await until(() => wakes().at(-1) === open, `${open} on its way`);
    say({ open: then });
    await quietly();
    ill = null;
    answer();
    await quietly();
  };
  await onItsWay(6, 3);
  expect(wakes()).toEqual([2, 2, 6]);
  say({ open: 4 });
  await counts(2, 2, 6, 4);
  await onItsWay(7, 1);
  expect(wakes()).toEqual([2, 2, 6, 4, 7]);
  say({ open: 2 });
  await counts(2, 2, 6, 4, 7, 2);
  // None is told after it.
  await onItsWay(8, 0);
  await counts(2, 2, 6, 4, 7, 2, 8, 0);
});

test("a token that is not good for it is told of as long as it is not, and only by the hub it is connected by", async () => {
  await settled();
  let turns = 0;
  push!.on(() => turns++);
  const no = (code: string) => () => Response.json({ error: { code, message: "synthetic" } }, { status: 403 });
  ill = no("forbidden");
  say({ open: 1 });
  await until(() => push!.refused(), "that it is refused");
  // Where to is taken, how many is not: still no phone rings.
  ill = () => (asked.at(-1)!.op === "push.wake.send" ? no("unauthorized")() : Response.json([]));
  add("two");
  await quietly();
  expect([push!.refused(), turns]).toEqual([true, 1]);
  turn(false);
  expect(push!.refused()).toBe(false);
  turn(true);
  expect(push!.refused()).toBe(true);
  // Not to be reached is no refusal, nor the end of one.
  ill = () => new Response("", { status: 502 });
  await quietly();
  expect(push!.refused()).toBe(true);
  ill = null;
  await until(() => !push!.refused(), "that it is taken");
  expect(turns).toBe(2);
});

test("another token begins anew, whatever was let go of with the one before", async () => {
  await settled();
  const good = token;
  token = hub.addPrincipal({ tenant, name: "less", kind: "daemon", scopes: ["relay:open"] }, 0).token;
  turn(true);
  say({ open: 1 });
  await until(() => push!.refused() && wakes().length > 0, "that it is refused");
  say({ notify: false });
  token = good;
  turn(true);
  expect(push!.refused()).toBe(false);
  await quietly();
  expect(push!.refused()).toBe(false);
});

test("what a token let go of was not good for, heard only after, is not held against the next", async () => {
  await settled();
  const good = token;
  token = hub.addPrincipal({ tenant, name: "less", kind: "daemon", scopes: ["relay:open"] }, 0).token;
  let answer = () => {};
  const held = new Promise<void>((r) => (answer = r));
  // Its answer to the number comes only once another token is in its place.
  ill = () => (asked.at(-1)!.op === "push.wake.send" ? held.then(() => Response.json({ error: { code: "forbidden", message: "synthetic" } }, { status: 403 })) : Response.json([]));
  const before = wakes().length;
  turn(true);
  say({ open: 1 });
  await until(() => wakes().length > before, "the number is sent");
  say({ notify: false });
  ill = null;
  token = good;
  turn(true);
  answer();
  await quietly();
  expect(push!.refused()).toBe(false);
});

test("one that is not taken does not keep the others, nor the number, from the hub", async () => {
  await settled();
  const { setTarget } = hub;
  hub.setTarget = (t, now) => {
    if (t.address === at("bad")) throw new Error("not this one");
    return setTarget(t, now);
  };
  add("bad");
  add("good");
  say({ open: 1 });
  await until(() => there().some((t) => t[1] === at("good")), "the other one");
  await until(() => hub.wakes(tenant, 0, 9).items.at(-1)?.count === 1, "the number");
});
