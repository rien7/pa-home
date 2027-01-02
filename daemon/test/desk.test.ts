import { defineTool, ok, s } from "@rien7/agent/tools";
import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FILE_MAX, type Snapshot } from "../../protocol/src/index.ts";
import { callWords } from "../src/approval-text.ts";
import { parseConfig } from "../src/config.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import type { Host } from "../src/host.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { serveDesk } from "../src/server.ts";
import { makePlace, type Place, until } from "./place.ts";

let desk: Desk | null = null;
let served: { url: string; stop(): void } | null = null;
let place: Place | null = null;

const token = "test-token";
const serve = (d: Desk) => {
  served = serveDesk(d, createRuntimes({ list: [] }), { port: 0, token });
  const headers = { authorization: `Bearer ${token}` };
  return { url: served.url, headers, get: (path: string, init: RequestInit = {}) => fetch(`${served!.url}${path}`, { ...init, headers }) };
};

let host: Host;
/** A desk with one agent, `work`, on the demo runtime. */
async function demoDesk(): Promise<Desk> {
  place = makePlace();
  place.add({ id: "work", name: "Work" });
  host = place.host();
  desk = createDesk({ host, runtimes: createRuntimes({ list: [] }), settleMs: 10, tickMs: 200 });
  await host.idle();
  return desk;
}

afterEach(async () => {
  served?.stop();
  served = null;
  await desk?.close();
  desk = null;
  place?.gone();
  place = null;
});

describe("desk over the demo runtime", () => {
  test("a text becomes a task; its plan, calls and exchange show; the result comes back in the chat", async () => {
    const d = await demoDesk();
    expect((await d.snapshot()).agents[0]).toMatchObject({ id: "work", state: "running", turn: null });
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
    // From a message to the turn that handled it, and what that posted; not what it told its worker.
    const [asked, , result] = chat;
    const handled = s.turns.find((t) => t.read.some((r) => r.stream === "chat" && r.from <= asked!.seq && asked!.seq <= r.to));
    expect(handled?.posted).toEqual([{ stream: "chat", seq: chat[1]!.seq, text: "好，交给一个 worker 去做，做完告诉你" }]);
    expect(s.turns.find((t) => t.posted.some((p) => p.seq === result!.seq))?.posted[0]?.text).toStartWith("「整理三家报价」做完了");
    expect(handled?.firstOutputMs).toBeGreaterThanOrEqual(0);
    expect(handled).not.toHaveProperty("abandoned");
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
    // The turn that asked says that it was a question, and the answer starts no task.
    const s = await d.snapshot();
    expect(s.turns.flatMap((t) => t.posted).filter((p) => p.seq === ask.seq)).toEqual([{ stream: "chat", seq: ask.seq, text: expect.stringContaining("周六去吗") as never, ask: true }]);
    await new Promise((r) => setTimeout(r, 300));
    expect((await d.snapshot()).tasks).toEqual([]);
    // Twice is refused, not appended again.
    expect(await d.command({ kind: "answer", agent: "work", stream: ask.stream, seq: ask.seq, choice: answer })).toMatchObject({ ok: false, code: "settled" });
  });

  test("someone else is answered in their own conversation, and what they ask goes to the owner", async () => {
    const d = await demoDesk();
    expect(await d.command({ kind: "contact_save", agent: "work", contact: { name: "妈妈", description: "", kind: "person", identities: [{ bridge: "telegram", id: "8" }] } })).toEqual({ ok: true });
    const { inbox } = host.agents()[0]!.hosted!;
    await inbox.append("contact:telegram:8", { author: "妈妈", body: { text: "周六来吗？" } }, { basis: null });
    const ask = await until(async () => (await d.snapshot()).asks.find((a) => a.decision.state === "open"), "the owner is asked");
    expect(ask).toMatchObject({ stream: "chat", title: "和「妈妈」的对话 · Work 问你：妈妈问：周六来吗？你回的话它会转告对方" });
    await until(async () => (await d.history("work", "contact:telegram:8")).some((m) => m.text === "我问问，回头告诉你"), "they are answered");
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
    expect(await (await api.get("/command", { method: "POST", body: JSON.stringify({ kind: "text", agent: "nobody", text: "x" }) })).json()).toMatchObject({ ok: false, code: "not_found" });
    const hist = await (await api.get("/history?agent=work&stream=chat")).json();
    expect(Array.isArray(hist)).toBe(true);
    ws.close();
  });
});

