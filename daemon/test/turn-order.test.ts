// What the entry rule (`outside.ts`) takes from the kit about the order of a
// turn's end and what comes after it: a turn that goes on from another begins
// once the end of that one was told, or never will be.
import { createInbox, createMemoryStore } from "@rien7/agent/inbox";
import { createRun, memoryRunStore, type RunEvent } from "@rien7/agent/run";
import { scriptedDriver } from "@rien7/agent/run/testing";
import { expect, test } from "bun:test";
import { until } from "./place.ts";

/** One turn that ends and is followed up. `saving`: what saving its end does. */
async function ended(saving: () => Promise<void>, meanwhile?: (d: ReturnType<typeof scriptedDriver>) => void) {
  const inbox = createInbox({ store: createMemoryStore() });
  await inbox.saveStream({ id: "s", kind: "chat", members: [{ id: "p", kind: "person" }, { id: "a", kind: "agent" }], bindings: [] });
  const driver = scriptedDriver();
  const store = memoryRunStore();
  const seen: string[] = [];
  let ids = 0;
  let followed = false;
  let ending = false;
  const put = store.put.bind(store);
  const run = createRun({
    reader: "a",
    conversation: "c",
    inbox,
    driver,
    chat: "s",
    engine: { send: async () => {} },
    store: {
      get: store.get,
      async put(r) {
        if (ending && r.next) {
          ending = false;
          meanwhile?.(driver);
          await saving();
        }
        await put(r);
      },
    },
    policies: [() => (followed ? null : ((followed = true), { note: "go on" }))],
    wake: { quietMs: 1, maxWaitMs: 5 },
    tickMs: 0,
    id: () => `t${++ids}`,
  });
  run.on((e: RunEvent) => {
    if (e.kind === "turn_ending" || e.kind === "turn_starting" || e.kind === "turn_started") seen.push(`${e.kind} ${e.turn.id}${e.turn.parent ? ` from ${e.turn.parent}` : ""}${e.turn.native ? " native" : ""}`);
    if (e.kind === "turn_ended") seen.push(`${e.kind} ${e.end.turn.id}`);
  });
  await run.start();
  await inbox.append("s", { author: "p", body: { text: "hello" } }, { basis: null });
  await until(() => seen.includes("turn_started t1"), "it began");
  ending = true;
  driver.emit({ kind: "turn_ended", outcome: "completed" });
  const native = await until(() => seen.find((x) => x.endsWith(" from t1") || x.endsWith("native")), "something came after it");
  if (native.endsWith("native")) {
    await until(() => seen.includes("turn_ended t1"), "its end is told");
    driver.emit({ kind: "turn_ended", outcome: "completed" });
  }
  await until(() => seen.some((x) => x.startsWith("turn_started") && x.endsWith(" from t1")), "it goes on");
  await run.close();
  return seen.slice(seen.indexOf("turn_ending t1"));
}

test("the end of a turn is told before the one that goes on from it is even being sent, however long saving it takes", async () => {
  const seen = await ended(() => Bun.sleep(100));
  expect(seen.slice(0, 4)).toEqual(["turn_ending t1", "turn_ended t1", "turn_starting t2 from t1", "turn_started t2 from t1"]);
});

test("one that the runtime begins by itself may come before that, and goes on from none", async () => {
  const seen = await ended(() => Bun.sleep(20), (d) => d.emit({ kind: "runtime_turn" }));
  expect(seen.slice(0, 3)).toEqual(["turn_ending t1", "turn_started t3 native", "turn_ended t1"]);
  expect(seen.findIndex((x) => x.endsWith(" from t1"))).toBeGreaterThan(seen.indexOf("turn_ended t1"));
});

test("when its end cannot be saved it is never told, and the next one goes on all the same: nobody could wait for it", async () => {
  const seen = await ended(async () => {
    throw new Error("disk full");
  });
  expect(seen.slice(0, 3)).toEqual(["turn_ending t1", "turn_starting t2 from t1", "turn_started t2 from t1"]);
  expect(seen).not.toContain("turn_ended t1");
});
