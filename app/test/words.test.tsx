import { expect, test } from "nsh/test";

import type { BridgeView, MemoryLine, TurnView } from "../../protocol/src/index.ts";
import { usual } from "../data/fixture";
import { bridgeLine, bridgeStatus, deafBridges, handledWord, joined, lineSource, money, refusalWord, repeated, routine, turnOf, turnResult, turnStatus } from "../data/words";

const turn = (...steps: { tool: string; summary?: string; outcome?: string }[]): TurnView => ({
  agent: "work",
  id: "t",
  reason: "person",
  focus: ["chat"],
  startedAt: 0,
  endedAt: 1,
  outcome: "completed",
  read: [],
  posted: [],
  steps: steps.map((s) => ({ kind: "tool", outcome: "ok", ...s })),
});

test("what a turn came to is told in the app's words, not in what a tool answers the model", () => {
  expect(turnResult(turn({ tool: "ask_person", summary: "Asked as #2. The answer will come as a reply to it." }))).toBe("问了你一件事");
  expect(turnResult(turn({ tool: "mcp__agent__task_start", summary: "Started." }, { tool: "mcp__agent__task_start", summary: "Started." }, { tool: "message_post", summary: "Sent." }))).toBe("开了 2 个任务");
  expect(turnResult(turn({ tool: "memory_search", summary: "3 results" }))).toBe("做了 1 步");
  expect(turnResult(turn({ tool: "write_file", summary: "写好了周报" }))).toBe("写好了周报");
  expect(turnResult(turn({ tool: "remind", outcome: "error", summary: "bad time" }))).toBe("做了 1 步");
});

test("looking for a tool, or calling one through its domain, is nothing to tell by itself", () => {
  const found = turn({ tool: "domain_open", summary: '{"domain":"notes"}' }, { tool: "notes-add", summary: "记下了" });
  expect(turnResult(found)).toBe("记下了");
  expect(turnResult(turn({ tool: "mcp__agent__domain_open", summary: '{"domain":"notes"}' }, { tool: "tools_search", summary: '{"tools":[]}' }))).toBe("做了 2 步");
});

test("notes that would be too long are told as that", () => {
  expect(refusalWord({ ok: false, error: "refused: quota", code: "too_much" })).toBe("笔记太长或者太多了，装不下。先删掉一些再写");
});

test("a line says who wrote it; one an agent was made with says that", () => {
  const line = (via?: { kind: "turn" | "system"; id: string }): MemoryLine => ({ index: 0, text: "- a", kind: "text", id: "a", ...(via ? { via: { ...via, at: usual.now } } : {}), heard: [], was: [] });
  const said = (via?: { kind: "turn" | "system"; id: string }) => lineSource(line(via), () => "工作 PA", usual.now);
  expect([said({ kind: "turn", id: "t1" }), said({ kind: "system", id: "start-1" }), said({ kind: "system", id: "x" })].map((x) => x.split(" · ")[0])).toEqual(["工作 PA 记下的", "新建时带来的", "系统写的"]);
  // Nothing is known of it: no time either.
  expect(said()).toBe("记录开始前就有");
});

test("what a turn did with projects is told in the app's words", () => {
  const did = (...tools: string[]) => turnResult(turn(...tools.map((tool) => ({ tool, summary: "报价 is open." }))));
  expect(did("project_open")).toBe("打开了项目");
  expect(did("project_propose")).toBe("提议建一个项目");
  expect(did("mcp__agent__project_open", "mcp__agent__project_open")).toBe("打开了 2 个项目");
  expect(did("project_open", "project_status", "project_close")).toBe("写了现状");
  expect(did("project_close")).toBe("做了 1 步");
  expect(did("mcp__agent__todo_list", "mcp__agent__todo_add", "mcp__agent__todo_add")).toBe("记下 2 件待办");
  expect(did("plugin_mount")).toBe("给项目挂上了插件");
});

