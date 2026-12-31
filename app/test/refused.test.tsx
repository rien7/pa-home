import { expect, test } from "nsh/test";

import type { AgentView, Snapshot } from "../../protocol/src/index.ts";
import { usual } from "../data/fixture";
import { fixWord, statusOf } from "../data/words";

/** The first agent of the fixture, on codex, as it is when its runtime will not open its sessions. */
const refusedOn = (over: Partial<AgentView>): Snapshot => ({
  ...usual,
  agents: usual.agents.map((a, i) => (i === 0 ? { ...a, runtime: "codex", turn: null, calls: [], ...over } : a)),
});

test("an agent its runtime will not open a session for says so, and what the runtime said", () => {
  const s = refusedOn({ state: "error", problem: { kind: "runtime_refused", detail: "mcpServers: it keeps them in plain text" } });
  const a = s.agents[0]!;
  expect(statusOf(a, s)).toBe("Codex 不肯这样开会话：mcpServers: it keeps them in plain text");
  // Nothing at the runtime's place fixes it: another runtime, or other settings, do.
  expect(fixWord(a)).toBeNull();
  const plain = refusedOn({ state: "error", problem: { kind: "runtime_refused" } });
  expect(statusOf(plain.agents[0]!, plain)).toBe("Codex 不肯这样开会话");
});
