import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memoryKv } from "@rien7/agent/kit";
import { createJournal } from "@rien7/agent/kit/journal";
import type { Snapshot } from "../../protocol/src/index.ts";
import { PROTOCOL } from "../../protocol/src/index.ts";
import { logPath, openLog } from "../src/log.ts";
import { scrub } from "../src/scrub.ts";
import { lineView } from "../src/memory.ts";
import { collectAgent, entriesAt, grantView, turnView } from "../src/snapshot.ts";
import { forgetMessages } from "../src/forget.ts";
import { until } from "./place.ts";
import { allDown, answer, asked, up } from "./up.ts";

/** Shaped like a key, and nobody's. */
const KEY = `sk-${"aB3".repeat(8)}`;
let dir: string | null = null;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
});
afterEach(allDown);

const base = { turn: "t1", reason: "person", focus: ["chat"], attempt: 1, startedAt: "2026-12-29T10:00:00.000Z", steps: [] };

test("a turn carries what it cost, when the first output came, what kind of error ended it, what it read and posted", () => {
  const v = turnView(
    "work",
    {
      ...base,
      endedAt: "2026-12-29T10:00:09.000Z",
      outcome: "failed",
      failure: 'no such file "/a/b"',
      errorShape: "failed: no such file <text>",
      ms: 9000,
      firstOutputMs: 1200,
      usage: { input: 100, output: 20, cost: 0.03 },
      read: [{ stream: "chat", from: 4, to: 5 }],
      posted: [{ stream: "chat", seq: 6 }, { stream: "chat", seq: 7 }, { stream: "chat", seq: 8 }],
    } as never,
    (_, seq) => (seq === 6 ? { text: "好", ask: false } : seq === 7 ? { text: "去吗？", ask: true } : null),
  );
  expect(v).toMatchObject({ outcome: "failed", errorShape: "failed: no such file <text>", firstOutputMs: 1200, tokens: 120, cost: 0.03, read: [{ stream: "chat", from: 4, to: 5 }] });
  // The last one is too old to be read back.
  expect(v.posted).toEqual([{ stream: "chat", seq: 6, text: "好" }, { stream: "chat", seq: 7, text: "去吗？", ask: true }, { stream: "chat", seq: 8 }]);
  expect(turnView("work", base as never)).toMatchObject({ read: [], posted: [] });
  expect(turnView("work", { ...base, usage: { input: 1, output: 1 } } as never)).not.toHaveProperty("cost");
});

test("a grant says who it is for: the agent, its workers, or one of its conversations with others", () => {
  const of = (principal: string) => grantView("work", { principal, what: "runtime:Bash" } as never);
  expect(of("work")).toEqual({ agent: "work", principal: "work", what: "runtime:Bash", runtime: "Bash" });
  expect(of("work/crew/research")).toMatchObject({ worker: "research" });
  expect(of("work/run/c:妈妈")).toMatchObject({ apart: { contact: "妈妈" } });
  expect(of("work/run/g:contact:telegram:-100")).toMatchObject({ apart: { group: "contact:telegram:-100" } });
  expect(of("work/run/c:妈妈")).not.toHaveProperty("worker");
});

test("a server's tool called through its domain is one step; a call that failed by itself is told", () => {
  const step = (tool: string, outcome: string, summary: string) => ({ kind: "tool", tool, outcome, summary, ms: 1 });
  const seen = (...steps: object[]) => turnView("work", { ...base, steps } as never).steps.map((s) => (s.kind === "tool" ? s.tool : s.kind));
  expect(seen(step("notes-look", "ok", "did look"), step("tool_call", "ok", "did look"))).toEqual(["notes-look"]);
  // The same words, of something else: the kit's own tool before it, or a server's that is not the one just before.
  expect(seen(step("domain_open", "error", "not found"), step("tool_call", "error", "not found"))).toEqual(["domain_open", "tool_call"]);
  expect(seen(step("notes-look", "error", "not found"), step("tool_call", "error", "not found"), step("domain_open", "ok", "{}"), step("tool_call", "error", "not found"))).toEqual(["notes-look", "domain_open", "tool_call"]);
  expect(seen(step("notes-look", "ok", "a"), step("tool_call", "error", "a"))).toEqual(["notes-look", "tool_call"]);
});