describe("a conversation's history", () => {
  test("the newest come first; `before` a seq gives those before it, so a long one is read back in pages; the system's lines say so", async () => {
    const d = await demoDesk();
    const api = serve(d);
    const inbox = host.agents()[0]!.hosted!.inbox;
    const owner = place!.store.owner().id;
    const st = (await inbox.stream("chat"))!;
    await inbox.saveStream({ ...st, members: [...st.members, { id: "approvals", kind: "system", name: "approvals" }] });
    for (let i = 1; i <= 120; i++) await inbox.append("chat", { author: owner, body: { text: `第 ${i}` } }, { basis: null });
    await inbox.append("chat", { author: "approvals", body: { text: "你允许的已经执行了" } }, { basis: null });
    const page = async (q: string) => (await (await api.get(`/history?agent=work&stream=chat&${q}`)).json()) as { seq: number; text: string; system?: true }[];
    const last = await page("limit=50");
    expect(last).toHaveLength(50);
    expect(last.at(-1)).toMatchObject({ text: "你允许的已经执行了", system: true });
    expect(last.at(-2)).not.toHaveProperty("system");
    const before = await page(`limit=50&before=${last[0]!.seq}`);
    expect(before).toHaveLength(50);
    expect(before.at(-1)!.seq).toBeLessThan(last[0]!.seq);
    expect(before.map((m) => m.text)).toContain("第 71");
    // No number, or none that is a seq: the newest.
    expect((await page("limit=5&before=x")).at(-1)!.text).toBe("你允许的已经执行了");
    expect(await page("limit=5&before=1")).toEqual([]);
    // Searched, newest first, every word in any case.
    const found = async (q: string) => ((await (await api.get(`/search?agent=work&stream=chat&q=${encodeURIComponent(q)}&limit=5`)).json()) as { text: string }[]).map((m) => m.text);
    expect(await found("第 11")).toEqual(["第 119", "第 118", "第 117", "第 116", "第 115"]);
    expect(await found("执行")).toEqual(["你允许的已经执行了"]);
    expect(await found("  ")).toEqual([]);
    // Older ones behind a page with no message in it are still found.
    const put = await inbox.append("chat", { author: owner, body: { text: "更早之后" } }, { basis: null });
    const first = "entry" in put ? put.entry.seq : 0;
    for (let i = 0; i < 12; i++) await inbox.append("chat", { author: owner, kind: "event", body: { text: "x" } } as never, { basis: null });
    const behind = await page(`limit=5&before=${first + 13}`);
    expect(behind.at(-1)?.text).toBe("更早之后");
  });
});