test("a turn its process left is neither running nor done", () => {
  const { outcome: _, endedAt: __, ...open } = turn({ tool: "read_file", summary: "读了合同" });
  expect([turnStatus(open), turnResult(open)]).toEqual(["live", "进行中"]);
  const left = { ...open, abandoned: true as const };
  expect([turnStatus(left), turnResult(left), handledWord(left)]).toEqual(["held", "停在半路，没做完", "停在半路"]);
  expect(routine(left)).toBe(false);
});

test("what a turn said is its last message, not what it asked", () => {
  const t = { ...turn(), posted: [{ stream: "chat", seq: 2, text: "好" }, { stream: "chat", seq: 3, text: "去吗？", ask: true as const }, { stream: "chat", seq: 4 }] };
  expect(turnResult(t)).toBe("好");
});

test("a message leads to the turn that was given it, or that posted it", () => {
  expect(turnOf(usual, "work", "chat", 36)?.id).toBe("u6b");
  expect(turnOf(usual, "work", "chat", 37)?.id).toBe("u6b");
  expect(turnOf(usual, "work", "chat", 35)).toBeUndefined();
  // Another agent's chat has the same id and its own numbers.
  expect(turnOf(usual, "life", "chat", 36)).toBeUndefined();
});

test("failures of one kind are one, however their text differs; one that came once is not told again", () => {
  const failed = (id: string, startedAt: number, errorShape: string) => ({ ...turn(), id, startedAt, outcome: "failed" as const, failure: `${errorShape} ${id}`, errorShape });
  const got = repeated([failed("a", 1, "x"), failed("b", 5, "y"), failed("c", 3, "x"), failed("d", 4, "x"), turn()]);
  expect(got.map((r) => [r.shape, ...r.turns.map((t) => t.id)])).toEqual([["x", "d", "c", "a"]]);
});

test("a messenger out of reach is told from one where nobody writes", () => {
  const now = usual.now;
  const b = (connection?: BridgeView["connection"], state: BridgeView["state"] = "open"): BridgeView => ({ agent: "work", bridge: "telegram", state, linked: true, ...(connection ? { connection } : {}) });
  const line = (x: BridgeView) => [bridgeStatus(x), bridgeLine(x, now)];
  expect(line(b({ state: "connected", since: now }))).toEqual(["done", "连着，和这里是同一段对话"]);
  expect(line(b({ state: "connecting", since: now }))).toEqual(["live", "正在连"]);
  const since = new Date(2026, 11, 29, 14, 2).getTime();
  const down = b({ state: "down", since: now, downSince: since, failures: 3, retryAt: now + 30_000 });
  expect(line(down)).toEqual(["held", "从 14:02 起连不上，试了 3 次，一直在重试"]);
  // Tried again, it is still out of reach until something answers.
  expect(line(b({ state: "connecting", since: now, downSince: since, failures: 3 }))[0]).toBe("held");
  expect(line(b({ state: "down", since: now, downSince: since, failures: 3, error: "x" }, "expired"))).toEqual(["waiting", "口令失效了，换一个新的"]);
  const deaf = (x: BridgeView) => deafBridges({ ...usual, bridges: [x] }).length;
  expect(deaf(down)).toBe(1);
  expect(deaf(b({ state: "down", since: now, downSince: now - 20_000 }))).toBe(0);
  expect(deaf(b({ state: "connected", since: now }))).toBe(0);
});

test("money is told only as small as it means something", () => {
  expect([0.004, 0.05, 12.345].map(money)).toEqual(["不到 $0.01", "$0.05", "$12.35"]);
});

test("a name is spaced from Chinese only where Latin letters or digits meet it", () => {
  expect(joined("跟", "工作 PA", "说")).toBe("跟工作 PA 说");
  expect(joined("跟", "Work", "说")).toBe("跟 Work 说");
  expect(joined("跟", "小明", "说")).toBe("跟小明说");
  expect(joined("工作 PA", "在这里替你说话")).toBe("工作 PA 在这里替你说话");
  expect(joined("去跟", "工作 PA", "说")).toBe("去跟工作 PA 说");
  expect(joined("", "说")).toBe("说");
});