test("a line nothing is known of has no source, and no time", () => {
  const raw = { index: 0, raw: "- a", kind: "text" as const, id: "a" };
  const meta = (id: string) => ({ lineId: "a", origin: { kind: "system", id, author: "system", at: "2026-12-29T10:00:00.000Z" } }) as never;
  expect(lineView(raw, meta("unattributed"))).not.toHaveProperty("via");
  expect(lineView(raw, meta("start-1")).via).toMatchObject({ kind: "system", id: "start-1" });
});

test("a turn its process left in the middle is abandoned, not running", async () => {
  const kv = memoryKv();
  const turn = { id: "t1", reason: "person", focus: ["chat"], attempt: 1, startedAt: Date.now(), state: "active" };
  const first = createJournal(kv);
  first.run({ kind: "turn_started", turn, items: [] } as never);
  await first.flush();
  const [running] = await first.list();
  expect(turnView("work", running!)).not.toHaveProperty("abandoned");
  // The process is gone; the next one reads what it left.
  const [left] = await createJournal(kv).list();
  const v = turnView("work", left!);
  expect(v.abandoned).toBe(true);
  expect(v).not.toHaveProperty("outcome");
});

test("what looks like a secret stays in the daemon, whoever said it; what is only good for being used goes through", () => {
  const said = `401 for ${KEY}`;
  const link = "https://t.me/a_bot?start=synthetic-code-0001";
  const s = {
    protocol: PROTOCOL,
    now: 0,
    owner: { id: "owner" },
    removed: [],
    agents: [{ id: "work", problem: { kind: "failed", detail: said }, calls: [{ id: "c", tool: "bash", title: `curl -H "Authorization: Bearer ${KEY}"`, startedAt: 0 }], background: null }],
    asks: [{ title: `run ${KEY}`, options: [], id: "a" }],
    tasks: [{ id: "t", last: said, lines: [{ text: said }], actions: [{ tool: "bash", detail: said }] }],
    turns: [{ id: "t1", failure: said, steps: [{ kind: "tool", tool: "bash", summary: said }], posted: [{ stream: "chat", seq: 1, text: said }] }],
    reminders: [{ text: said }],
    projects: [{ id: "p-1", name: "报价", status: { text: said, at: 0 } }],
    bridges: [{ bridge: "telegram", state: "open", linked: false, connection: { state: "down", since: 0, error: said }, link }],
    plugins: [{ name: "p", detail: said, signIn: { url: "https://example.com/authorize?state=synthetic-1", expiresAt: 0 } }],
    packages: [{ name: "p", servers: [{ name: "s", kind: "command", at: `run --key ${KEY}` }], problems: [{ id: "x", detail: said }] }],
    uses: [{ package: "p", detail: said }],
    parts: [{ id: "server:s", detail: said }],
    runtimes: [{ id: "claude", auth: { state: "unknown", detail: said }, job: { kind: "login", state: "running", url: "https://example.com/device", code: "ABCD-1234", detail: said } }],
    streams: [{ id: "chat", latest: { text: "自己写的话", at: 0, author: "owner" } }],
    backup: { making: false, problem: { at: 0, detail: said } },
    grants: [],
    memory: [],
    contacts: [],
    strangers: [],
    usage: [],
  } as unknown as Snapshot;
  const out = scrub(s);
  expect(JSON.stringify(out)).not.toContain(KEY);
  expect(out.projects[0]).toMatchObject({ name: "报价", status: { text: "401 for •••" } });
  expect(out.turns[0]?.failure).toBe("401 for •••");
  expect(JSON.stringify(out)).toContain(link);
  expect(out.runtimes[0]?.job).toMatchObject({ url: "https://example.com/device", code: "ABCD-1234" });
  expect(out.plugins[0]?.signIn).toEqual(s.plugins[0]!.signIn);
  expect(out.streams).toEqual(s.streams);
  // What was given is as it was: the daemon goes on with it.
  expect(s.turns[0]?.failure).toBe(said);
});

test("nor does it get into the log", () => {
  dir = mkdtempSync(join(tmpdir(), "pa-home-log-"));
  const lines: string[] = [];
  openLog(dir, { echo: (l) => lines.push(l) })(`mcp notes: refused ${KEY}`);
  expect(lines).toEqual(["mcp notes: refused •••"]);
  expect(readFileSync(logPath(dir), "utf8")).not.toContain(KEY);
});

