import { afterEach, describe, expect, test } from "bun:test";
import type { Snapshot } from "../../protocol/src/index.ts";
import { type HostedAgent, hostAgent } from "../src/agent.ts";
import { parseConfig } from "../src/config.ts";
import { demoRuntime } from "../src/demo.ts";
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

async function demoDesk(): Promise<Desk> {
  let hosted: HostedAgent | null = null;
  const runtime = demoRuntime(() => hosted, 30);
  hosted = await hostAgent({
    id: "work",
    name: "Work",
    owner,
    runtime,
    installation: (await runtime.installation?.()) as never,
    sessionOptions: (conversation) => ({ cwd: process.cwd(), env: { CONVERSATION: conversation } }),
  });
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
    served = serveDesk(d, 0);
    const first = (await (await fetch(`${served.url}/snapshot`)).json()) as Snapshot;
    expect(first.agents.map((a) => a.id)).toEqual(["work"]);

    const ws = new WebSocket(`${served.url.replace("http", "ws")}/events`);
    const seen: Snapshot[] = [];
    ws.onmessage = (e) => seen.push(JSON.parse(String(e.data)).snapshot);
    await until(() => seen.length > 0, "the first snapshot on the socket");

    const res = await fetch(`${served.url}/command`, { method: "POST", body: JSON.stringify({ kind: "text", agent: "work", text: "查一下周报" }) });
    expect(await res.json()).toEqual({ ok: true });
    await until(() => seen.some((s) => s.tasks.length > 0), "a task arrives on the socket");
    expect(await (await fetch(`${served.url}/command`, { method: "POST", body: JSON.stringify({ kind: "text", agent: "nobody", text: "x" }) })).json()).toEqual({ ok: false, error: "no agent nobody" });
    const hist = await (await fetch(`${served.url}/history?agent=work&stream=chat`)).json();
    expect(Array.isArray(hist)).toBe(true);
    ws.close();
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
