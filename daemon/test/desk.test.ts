import { Database } from "bun:sqlite";
import { defineTool, ok, s } from "@rien7/agent/tools";
import { afterEach, describe, expect, test } from "bun:test";
import type { Snapshot } from "../../protocol/src/index.ts";
import { type HostedAgent, hostAgent } from "../src/agent.ts";
import { callWords } from "../src/approval-text.ts";
import { parseConfig } from "../src/config.ts";
import { demoRuntime, demoTools } from "../src/demo.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { serveDesk } from "../src/server.ts";

type Maybe<T> = T | false | null | undefined | 0 | "";
const until = async <T>(get: () => Maybe<T> | Promise<Maybe<T>>, what: string, ms = 8000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await get();
    if (v) return v as T;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};

const owner = { id: "owner", name: "Owner" };
let desk: Desk | null = null;
let served: { url: string; stop(): void } | null = null;

const token = "test-token";
const serve = (d: Desk) => {
  served = serveDesk(d, { port: 0, token });
  const headers = { authorization: `Bearer ${token}` };
  return { url: served.url, headers, get: (path: string, init: RequestInit = {}) => fetch(`${served!.url}${path}`, { ...init, headers }) };
};

async function demoAgent(db?: Database): Promise<HostedAgent> {
  let hosted: HostedAgent | null = null;
  const runtime = demoRuntime(() => hosted, 30);
  hosted = await hostAgent({
    id: "work",
    name: "Work",
    owner,
    runtime,
    installation: (await runtime.installation?.()) as never,
    sessionOptions: (conversation) => ({ cwd: process.cwd(), env: { CONVERSATION: conversation } }),
    ...(db ? { db } : {}),
    ...demoTools(),
  });
  return hosted;
}

async function demoDesk(db?: Database): Promise<Desk> {
  const hosted = await demoAgent(db);
  await hosted.start();
  desk = createDesk({ owner, agents: [{ card: { id: "work", name: "Work", host: "here", tone: "blue" }, hosted }], settleMs: 10, tickMs: 200 });
  return desk;
}

afterEach(async () => {
  served?.stop();
  served = null;
  await desk?.close();
  desk = null;
});

describe("desk over the demo runtime", () => {
  test("a text becomes a task; its plan, calls and exchange show; the result comes back in the chat", async () => {
    const d = await demoDesk();
    expect((await d.snapshot()).agents[0]).toMatchObject({ id: "work", online: true, turn: null });
    expect(await d.command({ kind: "text", agent: "work", text: "整理三家报价" })).toEqual({ ok: true });

    const done = await until(async () => (await d.snapshot()).tasks.find((t) => t.status === "done"), "the task is done");
    expect(done.title).toBe("整理三家报价");
    expect(done.plan?.map((s) => s.state)).toEqual(["done", "done", "done"]);
    // Plan writes are the plan, not actions.
    expect(done.actions.map((a) => a.tool).sort()).toEqual(["read_file", "search_files", "write_note"]);
    expect(done.lines.map((l) => l.kind)).toEqual(["brief", "progress", "done"]);

    const chat = await until(async () => {
      const h = await d.history("work", "chat");
      return h.some((m) => m.text.startsWith("「整理三家报价」做完了")) && h;
    }, "the result in the chat");
    expect(chat[0]).toMatchObject({ author: "owner", person: true, text: "整理三家报价" });

    // The lead's two turns (the text, the result) are journaled once each ends.
    const s = await until(async () => {
      const x = await d.snapshot();
      return x.turns.filter((t) => t.outcome).length >= 2 && x;
    }, "two turns journaled");
    expect(s.turns.every((t) => t.agent === "work")).toBe(true);
    // A turn carries what the agent said in it, not the tool's receipt.
    expect(s.turns.map((t) => t.said)).toEqual(expect.arrayContaining(["好，交给一个 worker 去做，做完告诉你", "「整理三家报价」做完了：整理好了「整理三家报价」，要点三条"]));
  });

  test("a question to the owner is an open ask; answering it settles it", async () => {
    const d = await demoDesk();
    await d.command({ kind: "text", agent: "work", text: "周六去吗？" });
    const ask = await until(async () => (await d.snapshot()).asks.find((a) => a.decision.state === "open"), "an open ask");
    expect(ask).toMatchObject({ kind: "agent", title: "周六去吗？", text: true });
    expect(ask.options.find((o) => o.id === ask.recommended)?.label).toBe("好");
    expect(ask.options.map((o) => o.label)).toEqual(["好", "再等等"]);

    const answer = ask.options.find((o) => o.label === "好")?.id ?? "";
    expect(await d.command({ kind: "answer", agent: "work", stream: ask.stream, seq: ask.seq, choice: answer })).toEqual({ ok: true });
    const settled = await until(async () => (await d.snapshot()).asks.find((a) => a.id === ask.id && a.decision.state === "answered"), "answered");
    expect(settled.decision).toMatchObject({ state: "answered", by: "owner" });
    // The ask is not what the agent "said", and the answer starts no task.
    const s = await d.snapshot();
    expect(s.turns.some((t) => t.said?.includes("周六去吗"))).toBe(false);
    await new Promise((r) => setTimeout(r, 300));
    expect((await d.snapshot()).tasks).toEqual([]);
    // Twice is refused, not appended again.
    expect(await d.command({ kind: "answer", agent: "work", stream: ask.stream, seq: ask.seq, choice: answer })).toEqual({ ok: false, error: "already settled" });
  });

  test("a fresh agent lists its chat before anyone wrote in it", async () => {
    const d = await demoDesk();
    expect((await d.snapshot()).streams.map((x) => [x.agent, x.id, x.unread])).toEqual([["work", "chat", 0]]);
  });

  test("a reminder shows with its time", async () => {
    const d = await demoDesk();
    await d.command({ kind: "text", agent: "work", text: "提醒我喝水" });
    const r = await until(async () => (await d.snapshot()).reminders[0], "a reminder");
    expect(r.text).toBe("喝水");
    expect(r.at).toBeGreaterThan(Date.now());
  });

  test("served: snapshot over HTTP, changes over the socket, commands by POST", async () => {
    const d = await demoDesk();
    const api = serve(d);
    const first = (await (await api.get("/snapshot")).json()) as Snapshot;
    expect(first.agents.map((a) => a.id)).toEqual(["work"]);

    const ws = new WebSocket(`${api.url.replace("http", "ws")}/events`, { headers: api.headers } as never);
    const seen: Snapshot[] = [];
    ws.onmessage = (e) => seen.push(JSON.parse(String(e.data)).snapshot);
    await until(() => seen.length > 0, "the first snapshot on the socket");

    const res = await api.get("/command", { method: "POST", body: JSON.stringify({ kind: "text", agent: "work", text: "查一下周报" }) });
    expect(await res.json()).toEqual({ ok: true });
    await until(() => seen.some((s) => s.tasks.length > 0), "a task arrives on the socket");
    expect(await (await api.get("/command", { method: "POST", body: JSON.stringify({ kind: "text", agent: "nobody", text: "x" }) })).json()).toEqual({ ok: false, error: "no agent nobody" });
    const hist = await (await api.get("/history?agent=work&stream=chat")).json();
    expect(Array.isArray(hist)).toBe(true);
    ws.close();
  });
});