test("what a turn posted keeps its words, and an ask its time, however much was said since", async () => {
  const u = await up();
  await u.turn(async (call) => {
    await call("message_post", { text: "先说一句" });
    await call("ask_person", { question: "周六去吗？", options: ["去", "不去"] });
  });
  await u.send({ kind: "agent_pause", agent: "work" });
  await u.host.idle();
  const owner = u.host.owner().id;
  const says = (n: number) => u.host.use("work", async (h) => {
    for (let i = 0; i < n; i++) await h.inbox.append("chat", { author: owner, body: { text: `第 ${i}` } }, { basis: null });
  });
  // Read now: the desk's own may be from before what was said.
  const read = () => {
    const a = u.host.agents().find((x) => x.row.id === "work")!;
    return collectAgent(a, a.hosted!);
  };
  await says(40);
  const ask = (await read()).asks[0]!;
  expect(ask.title).toBe("周六去吗？");
  expect(Date.now() - ask.at).toBeLessThan(60_000);
  await says(220);
  const part = await read();
  // It waits, so it is still listed.
  expect(part.asks).toEqual([ask]);
  const [said, asked] = part.turns.flatMap((t) => t.posted).filter((p) => p.stream === "chat").sort((a, b) => a.seq - b.seq);
  expect(said).toEqual({ stream: "chat", seq: said!.seq, text: "先说一句" });
  expect(asked).toMatchObject({ text: expect.stringContaining("周六去吗？"), ask: true });
});

test("entries are read by where they are, near ones at once, and one that cannot be read is left out", async () => {
  const reads: number[] = [];
  const history = async (_stream: string, { after = 0, before = Infinity, limit }: { after?: number; before?: number; limit: number }) => {
    reads.push(after + 1);
    if (after === 899) throw new Error("it cannot be read");
    return Array.from({ length: 1000 }, (_, i) => ({ seq: i + 1, text: `${i + 1}` })).filter((e) => e.seq > after && e.seq < before).slice(0, limit) as never;
  };
  const got = await entriesAt({ history }, "chat", [900, 3, 202, 203, 3, 5000]);
  expect([...got].map(([seq, e]) => [seq, e.text])).toEqual([[3, "3"], [202, "202"], [203, "203"]]);
  expect(reads).toEqual([3, 203, 900, 5000]);
  expect(await entriesAt({ history }, "chat", [])).toEqual(new Map());
});

test("what waits for an answer is listed, kept and answered however much was said after it", async () => {
  const u = await up();
  await u.turn(async (call) => await call("message_post", { text: "好" }));
  const h = u.host.agents().find((a) => a.row.id === "work")!.hosted!;
  await u.send({ kind: "memory_edit", project: "home:work", edits: [{ key: "notes/rules.md", index: 0, was: null, text: "- 报价先给我看" }] });
  await u.turn(async (call) => (await call("message_post", { text: "问一下" }), call("memory_ask_owner", { key: "notes/rules.md", old: "- 报价先给我看", new: "- 报价不用给我看" })));
  const ask = await asked(u);
  for (let i = 0; i < 260; i++) await h.inbox.append("chat", { author: "work", body: { text: `第 ${i} 句` } }, { basis: null });
  const seen = await until(async () => (await u.see()).asks.filter((a) => a.id === ask.id), "it is listed");
  expect(seen).toEqual([ask]);
  // Forgetting what is old leaves it, once the agent has caught up.
  await h.inbox.read("work", "chat");
  const later = Date.now() + 1000;
  expect(await forgetMessages({ inbox: h.inbox, agent: "work", tasks: new Set(), before: later, now: later, files: "/nowhere" })).toBeGreaterThan(200);
  expect((await u.see()).asks.filter((a) => a.decision.state === "open")).toEqual([ask]);
  await answer(u, "allow");
  await until(async () => (await h.memory.space().load()).snapshot.get("notes/rules.md")?.includes("- 报价不用给我看"), "it is done");
  // Its answer is new, so it is still there, answered.
  expect((await u.see()).asks.find((a) => a.id === ask.id)).toMatchObject({ seq: ask.seq, at: ask.at, title: ask.title, decision: { state: "answered", choice: "allow" } });
});