describe("files the owner gives", () => {
  test("a file goes in pieces, waits apart, and comes with the owner's message as one the agent may open", async () => {
    const d = await demoDesk();
    const api = serve(d);
    const bytes = new TextEncoder().encode("供应商 C 的报价");
    const put = (q: string, body: Uint8Array) => api.get(`/file?agent=work&size=${bytes.length}&${q}`, { method: "POST", body: body.slice().buffer as ArrayBuffer }).then((r) => r.json());
    const first = await put(`from=0&name=${encodeURIComponent("报价单-C.pdf")}&type=application%2Fpdf`, bytes.slice(0, 6));
    expect(first).toMatchObject({ ok: true });
    // Out of order, or for another file: refused, and what was given stays.
    expect(await put(`from=3&id=${first.id}`, bytes.slice(3))).toMatchObject({ ok: false, code: "invalid" });
    expect(await put(`from=6&id=${first.id}`, bytes.slice(6))).toEqual({ ok: true, id: first.id });
    // Waiting, it is not among the agent's files.
    const files = join(place!.dir, "agents", "work", "files");
    expect(readdirSync(files).filter((f) => !f.startsWith("."))).toEqual([]);

    expect(await d.command({ kind: "text", agent: "work", text: "", files: [first.id] })).toEqual({ ok: true });
    const said = await until(async () => (await d.history("work", "chat")).find((m) => m.author === "owner"), "the owner's message");
    expect(said).toMatchObject({ text: "", files: ["报价单-C.pdf"] });
    // Read back from the message, in pieces; one it did not come with is not there.
    const back = await api.get(`/attachment?agent=work&stream=chat&seq=${said.seq}&index=0&from=0`);
    expect([back.status, back.headers.get("x-size"), new TextDecoder().decode(await back.arrayBuffer())]).toEqual([200, String(bytes.length), "供应商 C 的报价"]);
    expect(new TextDecoder().decode(await (await api.get(`/attachment?agent=work&stream=chat&seq=${said.seq}&index=0&from=6`)).arrayBuffer())).toBe("供应商 C 的报价".slice(2));
    expect((await api.get(`/attachment?agent=work&stream=chat&seq=${said.seq}&index=1&from=0`)).status).toBe(404);
    expect((await api.get(`/attachment?agent=work&stream=chat&seq=${said.seq}&index=-1&from=0`)).status).toBe(400);
    const kept = readdirSync(files).filter((f) => f.endsWith("-报价单-C.pdf"));
    expect(kept).toHaveLength(1);
    expect(readFileSync(join(files, kept[0]!), "utf8")).toBe("供应商 C 的报价");
    // Sent once: it is not there to send again.
    expect(await d.command({ kind: "text", agent: "work", text: "再发一次", files: [first.id] })).toMatchObject({ ok: false, code: "not_found" });
  });

  test("too large, not whole, or for an agent there is not: refused", async () => {
    const d = await demoDesk();
    const api = serve(d);
    const put = (q: string) => api.get(`/file?${q}`, { method: "POST", body: new Uint8Array([1, 2, 3]) }).then((r) => r.json());
    expect(await put(`agent=work&size=${FILE_MAX + 1}&from=0&name=big.bin`)).toMatchObject({ ok: false, code: "too_much" });
    expect(await put(`agent=nobody&size=3&from=0&name=a.txt`)).toMatchObject({ ok: false, code: "not_found" });
    expect(await put(`agent=work&size=3&from=0`)).toMatchObject({ ok: false, code: "invalid" });
    const half = await put(`agent=work&size=6&from=0&name=half.txt`);
    expect(await d.command({ kind: "text", agent: "work", text: "看看", files: [half.id] })).toMatchObject({ ok: false, code: "not_found" });
    expect(await d.command({ kind: "text", agent: "work", text: "看看", files: ["never-given"] })).toMatchObject({ ok: false, code: "not_found" });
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

    const view = await d.memory("home:work");
    const note = view.notes[0];
    expect(note).toMatchObject({ key: "MEMORY.md", entry: true, title: "记住的事" });
    const line = note?.lines.find((l) => l.text === "- 周会改到周三");
    expect(line?.via?.kind).toBe("turn");
    expect(note?.revisions.map((r) => r.by)).toEqual(["turn", "turn"]);
    const turnIds = new Set((await d.snapshot()).turns.map((t) => t.id));
    expect(turnIds.has(line?.via?.id ?? "")).toBe(true);

    const edit = { key: "MEMORY.md", index: line?.index ?? -1, was: "- 周会改到周三", text: "- 周会改到周四" };
    expect(await d.command({ kind: "memory_edit", project: "home:work", edits: [edit] })).toEqual({ ok: true });
    // The same edit again: the line no longer reads as it says.
    expect(await d.command({ kind: "memory_edit", project: "home:work", edits: [edit] })).toMatchObject({ ok: false, code: "changed" });
    const edited = (await d.memory("home:work")).notes[0]?.lines.find((l) => l.text === "- 周会改到周四");
    expect(edited?.via?.kind).toBe("owner");
    // An edit keeps what the line said before, and who wrote that.
    expect(edited?.was.map((w) => [w.text, w.by])).toEqual([["- 周会改到周三", "turn"]]);

    const other = (await d.memory("home:work")).notes[0]?.lines.find((l) => l.text === "- 报价单放在共享盘");
    expect(await d.command({ kind: "memory_edit", project: "home:work", edits: [{ key: "MEMORY.md", index: other?.index ?? -1, was: other?.text ?? "", text: null }] })).toEqual({ ok: true });
    const after = await d.memory("home:work");
    expect(after.notes[0]?.lines.filter((l) => l.kind === "text").map((l) => l.text)).toEqual(["- 周会改到周四"]);
    expect(after.notes[0]?.revisions[0]?.by).toBe("owner");
    await until(async () => (await d.snapshot()).memory[0]?.lines === 1, "the summary follows");

    const api = serve(d);
    const got = (await (await api.get("/memory?project=home:work")).json()) as { notes: unknown[] };
    expect(got.notes.length).toBe(1);
    expect((await api.get("/memory?project=home:nobody")).status).toBe(404);
  });

  test("notes outlive the daemon", async () => {
    const d = await demoDesk();
    await d.command({ kind: "text", agent: "work", text: "记住：用公司邮箱" });
    await until(async () => (await d.snapshot()).memory[0]?.lines === 1, "one line noted");
    await d.close();
    const host = place!.host();
    desk = createDesk({ host, runtimes: createRuntimes({ list: [] }), settleMs: 10, tickMs: 200 });
    await host.idle();
    expect((await desk.memory("home:work")).notes[0]?.lines.some((l) => l.text === "- 用公司邮箱")).toBe(true);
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
    expect(await d.command({ kind: "revoke_grant", agent: "work", principal: grant.principal, what: grant.what })).toMatchObject({ ok: false, code: "not_found" });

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
