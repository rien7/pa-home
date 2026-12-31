// A new agent from another one, or from a template: what it gets, and what not.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { type Command, SELF_MAX, SELF_NOTE, type Snapshot, type StartFrom } from "../../protocol/src/index.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { sealingKey } from "../src/home.ts";
import type { Host } from "../src/host.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { specOf } from "../src/templates.ts";
import { fakeMcp } from "./mcp.ts";
import { makePlace, type Place, until } from "./place.ts";

let place: Place;
let host: Host;
let desk: Desk;
let mcp: ReturnType<typeof fakeMcp>;

const up = async () => {
  host = place.host({ key: sealingKey(place.dir), tryMs: 600, serve: async () => ({ server: { name: "agent", type: "http", url: "http://127.0.0.1:1/mcp" }, setTools() {}, close: async () => {} }) });
  desk = createDesk({ host, runtimes: createRuntimes({ list: [] }), settleMs: 5, tickMs: 50 });
  await host.idle();
};
const send = (c: Command) => desk.command(c);
const ok = async (c: Command) => {
  const r = await send(c);
  expect(r).toMatchObject({ ok: true });
  return r as { agent?: string };
};
const see = <T>(f: (s: Snapshot) => T | false | null | undefined, what: string) => until(async () => f(await desk.snapshot()), what);
const texts = async (agent: string) => (await desk.memory(`home:${agent}`)).notes.flatMap((n) => n.lines.filter((l) => l.kind === "text").map((l) => l.text));
const make = async (name: string, from?: StartFrom) => {
  const { agent } = await ok({ kind: "agent_create", spec: { name, tone: "green", runtime: "demo" }, from });
  await see((s) => s.agents.find((a) => a.id === agent)?.state === "running", `${name} runs`);
  return agent!;
};

beforeEach(async () => {
  place = makePlace();
  mcp = fakeMcp();
  place.add({ id: "work", name: "Work" });
  await up();
  await ok({ kind: "agent_update", agent: "work", version: 1, spec: { name: "Work", tone: "blue", runtime: "demo", model: "m-1", serviceTier: "fast", maxWorkers: 3, approvals: "deny", cwd: place.dir } });
  await host.idle();
  await ok({ kind: "text", agent: "work", text: "记住：用公司邮箱" });
  await see((s) => s.memory[0]?.lines === 1, "it is noted");
  await ok({ kind: "contact_save", agent: "work", contact: { name: "Ann", description: "", kind: "person", identities: [{ bridge: "telegram", id: "telegram:1" }] } });
  await ok({ kind: "plugin_add", agent: "work", plugin: { name: "notes", at: mcp.url, values: [], ask: "always" } });
  await ok({ kind: "plugin_add", agent: "work", plugin: { name: "tracker", at: mcp.url, values: [{ name: "X-Key", value: "synthetic-secret" }], ask: "writes" } });
  await see((s) => s.plugins.length === 2 && s.plugins.every((p) => p.state === "idle"), "both servers are there");
});
afterEach(async () => {
  await desk.close();
  mcp.close();
  place.gone();
});

test("a new agent has another's notes and servers, and nothing of who it talks to or was trusted with", async () => {
  const entry = (await desk.memory("home:work")).notes[0]!;
  await ok({ kind: "memory_edit", project: "home:work", edits: [{ key: entry.key, index: 0, was: null, text: "- 报价先给我看" }] });
  const id = await make("Study", { agent: "work", memory: true, plugins: true });
  expect((await texts(id)).sort()).toEqual((await texts("work")).sort());
  const s = await see((s) => s.plugins.some((p) => p.agent === id && p.name === "notes" && p.state === "idle") && s, "its server is there");
  expect(s.plugins.filter((p) => p.agent === id)).toMatchObject([{ name: "notes", ask: "always" }, { name: "tracker", state: "needs_setup", missing: ["X-Key"], ask: "writes" }]);
  expect(s.contacts.filter((c) => c.agent === id)).toEqual([]);
  expect((await desk.history(id, "chat")).length).toBe(0);
  expect((await desk.actions())[0]).toMatchObject({ agent: { id, name: "Study" }, did: { kind: "agent_create", from: "Work" } });
  // Each its own from here on.
  const note = (await desk.memory(`home:${id}`)).notes.find((n) => n.lines.some((l) => l.text.includes("公司邮箱")))!;
  const line = note.lines.find((l) => l.text.includes("公司邮箱"))!;
  // What the owner wrote is theirs there too; what the agent noted, this one may change.
  expect(note.lines.flatMap((l) => (l.kind === "text" && l.via ? [[l.text, l.via.kind]] : [])).sort()).toEqual([["- 报价先给我看", "owner"], [line.text, "system"]]);
  await ok({ kind: "memory_edit", project: `home:${id}`, edits: [{ key: note.key, index: line.index, was: line.text, text: null }] });
  expect((await texts("work")).join()).toContain("公司邮箱");
});

test("the owner's words that an agent has in another note too are the owner's only where they wrote them", async () => {
  const notesOf = (id: string) => host.agents().find((a) => a.row.id === id)!.hosted!.memory.space();
  const turn = { kind: "turn" as const, id: "t1", author: "agent" as const, at: new Date().toISOString() };
  await ok({ kind: "memory_edit", project: "home:work", edits: [{ key: "MEMORY.md", index: 0, was: null, text: "- 报价先给我看" }] });
  expect(await notesOf("work").write("notes/copy.md", "- 报价先给我看\n", turn)).toMatchObject({ ok: true });
  const id = await make("Study", { agent: "work", memory: true });
  // It may change the copy, as the one it is from may; the line itself stays.
  expect(await notesOf(id).write("notes/copy.md", "- 报价给谁看\n", turn)).toMatchObject({ ok: true });
  expect(await notesOf(id).write("MEMORY.md", "- x\n", turn)).toMatchObject({ ok: false, reason: "guard" });
});

