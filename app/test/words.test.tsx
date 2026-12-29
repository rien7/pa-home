import { expect, test } from "nsh/test";

import type { TurnView } from "../../protocol/src/index.ts";
import { turnResult } from "../data/words";

const turn = (...steps: { tool: string; summary?: string; outcome?: string }[]): TurnView => ({
  agent: "work",
  id: "t",
  reason: "person",
  focus: ["chat"],
  startedAt: 0,
  endedAt: 1,
  outcome: "completed",
  steps: steps.map((s) => ({ kind: "tool", outcome: "ok", ...s })),
});

test("what a turn came to is told in the app's words, not in what a tool answers the model", () => {
  expect(turnResult(turn({ tool: "ask_person", summary: "Asked as #2. The answer will come as a reply to it." }))).toBe("问了你一件事");
  expect(turnResult(turn({ tool: "mcp__agent__task_start", summary: "Started." }, { tool: "mcp__agent__task_start", summary: "Started." }, { tool: "message_post", summary: "Sent." }))).toBe("开了 2 个任务");
  expect(turnResult(turn({ tool: "memory_search", summary: "3 results" }))).toBe("做了 1 步");
  expect(turnResult(turn({ tool: "write_file", summary: "写好了周报" }))).toBe("写好了周报");
  expect(turnResult(turn({ tool: "remind", outcome: "error", summary: "bad time" }))).toBe("做了 1 步");
});