describe("memory", () => {
  test("a note the agent wrote shows with its turn; the owner edits and removes lines, never over a change", async () => {
    const d = await demoDesk();
    expect((await d.snapshot()).memory).toEqual([{ agent: "work", notes: 0, lines: 0, updatedAt: null, findings: 0 }]);
    await d.command({ kind: "text", agent: "work", text: "记住：周会改到周三" });
    await until(async () => (await d.snapshot()).memory[0]?.lines === 1, "one line noted");
    await d.command({ kind: "text", agent: "work", text: "记住：报价单放在共享盘" });
    await until(async () => (await d.snapshot()).memory[0]?.lines === 2, "two lines noted");

    const view = await d.memory("work");
    const note = view.notes[0];
    expect(note).toMatchObject({ key: "MEMORY.md", entry: true, title: "记住的事" });
    const line = note?.lines.find((l) => l.text === "- 周会改到周三");
    expect(line?.via?.kind).toBe("turn");
    expect(note?.revisions.map((r) => r.by)).toEqual(["turn", "turn"]);
    const turnIds = new Set((await d.snapshot()).turns.map((t) => t.id));
    expect(turnIds.has(line?.via?.id ?? "")).toBe(true);

    const edit = { key: "MEMORY.md", index: line?.index ?? -1, was: "- 周会改到周三", text: "- 周会改到周四" };
    expect(await d.command({ kind: "memory_edit", agent: "work", edits: [edit] })).toEqual({ ok: true });
    // The same edit again: the line no longer reads as it says.
    expect(await d.command({ kind: "memory_edit", agent: "work", edits: [edit] })).toEqual({ ok: false, error: "changed meanwhile: MEMORY.md" });
    const edited = (await d.memory("work")).notes[0]?.lines.find((l) => l.text === "- 周会改到周四");
    expect(edited?.via?.kind).toBe("owner");
    // An edit keeps what the line said before, and who wrote that.
    expect(edited?.was.map((w) => [w.text, w.by])).toEqual([["- 周会改到周三", "turn"]]);

    const other = (await d.memory("work")).notes[0]?.lines.find((l) => l.text === "- 报价单放在共享盘");
    expect(await d.command({ kind: "memory_edit", agent: "work", edits: [{ key: "MEMORY.md", index: other?.index ?? -1, was: other?.text ?? "", text: null }] })).toEqual({ ok: true });
    const after = await d.memory("work");
    expect(after.notes[0]?.lines.filter((l) => l.kind === "text").map((l) => l.text)).toEqual(["- 周会改到周四"]);
    expect(after.notes[0]?.revisions[0]?.by).toBe("owner");
    await until(async () => (await d.snapshot()).memory[0]?.lines === 1, "the summary follows");

    const api = serve(d);
    const got = (await (await api.get("/memory?agent=work")).json()) as { notes: unknown[] };
    expect(got.notes.length).toBe(1);
    expect((await api.get("/memory?agent=nobody")).status).toBe(404);
  });

  test("notes outlive the process when the agent has a database", async () => {
    const db = new Database(":memory:");
    const first = await demoAgent(db);
    await first.memory.space().write("MEMORY.md", "# 记住的事\n- 用公司邮箱\n", { kind: "owner", id: "o1", author: "owner", at: new Date().toISOString() });
    await first.close();
    const again = await demoAgent(db);
    expect((await again.memory.space().load()).snapshot.get("MEMORY.md")).toContain("用公司邮箱");
    await again.close();
  });
});

