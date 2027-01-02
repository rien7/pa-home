import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TurnScope } from "@rien7/agent/kit";
import { keptResults } from "../src/results.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pa-results-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const scope = (over: Partial<TurnScope> = {}) => ({ agent: "a", conversation: "lead", turn: "turn/1", ...over }) as TurnScope;
const call = (id = "call-1.0") => ({ id, tool: "tool_call", input: {} });

test("kept whole in the turn's directory, only to the owner and the agent, named so it is one path", async () => {
  const spill = keptResults({ dir });
  const at = await spill({ text: "a\nb", call: call("../x y"), scope: scope() });
  expect(at).toBe(join(dir, "turn_1", "__x_y.txt"));
  expect(readFileSync(at as string, "utf8")).toBe("a\nb");
  expect(statSync(at as string).mode & 0o777).toBe(0o600);
  expect(statSync(join(dir, "turn_1")).mode & 0o777).toBe(0o700);
  // JSON is kept as JSON, for the agent's tools to read as such.
  expect(await spill({ text: '{"items":[1]}', call: call("c2"), scope: scope() })).toEndWith("c2.json");
  expect(await spill({ text: "{not json", call: call("c3"), scope: scope() })).toEndWith("c3.txt");
});

test("nothing is kept in a conversation with others than the owner, nor what is too large", async () => {
  const spill = keptResults({ dir, maxChars: 10 });
  expect(await spill({ text: "short", call: call(), scope: scope({ run: "c:someone" }) })).toBeNull();
  expect(await spill({ text: "x".repeat(11), call: call(), scope: scope() })).toBeNull();
  expect(readdirSync(dir)).toEqual([]);
});

test("a turn's files go once they are older than kept, looked at once an hour", async () => {
  let t = Date.now();
  const spill = keptResults({ dir, now: () => t, keepMs: 1000 });
  const first = (await spill({ text: "old", call: call(), scope: scope({ turn: "t1" }) })) as string;
  t += 5000;
  // Within the hour: not looked at again.
  await spill({ text: "new", call: call(), scope: scope({ turn: "t2" }) });
  expect(existsSync(first)).toBe(true);
  t += 3_600_000;
  await spill({ text: "newer", call: call(), scope: scope({ turn: "t3" }) });
  expect(readdirSync(dir).sort()).toEqual(["t3"]);
});