test("only what is asked for comes along", async () => {
  const id = await make("Study", { agent: "work" });
  expect(await texts(id)).toEqual([]);
  expect((await desk.snapshot()).plugins.filter((p) => p.agent === id)).toEqual([]);
});

test("who it is comes along, the notes or not; one made from nothing is who the owner says", async () => {
  await ok({ kind: "memory_edit", project: "home:work", edits: [{ key: SELF_NOTE, index: 0, was: null, text: "- 说话简短" }] });
  const turn = { kind: "turn" as const, id: "t1", author: "agent" as const, at: new Date().toISOString() };
  const work = host.agents().find((a) => a.row.id === "work")!.hosted!.memory.space();
  expect(await work.write(SELF_NOTE, "- 说话简短\n- 先给结论\n", turn)).toMatchObject({ ok: true });
  const whose = async (id: string) => (await desk.memory(`home:${id}`)).notes.find((n) => n.key === SELF_NOTE)?.lines.flatMap((l) => (l.kind === "text" && l.via ? [[l.text, l.via.kind]] : [])) ?? [];
  // From another agent without its notes: who it is, and nothing more.
  const study = await make("Study", { agent: "work" });
  expect(await whose(study)).toEqual([["- 说话简短", "owner"], ["- 先给结论", "system"]]);
  expect((await texts(study)).sort()).toEqual(["- 先给结论", "- 说话简短"]);
  // From a template, the same.
  await ok({ kind: "template_save", agent: "work", name: "简短的" });
  const t = (await desk.snapshot()).templates[0]!;
  expect(await whose(await make("Brief", { template: t.id }))).toEqual([["- 说话简短", "owner"], ["- 先给结论", "system"]]);
  // From nothing: what the owner wrote, a line each, theirs.
  const spec = { name: "Fresh", tone: "green" as const, runtime: "demo" };
  const { agent } = await ok({ kind: "agent_create", spec, self: "- 叫我老板\n\n- 回答先给结论\n" });
  expect(await whose(agent!)).toEqual([["- 叫我老板", "owner"], ["- 回答先给结论", "owner"]]);
  expect(await send({ kind: "agent_create", spec: { ...spec, name: "Long" }, self: "x".repeat(SELF_MAX + 1) })).toMatchObject({ ok: false, code: "invalid", field: "self" });
  expect((await desk.snapshot()).agents.map((a) => a.name)).not.toContain("Long");
});

test("a template keeps an agent as it was, without its place and its secrets, after it is gone and a restart", async () => {
  await ok({ kind: "template_save", agent: "work", name: "  做  研究的 " });
  const [t] = (await desk.snapshot()).templates;
  expect(t).toMatchObject({ name: "做 研究的", spec: { tone: "blue", runtime: "demo", model: "m-1", serviceTier: "fast", maxWorkers: 3, approvals: "deny" }, lines: 1, plugins: ["notes", "tracker"] });
  expect(t!.spec).not.toHaveProperty("cwd");
  // How hard it thinks goes along too (the scripted runtime here takes none to run on).
  expect(specOf({ name: "x", tone: "blue", runtime: "claude", model: "opus", effort: "high", cwd: "/w" })).toEqual({ tone: "blue", runtime: "claude", model: "opus", effort: "high" });
  expect(JSON.stringify(place.store.templates.all())).not.toContain("synthetic-secret");
  expect(await send({ kind: "template_save", agent: "work", name: "做 研究的" })).toMatchObject({ ok: false, code: "taken", field: "name" });
  expect(await send({ kind: "template_save", agent: "work", name: " " })).toMatchObject({ ok: false, code: "invalid", field: "name" });
  const was = await texts("work");
  await ok({ kind: "agent_remove", agent: "work" });
  await desk.close();
  await up();
  const id = await make("Study", { template: t!.id, memory: true, plugins: true });
  expect(await texts(id)).toEqual(was);
  await ok({ kind: "template_remove", template: t!.id });
  expect((await desk.snapshot()).templates).toEqual([]);
  expect(await send({ kind: "template_remove", template: t!.id })).toMatchObject({ ok: false, code: "not_found" });
  expect((await desk.actions()).map((a) => a.did).filter((d) => d.kind.startsWith("template"))).toEqual([{ kind: "template_remove", template: "做 研究的" }, { kind: "template_save", template: "做 研究的" }]);
});

test("one that cannot get what it starts with is not made", async () => {
  expect(await send({ kind: "agent_create", spec: { name: "Study", tone: "green", runtime: "demo" }, from: { template: "9" } })).toMatchObject({ ok: false, code: "not_found" });
  expect(await send({ kind: "agent_create", spec: { name: "Study", tone: "green", runtime: "demo" }, from: { agent: "gone", memory: true } })).toMatchObject({ ok: false, code: "not_found" });
  // A note its memory does not take.
  place.store.templates.add({ name: "broken", at: 1, spec: { tone: "blue", runtime: "demo" }, notes: { "../out.md": "- x" }, owners: {}, plugins: [], packages: [] });
  const broken = place.store.templates.list().find((t) => t.name === "broken")!;
  expect(await send({ kind: "agent_create", spec: { name: "Study", tone: "green", runtime: "demo" }, from: { template: broken.id, memory: true } })).toMatchObject({ ok: false });
  expect((await desk.snapshot()).agents.map((a) => a.id)).toEqual(["work"]);
  expect(readdirSync(join(place.dir, "agents"))).toEqual(["work"]);
  // The next one is made.
  expect(await make("Study")).toMatch(/^study-\d$/);
});
