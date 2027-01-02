import { afterEach, expect, test } from "bun:test";
import { until } from "./place.ts";
import { type Up, up } from "./up.ts";

let u: Up | null = null;
afterEach(() => {
  u = null;
});

test("the owner stops the turn the agent is taking in a conversation; with none there, it says so", async () => {
  u = await up();
  expect(await u.send({ kind: "turn_stop", agent: "work", stream: "chat" })).toMatchObject({ ok: false, code: "not_found" });
  let stopped = false;
  const turn = u.turn(async (_call, t) => {
    await new Promise<void>((done) => (t.signal.aborted ? done() : t.signal.addEventListener("abort", () => done(), { once: true })));
    stopped = true;
  });
  await u.shows((s) => s.agents.find((a) => a.id === "work")?.turn?.focus.includes("chat"), "it answers in the chat");
  expect(await u.send({ kind: "turn_stop", agent: "work", stream: "feishu-ann" })).toMatchObject({ ok: false, code: "not_found" });
  expect(await u.send({ kind: "turn_stop", agent: "work", stream: "chat" })).toEqual({ ok: true });
  await turn;
  expect(stopped).toBe(true);
  await until(async () => (await u!.see()).agents.find((a) => a.id === "work")?.turn === null, "the turn is over");
});