describe("grants", () => {
  test("a held call answered 'always' is listed with its answer; taking it back asks again", async () => {
    const d = await demoDesk();
    await d.command({ kind: "text", agent: "work", text: "发：周会改到周三" });
    const ask = await until(async () => (await d.snapshot()).asks.find((a) => a.tool === "post_notice" && a.decision.state === "open"), "the call is held");
    expect(ask.apply).toBe(true);
    // What people read is the host's: the title and the options.
    expect(ask.title).toBe("Work 想发通知「周会改到周三」。会以你的名义发出去");
    expect(ask.options.map((o) => o.label)).toEqual(["允许一次", "以后都允许", "拒绝", "拒绝并停下"]);
    expect(ask.expiresAt).toBe(ask.at + 24 * 3_600_000);
    expect((await d.snapshot()).grants).toEqual([]);

    expect(await d.command({ kind: "answer", agent: "work", stream: ask.stream, seq: ask.seq, choice: "always" })).toEqual({ ok: true });
    const grant = await until(async () => (await d.snapshot()).grants[0], "the grant is listed");
    expect(grant).toMatchObject({ agent: "work", principal: "work", what: "tool:post_notice", tool: "post_notice", by: "owner", ask: { stream: ask.stream, seq: ask.seq, title: ask.title } });

    // Granted: the next one goes without asking.
    await d.command({ kind: "text", agent: "work", text: "发：报价表已更新" });
    await until(async () => (await d.history("work", "chat")).some((m) => m.text === "发出去了：报价表已更新"), "the second notice went without asking");
    expect((await d.snapshot()).asks.filter((a) => a.tool === "post_notice" && a.decision.state === "open")).toEqual([]);

    expect(await d.command({ kind: "revoke_grant", agent: "work", principal: grant.principal, what: grant.what })).toEqual({ ok: true });
    await until(async () => (await d.snapshot()).grants.length === 0, "the grant is gone");
    expect(await d.command({ kind: "revoke_grant", agent: "work", principal: grant.principal, what: grant.what })).toEqual({ ok: false, error: "no such grant" });

    await d.command({ kind: "text", agent: "work", text: "发：第三条" });
    await until(async () => (await d.snapshot()).asks.some((a) => a.tool === "post_notice" && a.decision.state === "open"), "asked again");
  });
});

describe("a held call in words", () => {
  const tool = (title?: string) =>
    defineTool({ name: "send_mail", ...(title ? { title } : {}), description: "d", input: s.object({ to: s.string(), body: s.string().optional(), token: s.string().secret().optional() }), effect: "write", run: () => ok(null) }) as never;
  test("its title and values, never JSON; secrets masked", () => {
    expect(callWords(tool("发邮件"), { to: "c@example.com" })).toBe("发邮件「c@example.com」");
    expect(callWords(tool(), { to: "c@example.com", body: "催一下\n报价" })).toBe("用 send_mail：to c@example.com，body 催一下 报价");
    expect(callWords(tool("发邮件"), { to: "c@example.com", token: "sk-live-abcdef" })).not.toContain("abcdef");
    expect(callWords(tool("发邮件"), {})).toBe("发邮件");
  });
});

describe("config", () => {
  test("refuses what it cannot run", () => {
    expect(() => parseConfig({ owner: { id: "o" }, agents: [] })).toThrow("agents is empty");
    expect(() => parseConfig({ owner: { id: "o" }, agents: [{ id: "Work", name: "w", runtime: "demo" }] })).toThrow("lowercase");
    expect(() => parseConfig({ owner: { id: "o" }, agents: [{ id: "w", name: "w", runtime: "demo", tone: "red" }] })).toThrow("tone");
    expect(parseConfig({ owner: { id: "o" }, agents: [{ id: "w", name: "w", runtime: "claude" }] }).agents[0]?.runtime).toBe("claude");
  });
});
