import { answerAsk, askAt } from "@rien7/agent/kit";
import { createSqliteStore, openMemory } from "@rien7/agent/memory";
import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STATUS_MAX } from "../../protocol/src/index.ts";
import { tar } from "../src/archive.ts";
import { createProjects, firstLine, MOST_OPEN } from "../src/projects.ts";
import { openStore } from "../src/store.ts";
import { makePlace, until } from "./place.ts";
import { allDown, answer, asked, type Call, down, lines, type Up, up, write } from "./up.ts";

afterEach(allDown);

test("there is a project about the owner, one of each agent's own, and those the owner makes", async () => {
  const u = await up();
  const id = await u.make("老房翻新", ["work", "life"]);
  const { projects, agents } = await u.see();
  expect(projects.map((p) => [p.id, p.kind, p.name, p.agents, p.open])).toEqual([
    ["owner", "owner", "Owner", ["work", "life"], true],
    ["home:work", "home", "Work", ["work"], true],
    ["home:life", "home", "Life", ["life"], true],
    [id, "project", "老房翻新", ["work", "life"], false],
  ]);
  expect(projects.at(-1)).toMatchObject({ mounts: [{ plugin: "memory", notes: 0, lines: 0, updatedAt: null, findings: 0 }] });
  expect(projects.at(-1)).not.toHaveProperty("status");
  expect(agents.map((a) => a.projects)).toEqual([[], []]);
});

test("a project has a name of its own and agents that are here", async () => {
  const u = await up();
  const id = await u.make("报价");
  expect(await u.send({ kind: "project_save", name: "报价", agents: [] })).toMatchObject({ ok: false, code: "taken", field: "name" });
  expect(await u.send({ kind: "project_save", name: "  ", agents: [] })).toMatchObject({ ok: false, code: "invalid", field: "name" });
  expect(await u.send({ kind: "project_save", name: "别的", agents: ["nobody"] })).toMatchObject({ ok: false, code: "invalid", field: "agents" });
  expect(await u.send({ kind: "project_save", project: "p-none", name: "别的", agents: [] })).toMatchObject({ ok: false, code: "not_found" });
  expect(await u.send({ kind: "project_archive", project: "home:work" })).toMatchObject({ ok: false, code: "not_found" });
  await u.make("别的");
  expect(await u.send({ kind: "project_save", project: id, name: "别的", agents: ["work"] })).toMatchObject({ ok: false, code: "taken" });
  expect((await u.project("报价")).agents).toEqual(["work"]);
});

test("an agent that takes part in none is told nothing of projects", async () => {
  const u = await up();
  await u.make("老房翻新", ["life"]);
  const { system, input } = await u.turn();
  expect(system + input).not.toContain("老房翻新");
  expect(system).not.toContain("project_open it first");
});

test("a session starts from the list, each with the first line of where it stands", async () => {
  const u = await up();
  await u.make("老房翻新");
  await u.make("报价");
  await u.turn(async (call) => {
    await call("project_open", { project: "老房翻新" });
    expect(await call("project_status", { project: "老房翻新", text: "# 水电改完，等验收\n\n下一步：周四约监理" })).toMatchObject({ ok: true });
  });
  await u.shows((s) => s.projects.find((p) => p.name === "老房翻新")?.status?.text === "水电改完，等验收", "where it stands");
  await u.anew();
  const { system, input } = await u.turn();
  const all = system + input;
  expect(all).toContain("- 老房翻新: 水电改完，等验收");
  expect(all).toContain("- 报价");
  expect(all).not.toContain("周四约监理");
  expect(all).toContain("project_open it first");
});

test("the first line is what says something, short", () => {
  expect(firstLine("\n\n## 等  验收 \nx")).toBe("等 验收");
  expect(firstLine("- [ ] a")).toBe("[ ] a");
  expect(firstLine("---\n")).toBe("---");
  expect(firstLine("字".repeat(100))).toBe(`${"字".repeat(39)}…`);
  expect(firstLine("\n \n")).toBe("");
});

test("opening gives the entry note and where it stands; the app shows it open until it is closed", async () => {
  const u = await up();
  const id = await u.make("老房翻新");
  expect(await write(u, id, "- 预算不超过二十万")).toEqual({ ok: true });
  const { did } = await u.turn((call) => call("project_open", { project: "老房翻新" }));
  expect(did.ok).toBe(true);
  expect(did.text).toContain("- 预算不超过二十万");
  expect(did.text).toContain("nobody wrote where it stands yet");
  const s = await u.shows((s) => s.projects.at(-1)?.open && s, "it is open");
  expect(s.agents.map((a) => a.projects)).toEqual([[id], []]);

  const closed = await u.turn(async (call) => [await call("project_close", { project: "老房翻新" }), await call("project_close", { project: "老房翻新" })]);
  expect(closed.did.map((r) => r.text)).toEqual(["老房翻新 is closed.", "老房翻新 was not open."]);
  await u.shows((s) => !s.projects.at(-1)!.open && !s.agents[0]!.projects.length, "it is closed");
});

test("a name that is not in its list opens nothing, and says what there is", async () => {
  const u = await up();
  await u.make("报价");
  await u.make("别人的", ["life"]);
  const { did } = await u.turn((call) => call("project_open", { project: "别人的" }));
  expect(did).toMatchObject({ ok: false, code: "not_found" });
  expect(did.text).toContain("There are: 报价");
});

test("where a project stands is written as a whole, by one that has it open", async () => {
  const u = await up();
  const id = await u.make("报价");
  const long = (what: string) => Array.from({ length: 60 }, (_, i) => `- ${what} ${i}: ${"字".repeat(20)}`).join("\n");
  const { did } = await u.turn(async (call) => {
    const shut = await call("project_status", { project: "报价", text: "x" });
    await call("project_open", { project: "报价" });
    return [shut, await call("project_status", { project: "报价", text: long("旧") }), await call("project_status", { project: "报价", text: "只剩一行" })];
  });
  expect(did.map((r) => r.ok)).toEqual([false, true, true]);
  expect(did[0]!.text).toContain("project_open it first");
  expect(await lines(u, id)).toEqual(["notes/status.md 只剩一行"]);
  const line = (await u.desk.memory(id)).notes[0]!.lines.find((l) => l.text === "只剩一行");
  expect(line?.via?.kind).toBe("turn");
});

test("the notes of a project are one space for all: what an agent writes goes through the one the app has", async () => {
  const u = await up();
  const id = await u.make("报价", ["work", "life"]);
  const space = await u.host.projects.space(id);
  const wrote: string[] = [];
  const { write, apply } = space;
  Object.assign(space, {
    write: (...a: Parameters<typeof write>) => (wrote.push(a[2].author), write(...a)),
    apply: (...a: Parameters<typeof apply>) => (wrote.push(a[1].author), apply(...a)),
  });
  for (const agent of ["work", "life"])
    await u.turn(async (call) => {
      await call("project_open", { project: "报价" });
      expect(await call("project_status", { project: "报价", text: `${agent} 写的` })).toMatchObject({ ok: true });
    }, agent);
  await u.send({ kind: "memory_edit", project: id, edits: [{ key: "MEMORY.md", index: 0, was: null, text: "- 用含税价" }] });
  expect(wrote).toEqual(["agent", "agent", "owner"]);
  expect(await u.host.projects.space(id)).toBe(space);
});

test("in notes that agents share, each line, what it was and each version has the agent whose turn wrote it", async () => {
  const u = await up();
  const id = await u.make("报价", ["work", "life"]);
  const status = (agent: string, text: string) =>
    u.turn(async (call) => {
      await call("project_open", { project: "报价" });
      expect(await call("project_status", { project: "报价", text })).toMatchObject({ ok: true });
    }, agent);
  await status("work", "- 等第三家的报价单\n- 预算二十万");
  await status("life", "- 等第三家的报价单，周四到\n- 预算二十万");
  await write(u, id, "- 用含税价");
  const [entry, note] = (await u.desk.memory(id)).notes.sort((a, b) => Number(b.entry) - Number(a.entry));
  expect(note!.lines.filter((l) => l.text).map((l) => [l.text, l.via?.agent, l.was.map((w) => w.agent)])).toEqual([
    ["- 等第三家的报价单，周四到", "life", ["work"]],
    ["- 预算二十万", "work", []],
  ]);
  expect(note!.revisions.map((r) => r.agent)).toEqual(["life", "work"]);
  expect(entry!.lines[0]!.via).toMatchObject({ kind: "owner" });
  expect(entry!.lines[0]!.via).not.toHaveProperty("agent");
});

test("the owner writes where a project stands, and an agent may write over it as a whole", async () => {
  const u = await up();
  const id = await u.make("报价");
  const set = (text: string, version: number) => u.send({ kind: "project_status", project: id, text, version });
  const note = async () => (await u.desk.memory(id)).notes.find((n) => n.key === "notes/status.md");
  expect(await set("等第三家\n\n- 周四催一次", 0)).toEqual({ ok: true });
  await u.shows((s) => s.projects.at(-1)!.status?.text === "等第三家", "the list has it");
  expect((await note())!.revisions[0]).toMatchObject({ version: 1, by: "owner" });

  await u.turn(async (call) => {
    expect((await call("project_open", { project: "报价" })).text).toContain("周四催一次");
    expect(await call("project_status", { project: "报价", text: "三家都到了" })).toMatchObject({ ok: true });
  });
  expect(await lines(u, id)).toEqual(["notes/status.md 三家都到了"]);

  // On what they read, not over what came since; and the same the other way round.
  expect(await set("晚了一步", 1)).toMatchObject({ ok: false, code: "changed" });
  expect(await set("选了第二家", 2)).toEqual({ ok: true });
  const { did } = await u.turn((call) => call("project_status", { project: "报价", text: "还在比" }));
  expect(did).toMatchObject({ ok: false, code: "conflict" });
  expect(did.text).toContain("选了第二家");

  const [last] = await u.desk.actions();
  expect(last).toMatchObject({ did: { kind: "project_status", project: "报价", was: "三家都到了", text: "选了第二家" }, undo: true });
  expect(await u.send({ kind: "action_undo", id: last!.id })).toEqual({ ok: true });
  expect(await lines(u, id)).toEqual(["notes/status.md 三家都到了"]);
});

test("where a project stands is emptied, held to its length, and put back only while nobody wrote it since", async () => {
  const u = await up();
  const id = await u.make("报价");
  const set = (text: string, version: number, project = id) => u.send({ kind: "project_status", project, text, version });
  expect(await set("字".repeat(STATUS_MAX + 1), 0)).toMatchObject({ ok: false, code: "invalid" });
  expect(await set("x", 0, "owner")).toMatchObject({ ok: false, code: "not_found" });
  expect(await set("x", 0, "home:work")).toMatchObject({ ok: false, code: "not_found" });
  await set("一", 0);
  await set("", 1);
  expect((await u.desk.memory(id)).notes).toEqual([]);
  const [emptied, first] = await u.desk.actions();
  expect([emptied!.did, first!.undo]).toEqual([{ kind: "project_status", project: "报价", was: "一", text: "" }, undefined]);
  // Nothing is there: as if nobody had written it.
  await u.turn(async (call) => {
    await call("project_open", { project: "报价" });
    expect(await call("project_status", { project: "报价", text: "agent 写的" })).toMatchObject({ ok: true });
  });
  expect(await u.send({ kind: "action_undo", id: emptied!.id })).toMatchObject({ ok: false, code: "changed" });
  const n = (await u.desk.actions()).length;
  await set("agent 写的", 3);
  expect(await u.desk.actions()).toHaveLength(n);
});

test("it is not written over what another agent wrote since", async () => {
  const u = await up();
  const id = await u.make("报价", ["work", "life"]);
  await u.turn((call) => call("project_open", { project: "报价" }));
  await u.turn(async (call) => {
    await call("project_open", { project: "报价" });
    expect(await call("project_status", { project: "报价", text: "Life 写的" })).toMatchObject({ ok: true });
  }, "life");
  const { did } = await u.turn(async (call) => [await call("project_status", { project: "报价", text: "Work 写的" }), await call("project_status", { project: "报价", text: "两边都有" })]);
  expect(did[0]).toMatchObject({ ok: false, code: "conflict" });
  expect(did[0]!.text).toContain("Life 写的");
  expect(did[1]).toMatchObject({ ok: true });
  expect(await lines(u, id)).toEqual(["notes/status.md 两边都有"]);
});

test(`${MOST_OPEN} are open at most; one that is open can be read again`, async () => {
  const u = await up();
  for (let i = 0; i <= MOST_OPEN; i++) await u.make(`项目${i}`);
  const { did } = await u.turn(async (call) => {
    for (let i = 0; i < MOST_OPEN; i++) expect(await call("project_open", { project: `项目${i}` })).toMatchObject({ ok: true });
    const over = await call("project_open", { project: `项目${MOST_OPEN}` });
    const again = await call("project_open", { project: "项目0" });
    await call("project_close", { project: "项目0" });
    return [over, again, await call("project_open", { project: `项目${MOST_OPEN}` })];
  });
  expect(did.map((r) => r.code ?? r.ok)).toEqual(["conflict", true, true]);
  await u.shows((s) => s.agents[0]!.projects.length === MOST_OPEN, "as many are open");
});

test("what is open stays so over a restart of the daemon, and is closed in a new session", async () => {
  const place = makePlace();
  const a = await up(place);
  const id = await a.make("报价");
  await a.turn((call) => call("project_open", { project: "报价" }));
  await down(a);
  const b = await up(place);
  expect((await b.see()).agents[0]!.projects).toEqual([id]);
  await b.turn(async (call) => expect(await call("project_status", { project: "报价", text: "还开着" })).toMatchObject({ ok: true }));
  await b.anew();
  const { did } = await b.turn((call) => call("project_status", { project: "报价", text: "x" }));
  expect(did).toMatchObject({ ok: false, code: "denied" });
  await b.shows((s) => !s.agents[0]!.projects.length, "nothing is open");
});

test("a compaction closes what is open, also in the middle of a turn; what is opened after it stays", async () => {
  const u = await up();
  await u.make("报价");
  await u.make("老房翻新");
  await u.turn(async (call) => {
    await call("project_open", { project: "报价" });
    await call("project_open", { project: "老房翻新" });
  });
  await u.shows((s) => s.agents[0]!.projects.length === 2, "both are open");
  const { did } = await u.turn(async (call) => {
    await u.compacted();
    const shut = await call("project_status", { project: "报价", text: "x" });
    await call("project_open", { project: "报价" });
    return [shut, await call("project_status", { project: "报价", text: "等第三家" })];
  });
  expect(did.map((r) => r.code ?? r.ok)).toEqual(["denied", true]);
  const id = (await u.project("报价")).id;
  await u.shows((s) => s.agents[0]!.projects.join() === id, "only the one opened since is open");
  // Between turns: it is closed by the next one.
  await u.compacted();
  await u.turn();
  await u.shows((s) => !s.agents[0]!.projects.length, "nothing is open");
});

test("what is opened while the context is not known stays open once it is, and is closed with that context", async () => {
  const u = await up();
  const id = await u.make("报价");
  const { engine } = u.host.agents().find((a) => a.row.id === "work")!.hosted!.kit;
  const ledger = engine.ledger;
  const { did } = await u.turn(async (call) => {
    engine.ledger = async () => null;
    const blind = [await call("project_open", { project: "报价" }), await call("project_status", { project: "报价", text: "等第三家" })];
    engine.ledger = ledger;
    return [...blind, await call("project_status", { project: "报价", text: "等第四家" })];
  });
  expect(did.map((r) => r.code ?? r.ok)).toEqual([true, true, true]);
  await u.turn(async (call) => expect(await call("project_status", { project: "报价", text: "都到了" })).toMatchObject({ ok: true }));
  expect((await u.see()).agents[0]!.projects).toEqual([id]);
  // Not known all through the turn it was opened in: it is taken to be the one read first.
  await u.turn(async (call) => {
    await call("project_close", { project: "报价" });
    engine.ledger = async () => null;
    await call("project_open", { project: "报价" });
  });
  engine.ledger = ledger;
  await u.turn(async (call) => expect(await call("project_status", { project: "报价", text: "还开着" })).toMatchObject({ ok: true }));
  await u.compacted();
  const next = await u.turn((call) => call("project_status", { project: "报价", text: "x" }));
  expect(next.did).toMatchObject({ ok: false, code: "denied" });
});

test("a new session that does not come about closes nothing", async () => {
  const u = await up();
  await u.make("报价");
  await u.turn((call) => call("project_open", { project: "报价" }));
  const { kit } = u.host.agents().find((a) => a.row.id === "work")!.hosted!;
  const list = u.host.projects.list;
  // Every source is needed for a new session: without one it is not opened, and the old one goes on.
  u.host.projects.list = () => Promise.reject(new Error("not now"));
  expect(await kit.engine.recycle(kit.conversation, "switch")).toMatchObject({ outcome: "failed" });
  u.host.projects.list = list;
  const { did } = await u.turn((call) => call("project_status", { project: "报价", text: "还开着" }));
  expect(did).toMatchObject({ ok: true });
});

test("a project put away is closed for the agent, which is told once, at its next turn", async () => {
  const u = await up();
  const id = await u.make("报价");
  await u.make("没打开的");
  await u.turn((call) => call("project_open", { project: "报价" }));
  expect(await u.send({ kind: "project_archive", project: id })).toEqual({ ok: true });
  await u.send({ kind: "project_archive", project: (await u.project("没打开的")).id });
  const s = await u.see();
  expect([s.agents[0]!.projects, (await u.project("报价")).archivedAt]).toEqual([[], expect.any(Number)]);

  const next = await u.turn((call) => call("project_open", { project: "报价" }));
  expect(next.did).toMatchObject({ ok: false, code: "not_found" });
  await u.turn();
  expect(u.told("The owner put this project away. It was open and is closed now, and is no longer in your list: 报价")).toBe(1);
  expect(u.told("put this project away")).toBe(1);
});

test("one that is back before the agent's next turn is nothing to tell", async () => {
  const u = await up();
  const id = await u.make("报价");
  await u.turn((call) => call("project_open", { project: "报价" }));
  await u.send({ kind: "project_archive", project: id });
  await u.send({ kind: "project_restore", project: id });
  expect(await u.project("报价")).not.toHaveProperty("archivedAt");
  const next = await u.turn((call) => call("project_open", { project: "报价" }));
  expect(u.told("put this project away")).toBe(0);
  expect(next.did.ok).toBe(true);
});

test("an agent taken off a project has it closed, and is told", async () => {
  const u = await up();
  const id = await u.make("报价", ["work", "life"]);
  await u.turn((call) => call("project_open", { project: "报价" }));
  await u.turn((call) => call("project_open", { project: "报价" }), "life");
  expect(await u.send({ kind: "project_save", project: id, name: "报价", agents: ["life"] })).toMatchObject({ ok: true, project: id });
  expect((await u.see()).agents.map((a) => a.projects)).toEqual([[], [id]]);
  await u.turn();
  await u.turn(undefined, "life");
  expect([u.told("The owner took you off this project"), u.told("took you off", "life")]).toEqual([1, 0]);
});

test("the owner adds, changes and removes lines, which are marked as theirs, and each is undone", async () => {
  const u = await up();
  const id = await u.make("报价");
  expect(await write(u, id, "- 用含税价")).toEqual({ ok: true });
  expect(await write(u, id, "- 三家都问")).toEqual({ ok: true });
  expect(await write(u, "owner", "- 住在杭州")).toEqual({ ok: true });
  expect(await lines(u, id)).toEqual(["MEMORY.md - 用含税价", "MEMORY.md - 三家都问"]);
  expect(await lines(u, "owner")).toEqual(["MEMORY.md - 住在杭州"]);
  const view = await u.desk.memory(id);
  expect(view.project).toBe(id);
  expect(view.notes[0]!.lines.filter((l) => l.text.trim()).map((l) => l.via?.kind)).toEqual(["owner", "owner"]);
  await u.shows((s) => { const m = s.projects.at(-1)!.mounts[0]!; return m.plugin === "memory" && m.notes === 1 && m.lines === 2; }, "its notes are counted");

  const [mine, last] = await u.desk.actions();
  expect(mine).toMatchObject({ did: { kind: "memory_edit", owner: true, lines: [{ was: null, text: "- 住在杭州" }] }, undo: true });
  expect(last).toMatchObject({ did: { kind: "memory_edit", project: "报价", lines: [{ was: null, text: "- 三家都问" }] }, undo: true });
  expect(await u.send({ kind: "action_undo", id: last!.id })).toEqual({ ok: true });
  expect(await lines(u, id)).toEqual(["MEMORY.md - 用含税价"]);
  // The first line of a note began it, and undone the note is gone.
  expect(await u.send({ kind: "action_undo", id: mine!.id })).toEqual({ ok: true });
  expect((await u.desk.memory("owner")).notes).toEqual([]);
  expect(await u.send({ kind: "memory_edit", project: id, edits: [{ key: "MEMORY.md", index: 0, was: "- 别的", text: null }] })).toMatchObject({ ok: false, code: "changed" });
});

test("a line is added where notes may be, as one line", async () => {
  const u = await up();
  const id = await u.make("报价");
  expect(await write(u, id, "x", "../x.md")).toMatchObject({ ok: false, code: "invalid" });
  expect(await write(u, id, "a\nb")).toMatchObject({ ok: false, code: "invalid" });
  expect(await write(u, id, "  ")).toMatchObject({ ok: false, code: "invalid" });
  expect(await write(u, "p-none", "- x")).toMatchObject({ ok: false, code: "not_found" });
  expect(await write(u, id, "- x", "notes/material.md")).toEqual({ ok: true });
  // An agent's own notes too.
  expect(await write(u, "home:work", "- 早上少打扰")).toEqual({ ok: true });
  expect(await lines(u, "home:work")).toEqual(["MEMORY.md - 早上少打扰"]);
  expect((await u.desk.actions())[0]).toMatchObject({ agent: { id: "work" }, did: { kind: "memory_edit" } });
});

test("what the owner does with a project is noted, and undone", async () => {
  const u = await up();
  const id = await u.make("报价");
  expect((await u.desk.actions())[0]).toMatchObject({ did: { kind: "project_add", project: "报价" } });
  expect((await u.desk.actions())[0]).not.toHaveProperty("undo");
  await u.send({ kind: "project_save", project: id, name: "三家报价", agents: ["life"] });
  const [changed] = await u.desk.actions();
  expect(changed).toMatchObject({ did: { kind: "project_change", project: "三家报价", was: "报价", joined: ["Life"], left: ["Work"] }, undo: true });
  expect(await u.send({ kind: "action_undo", id: changed!.id })).toMatchObject({ ok: true });
  expect((await u.project("报价")).agents).toEqual(["work"]);
  const n = (await u.desk.actions()).length;
  await u.send({ kind: "project_save", project: id, name: "报价", agents: ["work"] });
  expect(await u.desk.actions()).toHaveLength(n);
  await u.send({ kind: "project_archive", project: id });
  const [away] = await u.desk.actions();
  expect(away).toMatchObject({ did: { kind: "project_archive", project: "报价" }, undo: true });
  expect(await u.send({ kind: "action_undo", id: away!.id })).toMatchObject({ ok: true });
  expect(await u.project("报价")).not.toHaveProperty("archivedAt");
});

test("a removed agent takes part again when it is back", async () => {
  const u = await up();
  const id = await u.make("报价", ["work", "life"]);
  await u.send({ kind: "agent_remove", agent: "work" });
  await u.host.idle();
  expect((await u.project("报价")).agents).toEqual(["life"]);
  expect(await u.send({ kind: "project_save", project: id, name: "三家报价", agents: ["life"] })).toMatchObject({ ok: true });
  await u.send({ kind: "agent_restore", agent: "work" });
  await u.host.idle();
  expect((await u.project("三家报价")).agents.sort()).toEqual(["life", "work"]);
});

test("a backup of everything has the projects, with who wrote each line; one that is not here comes back", async () => {
  const a = await up();
  const id = await a.make("报价", ["work", "life"]);
  await write(a, id, "- 用含税价");
  await write(a, "owner", "- 住在杭州");
  await a.turn(async (call) => {
    await call("project_open", { project: "报价" });
    await call("project_status", { project: "报价", text: "等第三家" });
  });
  const old = await a.make("旧的");
  await a.send({ kind: "project_archive", project: old });
  expect(await a.send({ kind: "backup_make" })).toEqual({ ok: true });
  const { path } = (await until(async () => (await a.see()).backup.last, "it is made"))!;

  const place = makePlace();
  place.add({ id: "other", name: "Other" });
  const b = await up(place);
  const taken = await b.make("报价", ["other"]);
  expect(await b.send({ kind: "backup_restore", path, settings: true })).toEqual({ ok: true });
  await b.host.idle();
  const s = await b.see();
  expect(s.projects.filter((p) => p.kind === "project").map((p) => [p.id, p.name, p.agents, !!p.archivedAt])).toEqual([
    [taken, "报价", ["other"], false],
    [id, "报价 2", ["work", "life"], false],
    [old, "旧的", ["work"], true],
  ]);
  expect(s.agents.every((x) => !x.projects.length)).toBe(true);
  expect(await lines(b, "owner")).toEqual(["MEMORY.md - 住在杭州"]);
  const notes = (await b.desk.memory(id)).notes.flatMap((n) => n.lines.filter((l) => l.text.trim()).map((l) => [l.text, l.via?.kind, l.via?.agent]));
  expect(notes).toEqual([["- 用含税价", "owner", undefined], ["等第三家", "turn", "work"]]);

  // What was not here is noted, and has nothing to go back to.
  const noted = (await b.desk.actions()).filter((x) => x.did.kind === "backup_restore" && !x.agent);
  expect(noted.map((x) => [x.did, x.undo])).toEqual([
    [{ kind: "backup_restore", madeAt: expect.any(Number), project: "旧的" }, undefined],
    [{ kind: "backup_restore", madeAt: expect.any(Number), project: "报价 2" }, undefined],
    [{ kind: "backup_restore", madeAt: expect.any(Number), owner: true }, undefined],
  ]);
}, 15_000);

test("a project that is here is replaced by the one in the backup, after an export, and that is undone", async () => {
  const u = await up();
  const id = await u.make("报价", ["work", "life"]);
  const same = await u.make("没动过的");
  await write(u, id, "- 用含税价");
  await write(u, "owner", "- 住在杭州");
  await u.turn(async (call) => {
    await call("project_open", { project: "报价" });
    await call("project_status", { project: "报价", text: "等第三家" });
  });
  await u.send({ kind: "backup_make" });
  const { path, at } = (await until(async () => (await u.see()).backup.last, "it is made"))!;

  await write(u, id, "- 新的一行");
  await write(u, "owner", "- 不吃香菜");
  await u.send({ kind: "project_save", project: id, name: "三家报价", agents: ["life"] });
  await u.turn(async (call) => {
    await call("project_open", { project: "三家报价" });
    await call("project_status", { project: "三家报价", text: "三家都到了" });
  }, "life");
  const now = await lines(u, id);
  const before = (await u.desk.actions()).length;

  // Only the projects: agents that are replaced start anew, and have nothing open to be told of.
  expect(await u.send({ kind: "backup_restore", path, agents: [], settings: true })).toEqual({ ok: true });
  const p = await u.project("报价");
  expect([p.id, p.agents, p.open]).toEqual([id, ["work", "life"], false]);
  expect((await lines(u, id)).sort()).toEqual(["MEMORY.md - 用含税价", "notes/status.md 等第三家"]);
  expect(await lines(u, "owner")).toEqual(["MEMORY.md - 住在杭州"]);
  const did = (await u.desk.actions()).slice(0, -before);
  expect(did.map((x) => [x.did, x.undo])).toEqual([
    [{ kind: "backup_restore", madeAt: expect.any(Number), project: "报价" }, true],
    [{ kind: "backup_restore", madeAt: expect.any(Number), owner: true }, true],
  ]);
  expect(Math.abs((did[0]!.did as { madeAt: number }).madeAt - at)).toBeLessThan(1000);
  expect((await u.project("没动过的")).id).toBe(same);

  // The agent had it open: it is closed, and told so once. What it knew of it is no base to write on.
  const next = await u.turn((call) => call("project_status", { project: "报价", text: "x" }), "life");
  expect(next.did).toMatchObject({ ok: false, code: "denied" });
  await u.turn(undefined, "life");
  expect(u.told("The owner put this project back to how it was in a backup", "life")).toBe(1);

  // What was replaced is among the archives, by what it is.
  const kept = (await u.desk.backups()).filter((x) => x.of === "project");
  expect(kept.map((x) => x.project).sort((a, b) => a!.kind.localeCompare(b!.kind))).toEqual([{ kind: "owner", name: "" }, { kind: "project", name: "三家报价" }]);

  for (const x of did) expect(await u.send({ kind: "action_undo", id: x.id })).toEqual({ ok: true });
  expect((await u.project("三家报价")).agents).toEqual(["life"]);
  expect(await lines(u, id)).toEqual(now);
  expect(await lines(u, "owner")).toEqual(["MEMORY.md - 住在杭州", "MEMORY.md - 不吃香菜"]);
  const status = (await u.desk.memory(id)).notes.find((n) => n.key === "notes/status.md");
  expect(status!.revisions.map((r) => r.agent)).toEqual(["life", "work"]);
  // Notes are written on as before.
  expect(await write(u, id, "- 又一行")).toEqual({ ok: true });
}, 15_000);

test("a replaced project stays so over a restart; a damaged archive replaces nothing", async () => {
  const place = makePlace();
  const a = await up(place);
  const id = await a.make("报价");
  await write(a, id, "- 旧的");
  await a.send({ kind: "backup_make" });
  const { path } = (await until(async () => (await a.see()).backup.last, "it is made"))!;
  await write(a, id, "- 新的");
  await a.send({ kind: "backup_restore", path, agents: [], settings: true });
  await down(a);
  const b = await up(place);
  expect(await lines(b, id)).toEqual(["MEMORY.md - 旧的"]);
  const { path: kept } = (await b.desk.backups()).find((x) => x.of === "project")!;
  const dir = mkdtempSync(join(tmpdir(), "pa-damaged-"));
  try {
    await tar(["-xzf", kept, "-C", dir]);
    writeFileSync(join(dir, "notes.json"), "{");
    const bad = join(dir, "p-20261229-000000.tar.gz");
    await tar(["-czf", bad, "-C", dir, "project.json", "notes.json"]);
    expect(await b.send({ kind: "backup_restore", path: bad })).toMatchObject({ ok: false, code: "invalid", field: "backup" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  expect(await lines(b, id)).toEqual(["MEMORY.md - 旧的"]);
}, 15_000);

test("a backup in which a project has an id that is none brings nothing back, and writes nowhere", async () => {
  const u = await up();
  const id = await u.make("报价");
  await write(u, id, "- 旧的");
  await write(u, "owner", "- 住在杭州");
  await u.send({ kind: "backup_make" });
  const { path } = (await until(async () => (await u.see()).backup.last, "it is made"))!;
  await write(u, id, "- 新的");
  await write(u, "owner", "- 不吃香菜");
  const dir = mkdtempSync(join(tmpdir(), "pa-forged-"));
  const all = async () => ({ projects: u.host.projects.all(), notes: await lines(u, id), owner: await lines(u, "owner"), exports: existsSync(join(u.place.dir, "exports")) ? readdirSync(join(u.place.dir, "exports")) : [], around: readdirSync(u.place.dir).sort(), agents: u.host.agents().map((a) => a.row) });
  /** The same archive, with this for its projects. */
  const forged = async (f: (kept: { owner: object; projects: { id: unknown }[] }) => void) => {
    await tar(["-xf", path, "-C", dir]);
    const kept = JSON.parse(readFileSync(join(dir, "projects.json"), "utf8"));
    f(kept);
    writeFileSync(join(dir, "projects.json"), JSON.stringify(kept));
    const to = join(tmpdir(), `pa-home-20261229-000000-${crypto.randomUUID()}.tar`);
    // In the order they were in.
    await tar(["-cf", to, "-C", dir, ...(await tar(["-tf", path])).trim().split("\n")]);
    return to;
  };
  const made: string[] = [];
  try {
    const before = await all();
    for (const bad of ["../../x", "home:work", "owner", "p-", "p-a/../../x", "", null, ["p-abc"]]) {
      const to = await forged((k) => void (k.projects[0]!.id = bad));
      made.push(to);
      // With its agents too: none of them is replaced either.
      expect(await u.send({ kind: "backup_restore", path: to, settings: true })).toMatchObject({ ok: false, code: "invalid", field: "backup" });
      expect(await all()).toEqual(before);
    }
    // What is about the owner is that, whatever it says it is.
    const to = await forged((k) => void Object.assign(k.owner, { id: "../../x" }));
    made.push(to);
    expect(await u.send({ kind: "backup_restore", path: to, agents: [], settings: true })).toEqual({ ok: true });
    expect([await lines(u, "owner"), await lines(u, id)]).toEqual([["MEMORY.md - 住在杭州"], ["MEMORY.md - 旧的"]]);
    expect(u.host.projects.all().map((p) => p.id)).toEqual([id]);
    expect(readdirSync(join(u.place.dir, "exports")).filter((f) => !/^(owner|p-[a-z0-9]+)-[-0-9]+\.tar\.gz$/.test(f))).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    for (const f of made) rmSync(f, { force: true });
  }
}, 20_000);

/** A turn's whole context, as it was given. */
const all = (t: { system: string; input: string }) => t.system + t.input;
const memory = (call: Call, tool: string, input: object) => call(`memory_${tool}`, input);

test("what is about the owner is in every agent's opening, and an agent writes there for all", async () => {
  const u = await up();
  await write(u, "owner", "- 住在杭州");
  await u.anew();
  const first = await u.turn(async (call) => {
    const has = await memory(call, "read", { space: "owner", key: "MEMORY.md" });
    const wrote = await memory(call, "edit", { space: "owner", key: "MEMORY.md", old: "- 住在杭州", new: "- 住在杭州\n- 周日不约人" });
    return [has, wrote];
  });
  expect(all(first)).toContain("- 住在杭州");
  expect(all(first)).toContain("memory.owner.entry");
  expect(first.did).toMatchObject([{ ok: true, text: expect.stringContaining("住在杭州") }, { ok: true }]);
  const { notes } = await u.desk.memory("owner");
  expect(notes[0]!.lines.filter((l) => l.text).map((l) => [l.text, l.via?.kind, l.via?.agent])).toEqual([
    ["- 住在杭州", "owner", undefined],
    ["- 周日不约人", "turn", "work"],
  ]);
  // The other has it in the session it opens, and is told of a later change in it.
  await u.anew("life");
  expect(all(await u.turn(undefined, "life"))).toContain("- 周日不约人");
  await write(u, "owner", "- 不吃香菜");
  await u.turn(undefined, "life");
  await until(() => u.told("- 不吃香菜", "life") === 1, "it is told");
  // Its own notes are not among them.
  await u.turn((call) => memory(call, "write", { key: "MEMORY.md", content: "- 先列提纲\n" }));
  expect(await lines(u, "home:work")).toEqual(["MEMORY.md - 先列提纲"]);
  expect((await lines(u, "owner")).join()).not.toContain("提纲");
});

test("an agent reads and writes the notes of a project while it is open, and only then", async () => {
  const u = await up();
  const id = await u.make("报价", ["work", "life"]);
  await u.make("别人的", ["life"]);
  const note = { space: "报价", key: "notes/suppliers.md" };
  const { did } = await u.turn(async (call) => {
    const shut = await memory(call, "write", { ...note, content: "- 甲：含税\n" });
    await call("project_open", { project: "报价" });
    const open = await memory(call, "write", { ...note, content: "- 甲：含税\n" });
    const not = await memory(call, "read", { space: "别人的", key: "MEMORY.md" });
    const found = await memory(call, "search", { space: "报价", q: "含税" });
    await call("project_close", { project: "报价" });
    return [shut, open, not, found, await memory(call, "read", note)];
  });
  expect(did.map((r) => r.code ?? r.ok)).toEqual(["denied", true, "not_found", true, "denied"]);
  expect(did[0]!.text).toContain("project_open it first");
  // Whose project it is not in is no more than a name it made up.
  expect(did[2]!.text).not.toContain("project_open");
  expect(did[3]!.text).toContain("甲：含税");
  const [line] = (await u.desk.memory(id)).notes.find((n) => n.key === note.key)!.lines;
  expect(line!.via).toMatchObject({ kind: "turn", agent: "work" });
  const { did: next } = await u.turn(async (call) => {
    const opened = await call("project_open", { project: "报价" });
    // The context it was opened in is over, in the middle of the turn.
    await u.compacted();
    return [opened, await memory(call, "read", note)];
  });
  expect(next[0]!.text).toContain("Other notes: notes/suppliers.md");
  expect(next[1]).toMatchObject({ ok: false, code: "denied" });
});

test("a project called as the space about the owner is told apart from it", async () => {
  const u = await up();
  const id = await u.make("owner");
  const { did } = await u.turn(async (call) => {
    const opened = await call("project_open", { project: "owner (project)" });
    return [opened, await memory(call, "write", { space: "owner (project)", key: "MEMORY.md", content: "- 这是项目\n" }), await memory(call, "write", { space: "owner", key: "MEMORY.md", content: "- 这是主人\n" })];
  });
  expect(did.map((r) => r.ok)).toEqual([true, true, true]);
  expect([await lines(u, id), await lines(u, "owner")]).toEqual([["MEMORY.md - 这是项目"], ["MEMORY.md - 这是主人"]]);
});

test("a session is told what others change in the notes it was given, not what it wrote itself", async () => {
  const u = await up();
  const id = await u.make("报价", ["work", "life"]);
  await write(u, id, "- 用含税价");
  await u.turn(async (call) => {
    await call("project_open", { project: "报价" });
    await call("project_status", { project: "报价", text: "等第三家" });
  });
  const own = await u.turn();
  expect(own.input).not.toContain("memory.spaces.changed");
  await write(u, id, "- 三家都要问到");
  await u.turn(async (call) => {
    await call("project_open", { project: "报价" });
    await call("project_status", { project: "报价", text: "三家都到了\n\n明天比价" });
  }, "life");
  const { input, did } = await u.turn(async (call) => {
    // It has only been told: what it writes goes by what it read.
    const early = await call("project_status", { project: "报价", text: "x" });
    return [early, await call("project_status", { project: "报价", text: "明天比价，周五定" })];
  });
  expect(input).toContain("- 三家都要问到");
  expect(input).toContain("明天比价");
  expect(did.map((r) => r.code ?? r.ok)).toEqual(["conflict", true]);
});

test("where a project stands is written one way; read with the memory tools it may be written over", async () => {
  const u = await up();
  const id = await u.make("报价", ["work", "life"]);
  const key = "notes/status.md";
  await u.turn((call) => call("project_open", { project: "报价" }));
  await u.send({ kind: "project_status", project: id, text: "你写的", version: 0 });
  const { did } = await u.turn(async (call) => [
    await memory(call, "write", { space: "报价", key, content: "x\n" }),
    await memory(call, "delete", { space: "报价", key }),
    await memory(call, "read", { space: "报价", key }),
    await call("project_status", { project: "报价", text: "agent 接着写" }),
  ]);
  expect(did.map((r) => r.code ?? r.ok)).toEqual(["denied", "denied", true, true]);
  expect(did[0]!.text).toContain("project_status");
});

test("no write takes much out of a project's notes at once, but for where it stands; nor out of those about the owner", async () => {
  const u = await up();
  await u.make("报价");
  const long = Array.from({ length: 20 }, (_, i) => `- 第 ${i} 条：${"这一条说的是一件具体的事情".repeat(3)} ${i * 7919}`).join("\n");
  const { did } = await u.turn(async (call) => {
    await call("project_open", { project: "报价" });
    const out = [];
    for (const space of ["报价", "owner"]) {
      out.push(await memory(call, "write", { space, key: "notes/a.md", content: `${long}\n` }));
      out.push(await memory(call, "write", { space, key: "notes/a.md", content: "- 没了\n" }));
      out.push(await memory(call, "delete", { space, key: "notes/a.md" }));
    }
    out.push(await call("project_status", { project: "报价", text: long }));
    out.push(await call("project_status", { project: "报价", text: "都办完了" }));
    return out;
  });
  expect(did.map((r) => r.code ?? r.ok)).toEqual([true, "held", "held", true, "held", "held", true, true]);
});

test("a line the owner wrote is changed only once they agree, and then in their name", async () => {
  const u = await up();
  const id = await u.make("老房翻新");
  await write(u, id, "- 总预算二十万，超过要先问我");
  const change = { space: "老房翻新", key: "MEMORY.md", old: "总预算二十万，超过要先问我", new: "总预算二十五万，超过要先问我" };
  const { did } = await u.turn(async (call) => {
    await call("project_open", { project: "老房翻新" });
    return [await memory(call, "edit", { space: "老房翻新", key: "MEMORY.md", old: "二十万", new: "二十五万" }), await memory(call, "ask_owner", change)];
  });
  expect(did.map((r) => r.code)).toEqual(["denied", "held"]);
  expect(did[0]!.text).toContain("总预算二十万");
  const ask = await asked(u);
  expect(ask).toMatchObject({ agent: "work", stream: "chat", kind: "tool", title: "Work 想改你写在「老房翻新」里的一条，把「总预算二十万，超过要先问我」改成「总预算二十五万，超过要先问我」" });
  // No lasting grant: each one is asked about.
  expect(ask.options.map((o) => o.label)).toEqual(["改", "不改", "不改，并停下"]);
  expect(await lines(u, id)).toEqual(["MEMORY.md - 总预算二十万，超过要先问我"]);

  // Closed meanwhile, as in a new session: it was asked for, and is done.
  await u.anew();
  await answer(u, "allow");
  await until(async () => (await lines(u, id))[0] === "MEMORY.md - 总预算二十五万，超过要先问我", "it is changed");
  const [line] = (await u.desk.memory(id)).notes[0]!.lines;
  expect(line).toMatchObject({ via: { kind: "owner" }, was: [{ text: "- 总预算二十万，超过要先问我", by: "owner" }] });
  await until(() => u.told("Changed, as the owner agreed.") === 1, "it is told");
  // The agent is told what the call came to; the owner reads what was done, and that apart.
  const told = (await u.desk.history("work", "chat")).find((m) => m.text.startsWith("你允许的 改笔记 已经执行了"));
  expect(told).toMatchObject({ text: "你允许的 改笔记 已经执行了" });
  expect(told!.result).toContain("Changed, as the owner agreed.");
  expect((await u.see()).streams.find((x) => x.id === "chat")?.latest?.text).not.toContain("Changed, as the owner agreed.");
});

test("refused, or changed before the answer, a line of the owner's stays", async () => {
  const u = await up();
  await write(u, "owner", "- 住在杭州");
  const ask = (input: object) => u.turn((call) => memory(call, "ask_owner", { space: "owner", key: "MEMORY.md", ...input }));
  expect((await ask({ old: "- 住在杭州" })).did).toMatchObject({ code: "held" });
  const no = await answer(u, "deny");
  expect([no.title, ...no.options.map((o) => o.label)]).toEqual(["Work 想删掉你写在「我」里的一条：「住在杭州」", "删掉", "不删", "不删，并停下"]);
  await until(async () => !(await u.see()).asks.some((a) => a.decision.state === "open"), "it is settled");
  expect(await lines(u, "owner")).toEqual(["MEMORY.md - 住在杭州"]);

  expect((await ask({ old: "住在杭州", new: "住在上海" })).did).toMatchObject({ code: "held" });
  await asked(u);
  await u.send({ kind: "memory_edit", project: "owner", edits: [{ key: "MEMORY.md", index: 0, was: "- 住在杭州", text: "- 住在苏州" }] });
  await answer(u, "allow");
  await until(() => u.told("has no such line") > 0, "it is told");
  expect(await lines(u, "owner")).toEqual(["MEMORY.md - 住在苏州"]);
});

test("the owner is asked only about a line of theirs, and that is there", async () => {
  const u = await up();
  await write(u, "home:work", "- 报价先给我看");
  await u.make("别人的", ["life"]);
  const { did } = await u.turn(async (call) => {
    await memory(call, "edit", { key: "MEMORY.md", old: "- 报价先给我看", new: "- 报价先给我看\n- 我自己记的" });
    const ask = (input: object) => memory(call, "ask_owner", { key: "MEMORY.md", old: "- 报价先给我看", ...input });
    // The same words in a note of its own are its own there.
    await memory(call, "write", { key: "notes/copy.md", content: "- 报价先给我看\n" });
    return [await ask({ key: "notes/copy.md" }), await ask({ old: "- 我自己记的", new: "- 别的" }), await ask({ old: "- 没有这条" }), await ask({ key: "notes/x.md" }), await ask({ new: "两\n行" }), await ask({ new: "* 报价先给我看" }), await ask({ space: "别人的" })];
  });
  expect(did.map((r) => r.code)).toEqual(Array(7).fill("denied"));
  expect(did.slice(0, 2).map((r) => r.text.includes("change it yourself"))).toEqual([true, true]);
  expect((await u.see()).asks).toEqual([]);

  // Begun by what someone else wrote, it is still the owner who is asked, in their own chat.
  const { inbox, owner } = u.host.agents().find((a) => a.row.id === "work")!.hosted!;
  await inbox.saveStream({ id: "ann", kind: "chat", members: [{ id: "ann", kind: "person", name: "Ann" }, { id: owner, kind: "person" }, { id: "work", kind: "agent" }], bindings: [] });
  const there = await u.turn((call) => memory(call, "ask_owner", { key: "MEMORY.md", old: "- 报价先给我看" }), "work", () => inbox.append("ann", { author: "ann", body: { text: "hi" }, mentions: ["work"] }, { basis: null }));
  expect(there.did).toMatchObject({ code: "held" });
  const at = async (stream: string) => (await inbox.history(stream, { limit: 20 })).filter((x) => JSON.stringify(x).includes("报价先给我看")).length;
  expect([await at("chat"), await at("ann")]).toEqual([1, 0]);
});

test("an ask about a line is still good after a restart", async () => {
  const place = makePlace();
  const a = await up(place);
  await write(a, "home:work", "- 报价先给我看");
  await a.turn((call) => memory(call, "ask_owner", { key: "MEMORY.md", old: "- 报价先给我看", new: "- 报价先给我看，两万以下不用" }));
  expect((await asked(a)).title).toBe("Work 想改你写在它记忆里的一条，把「报价先给我看」改成「报价先给我看，两万以下不用」");
  await down(a);
  const b = await up(place);
  await answer(b, "allow");
  await until(async () => (await lines(b, "home:work"))[0] === "MEMORY.md - 报价先给我看，两万以下不用", "it is changed");
});

test("a line is shown as the owner's, and as protected, only where they wrote it; in another note it is whose it is there", async () => {
  const u = await up();
  const id = await u.make("报价");
  await write(u, id, "- 两万以下不用问");
  await u.turn(async (call) => {
    await call("project_open", { project: "报价" });
    await memory(call, "write", { space: "报价", key: "notes/rules.md", content: "- 两万以下不用问\n- 先问甲\n" });
    // Written again around it: it is still from the first time.
    await memory(call, "edit", { space: "报价", key: "notes/rules.md", old: "- 先问甲", new: "- 先问乙" });
  });
  // The other way round: the owner writes what the agent had noted first.
  await write(u, id, "- 先问乙", "notes/order.md");
  await u.send({ kind: "project_status", project: id, version: 0, text: "等报价" });
  const seen = Object.fromEntries((await u.desk.memory(id)).notes.map((n) => [n.key, n.lines.filter((l) => l.text.trim()).map((l) => [l.text, l.via?.kind, l.via?.agent, l.protected])]));
  expect(seen).toEqual({
    "MEMORY.md": [["- 两万以下不用问", "owner", undefined, true]],
    "notes/rules.md": [["- 两万以下不用问", "turn", "work", undefined], ["- 先问乙", "turn", "work", undefined]],
    "notes/order.md": [["- 先问乙", "owner", undefined, true]],
    // Anyone writes over it, though it is the owner's.
    "notes/status.md": [["等报价", "owner", undefined, undefined]],
  });
  // As the kit has it.
  const { did } = await u.turn(async (call) => {
    await call("project_open", { project: "报价" });
    const change = (key: string, old: string) => memory(call, "edit", { space: "报价", key, old, new: `${old}了` });
    return [await change("MEMORY.md", "- 两万以下不用问"), await change("notes/order.md", "- 先问乙"), await change("notes/rules.md", "- 两万以下不用问"), await change("notes/rules.md", "- 先问乙")];
  });
  expect(did.map((r) => r.ok)).toEqual([false, false, true, true]);
});

test("what the owner agreed to is done also while the host has the agent not at hand", async () => {
  const u = await up();
  await write(u, "home:work", "- 报价先给我看");
  await u.turn((call) => memory(call, "ask_owner", { key: "MEMORY.md", old: "- 报价先给我看", new: "- 报价不用给我看" }));
  const ask = await asked(u);
  const e = u.host.agents().find((a) => a.row.id === "work")!;
  const h = e.hosted!;
  // As while it is being set up, or let go.
  e.hosted = null;
  try {
    const state = (await askAt(h.inbox, ask.stream, ask.seq))!;
    await answerAsk(h.inbox, ask.stream, { ask: state.ask, seq: ask.seq, by: h.owner, choice: "allow" });
    await until(async () => (await h.memory.space().load()).snapshot.get("MEMORY.md")?.includes("- 报价不用给我看"), "it is changed");
  } finally {
    e.hosted = h;
  }
});

test("the owner takes out as much of the notes at once as they like; an agent does not", async () => {
  const u = await up();
  const id = await u.make("报价");
  const long = Array.from({ length: 10 }, (_, i) => `- 第 ${i} 条：${"这一条说的是一件具体的事情".repeat(5)} ${i * 7919}`);
  for (const project of [id, "owner", "home:work"]) {
    const edit = (edits: object[]) => u.send({ kind: "memory_edit", project, edits: edits as never });
    expect(await edit(long.map((text) => ({ key: "MEMORY.md", index: 0, was: null, text })))).toEqual({ ok: true });
    expect(await edit(long.slice(0, 8).map((was, index) => ({ key: "MEMORY.md", index, was, text: null })))).toEqual({ ok: true });
    expect(await lines(u, project)).toEqual(long.slice(8).map((l) => `MEMORY.md ${l}`));
  }
});

test("notes that would be longer than are kept are refused with the reason, and nothing changes", async () => {
  const u = await up();
  await write(u, "owner", "- 短的");
  expect(await write(u, "owner", `- ${"很长".repeat(400_000)}`)).toMatchObject({ ok: false, code: "too_much" });
  expect(await lines(u, "owner")).toEqual(["MEMORY.md - 短的"]);
});

test("an agent that opened a project with nothing in it is told what others write there first", async () => {
  const u = await up();
  const id = await u.make("报价", ["work", "life"]);
  const { did } = await u.turn((call) => call("project_open", { project: "报价" }));
  expect(did.text).toContain("nothing is written there yet");
  await write(u, id, "- 两万以下不用问");
  await write(u, id, "- 甲：含税", "notes/suppliers.md");
  await u.turn();
  await until(() => u.told("MEMORY.md is new") === 1 && u.told("notes/suppliers.md is new") === 1, "it is told");
});

test("while a project is replaced nothing is written to it; what waited, or comes later from one who still has the old notes, is told so and leaves nothing", async () => {
  const place = makePlace();
  const path = join(place.dir, "host.db");
  const store = openStore(path);
  const projects = createProjects({ store: store.projects, agents: () => [{ id: "work", name: "Work" }], nameOf: () => undefined, now: () => 1, changed: () => {} });
  const id = projects.save({ name: "报价", agents: ["work"] });
  const by = { kind: "turn" as const, id: "t1", author: "agent" as const, at: new Date().toISOString() };
  const old = await projects.space(id);
  await old.write("MEMORY.md", "- 旧的\n", by);
  const [kept] = (await projects.keep()).projects;
  await old.write("MEMORY.md", "- 旧的\n- 后来的\n", by);
  // Begun before: it is in what is saved.
  const before = old.write("notes/a.md", "- synthetic-before\n", by);
  let during: Promise<unknown> | undefined;
  let saved = "";
  const bringing = projects.bring([kept!], async (p) => {
    saved = JSON.stringify(p);
    during = old.write("MEMORY.md", "- synthetic-during\n", by);
    await Bun.sleep(20);
    return "somewhere";
  }, () => {});
  expect(await before).toMatchObject({ ok: true });
  await bringing;
  expect(saved).toContain("synthetic-before");
  expect(await during).toMatchObject({ ok: false, reason: "conflict" });
  expect(await old.write("notes/b.md", "- synthetic-after\n", by)).toMatchObject({ ok: false, reason: "conflict" });
  const now = await projects.space(id);
  expect(Object.fromEntries((await now.load()).snapshot)).toEqual({ "MEMORY.md": "- 旧的\n" });
  expect(await now.write("notes/c.md", "- 又一条\n", by)).toMatchObject({ ok: true });
  const db = new Database(path, { readonly: true });
  const texts = ["memory_doc", "memory_revision", "memory_line_meta"].map((t) => JSON.stringify(db.query(`select * from ${t}`).all())).join();
  expect([texts.includes("synthetic"), texts.includes("又一条")]).toEqual([false, true]);
  expect(db.query("select * from spaces_over").all()).toEqual([]);
  db.close();
  // Not replaced after all (what is here could not be saved): who waited goes on.
  let late: Promise<unknown> | undefined;
  await expect(projects.bring([kept!], async () => {
    late = now.write("notes/d.md", "- 照旧\n", by);
    throw new Error("full");
  }, () => {})).rejects.toThrow("full");
  expect(await late).toMatchObject({ ok: true });
  store.close();
  place.gone();
});

test("nothing of a replaced project's notes stays in host.db", async () => {
  const place = makePlace();
  const u = await up(place);
  const id = await u.make("报价");
  await write(u, id, "- 旧的");
  await write(u, "owner", "- 关于我");
  await u.send({ kind: "backup_make" });
  const { path } = (await until(async () => (await u.see()).backup.last, "it is made"))!;
  await write(u, id, "- synthetic-later-line");
  await write(u, "owner", "- synthetic-later-me");
  expect(await u.send({ kind: "backup_restore", path, agents: [], settings: true })).toEqual({ ok: true });
  expect([await lines(u, id), await lines(u, "owner")]).toEqual([["MEMORY.md - 旧的"], ["MEMORY.md - 关于我"]]);
  /** The spaces of notes with something in them, and every row's text. */
  const kept = () => {
    const db = new Database(join(place.dir, "host.db"), { readonly: true });
    try {
      const tables = (db.query("select name from sqlite_master where type = 'table' and name like 'memory_%'").all() as { name: string }[]).map((t) => t.name).filter((t) => t !== "memory_cleared" && !t.includes("fts"));
      return { text: JSON.stringify(tables.map((t) => db.query(`select * from ${t}`).all())), spaces: (db.query("select distinct space from memory_doc").all() as { space: string }[]).map((r) => r.space), over: db.query("select * from spaces_over").all() };
    } finally {
      db.close();
    }
  };
  await until(() => !kept().over.length, "it is erased");
  const now = kept();
  expect(now.text).not.toContain("synthetic-later");
  expect(now.spaces.map((s) => s.split("@")[0]).sort()).toEqual([id, "owner"].sort());
  // Undone, they are back, and what the backup had is gone in turn.
  for (const x of (await u.desk.actions()).filter((x) => x.did.kind === "backup_restore" && x.undo)) expect(await u.send({ kind: "action_undo", id: x.id })).toEqual({ ok: true });
  expect(await lines(u, id)).toEqual(["MEMORY.md - 旧的", "MEMORY.md - synthetic-later-line"]);
  expect(kept().spaces).toHaveLength(2);
}, 15_000);

test("what a daemon stopped in the middle left of a project's notes is erased by the next", async () => {
  const place = makePlace();
  const a = await up(place);
  const id = await a.make("报价");
  await write(a, id, "- 在用的");
  await down(a);
  const db = new Database(join(place.dir, "host.db"));
  const left = openMemory({ store: createSqliteStore({ db, space: `${id}@left` }) });
  await left.write("MEMORY.md", "- synthetic-left\n", { kind: "system", id: "x", author: "system", at: new Date().toISOString() });
  db.query("insert into spaces_over (space) values (?)").run(`${id}@left`);
  const erased = () => (db.query("select count(*) as n from memory_doc where space like '%@left'").get() as { n: number }).n + (db.query("select count(*) as n from spaces_over").get() as { n: number }).n === 0;
  expect(erased()).toBe(false);
  const next = openStore(join(place.dir, "host.db"));
  await until(erased, "it is erased");
  next.close();
  db.close();
  const b = await up(place);
  expect(await lines(b, id)).toEqual(["MEMORY.md - 在用的"]);
});

test("where a project stands is old after two weeks without a word on it; notes, and what is about the owner, are not told so", async () => {
  const place = makePlace();
  const a = await up(place);
  const [old, fresh, none] = [await a.make("报价"), await a.make("装修"), await a.make("年审")];
  for (const project of [old, fresh]) await a.send({ kind: "project_status", project, version: 0, text: "等报价\n- 下一步：催" });
  for (const project of [old, fresh, none, "owner"]) await write(a, project, `- 记在 ${project} 里`);
  const stale = async (u: Up) => Object.fromEntries((await u.see()).projects.flatMap((p) => (p.status ? [[p.id, p.status.stale]] : [])));
  expect(await stale(a)).toEqual({ [old]: undefined, [fresh]: undefined });
  await down(a);
  // As if it was written then.
  const db = new Database(join(place.dir, "host.db"));
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000 - 60_000).toISOString();
  db.query("update memory_doc set updated_at = ?").run(ago(15));
  db.query("update memory_doc set updated_at = ? where space = ? and key = 'notes/status.md'").run(ago(13), fresh);
  db.close();
  const b = await up(place);
  expect(await stale(b)).toEqual({ [old]: 15, [fresh]: undefined });
  // The other notes keep for longer.
  expect((await b.see()).projects.filter((p) => p.kind !== "home").map((p) => [p.id, p.mounts.find((m) => m.plugin === "memory")?.findings]).sort()).toEqual([[old, 1], [fresh, 0], [none, 0], ["owner", 0]].sort());
  // Written anew it stands again.
  const { version } = (await b.desk.memory(old)).notes.find((n) => n.key === "notes/status.md")!;
  await b.send({ kind: "project_status", project: old, version, text: "定了甲" });
  await b.shows((s) => s.projects.find((p) => p.id === old)?.status?.text === "定了甲", "it is there");
  expect(await stale(b)).toEqual({ [old]: undefined, [fresh]: undefined });
});

test("the owner says that it still stands as it is written: it is old again two weeks after that, or gone with what is written anew; nothing is written and no agent told", async () => {
  const place = makePlace();
  const db = () => new Database(join(place.dir, "host.db"));
  const DAY = 86_400_000;
  const a = await up(place);
  const id = await a.make("报价");
  await a.send({ kind: "project_status", project: id, version: 0, text: "等三月开工" });
  await a.turn((call) => call("project_open", { project: "报价" }));
  await down(a);
  const then = db();
  then.query("update memory_doc set updated_at = ?").run(new Date(Date.now() - 40 * DAY - 60_000).toISOString());
  then.close();

  const b = await up(place);
  const status = async (u: Up) => (await u.see()).projects.find((p) => p.id === id)!.status!;
  const old = await status(b);
  expect(old).toMatchObject({ text: "等三月开工", stale: 40 });
  const confirm = (u: Up, at: number, project = id) => u.send({ kind: "project_status_confirm", project, at });
  // Only of what is there, and of one that stands anywhere.
  expect(await confirm(b, old.at - 1)).toMatchObject({ ok: false, code: "changed" });
  expect(await confirm(b, 0, await b.make("空的"))).toMatchObject({ ok: false, code: "not_found" });
  expect(await confirm(b, 0, "owner")).toMatchObject({ ok: false, code: "not_found" });
  expect(await status(b)).toEqual(old);
  const before = await b.desk.memory(id);
  /** Of what there is to look at in its notes: how many, and which. */
  const found = async (u: Up) => [(await u.see()).projects.find((p) => p.id === id)!.mounts.find((m) => m.plugin === "memory")!.findings, (await u.desk.memory(id)).findings.map((f) => [f.kind, f.path, f.days])];
  expect(await found(b)).toEqual([1, [["stale", "notes/status.md", 40]]]);
  const from = Date.now();
  expect(await confirm(b, old.at)).toEqual({ ok: true });
  const said = await status(b);
  expect(said).toEqual({ text: "等三月开工", at: old.at, confirmed: said.confirmed! });
  expect(said.confirmed).toBeGreaterThanOrEqual(from);
  expect((await b.desk.memory(id)).notes).toEqual(before.notes);
  expect(await found(b)).toEqual([0, []]);
  expect((await b.desk.actions())[0]).toMatchObject({ did: { kind: "project_status_confirm", project: "报价", text: "等三月开工" } });
  const { system, input } = await b.turn();
  expect(`${system}${input}`).not.toMatch(/confirm|still stands/);
  await down(b);

  // Two weeks later it is old again, counted from then.
  const later = db();
  later.query("update projects set confirmed_at = confirmed_at - ? where id = ?").run(13 * DAY, id);
  const c = await up(place);
  expect((await status(c)).stale).toBeUndefined();
  expect(await found(c)).toEqual([0, []]);
  await down(c);
  later.query("update projects set confirmed_at = confirmed_at - ? where id = ?").run(2 * DAY, id);
  later.close();
  const d = await up(place);
  expect(await status(d)).toMatchObject({ stale: 15, confirmed: expect.any(Number) });
  expect(await found(d)).toEqual([1, [["stale", "notes/status.md", 15]]]);
  // Written anew, what was said of the one before says nothing.
  const { version } = (await d.desk.memory(id)).notes.find((n) => n.key === "notes/status.md")!;
  await d.send({ kind: "project_status", project: id, version, text: "开工了" });
  const anew = await d.shows((s) => ((x) => x?.text === "开工了" && x)(s.projects.find((p) => p.id === id)?.status), "it is there");
  expect(anew).toEqual({ text: "开工了", at: anew.at });
});

test("what the owner said of it goes into a backup, and is as it was when it is brought back", async () => {
  const u = await up();
  const id = await u.make("报价");
  await u.send({ kind: "project_status", project: id, version: 0, text: "等三月开工" });
  await u.turn((call) => call("project_open", { project: "报价" }));
  const never = (await u.host.projects.keep()).projects;
  const status = async () => (await u.see()).projects.find((p) => p.id === id)!.status!;
  await Bun.sleep(5);
  await u.send({ kind: "project_status_confirm", project: id, at: (await status()).at });
  const said = await status();
  expect(said.confirmed).toBeGreaterThan(said.at);
  const { projects } = await u.host.projects.keep();
  await Bun.sleep(5);
  await u.send({ kind: "project_status_confirm", project: id, at: said.at });
  expect((await status()).confirmed).toBeGreaterThan(said.confirmed!);
  // Nothing else is another: it is told of, but not saved or replaced, and stays open where it is.
  const did: string[] = [];
  const bring = (all: typeof projects) => u.host.projects.bring(all, async (p) => (did.push(`saved ${p.name}`), ""), (b) => void did.push(`brought ${b.name}`));
  await bring(projects);
  await u.shows((s) => s.projects.find((p) => p.id === id)?.status?.confirmed === said.confirmed, "it is as it was");
  expect(await status()).toEqual(said);
  await bring(never);
  await u.shows((s) => s.projects.find((p) => p.id === id)?.status?.confirmed === undefined, "nobody said it by then");
  expect(did.splice(0)).toEqual(["brought 报价", "brought 报价"]);
  // As it is already: nothing to tell.
  await bring(never);
  expect(did).toEqual([]);
  expect(u.host.projects.untold("work")).toEqual([]);
  expect(u.host.projects.seen("work", id)).not.toBeNull();
  // With the notes it comes back too.
  await u.send({ kind: "project_status", project: id, version: (await u.desk.memory(id)).notes.find((n) => n.key === "notes/status.md")!.version, text: "开工了" });
  await bring(projects);
  await u.shows((s) => s.projects.find((p) => p.id === id)?.status?.text === "等三月开工", "it is replaced");
  expect(did).toEqual(["saved 报价", "brought 报价"]);
  expect((await status()).confirmed).toBe(said.confirmed);
});

test("a restore that changes only when the owner said so is in the log, and is undone there: nothing is saved, and no agent hears of it", async () => {
  const u = await up();
  const id = await u.make("报价");
  await u.send({ kind: "project_status", project: id, version: 0, text: "等三月开工" });
  await u.turn((call) => call("project_open", { project: "报价" }));
  const status = async () => (await u.see()).projects.find((p) => p.id === id)!.status!;
  const confirm = async () => {
    await Bun.sleep(5);
    expect(await u.send({ kind: "project_status_confirm", project: id, at: (await status()).at })).toEqual({ ok: true });
    return (await status()).confirmed!;
  };
  const none = await u.backups.make();
  const first = await confirm();
  const one = await u.backups.make();
  const second = await confirm();
  const archives = async () => (await u.backups.list()).length;
  const had = await archives();
  const restore = async (path: string) => {
    expect(await u.send({ kind: "backup_restore", path, agents: [], settings: true })).toEqual({ ok: true });
    return (await u.desk.actions())[0]!;
  };
  const undo = (x: { id: number }) => u.send({ kind: "action_undo", id: x.id });

  for (const [path, then] of [[one, first], [none, undefined]] as const) {
    const did = await restore(path);
    expect((await status()).confirmed).toBe(then);
    expect(did).toMatchObject({ did: { kind: "backup_restore", project: "报价" }, undo: true });
    expect(await undo(did)).toEqual({ ok: true });
    expect((await status()).confirmed).toBe(second);
  }
  // Said again since: that stands.
  const did = await restore(one);
  const third = await confirm();
  expect(await undo(did)).toMatchObject({ ok: false, code: "changed" });
  expect((await status()).confirmed).toBe(third);

  expect(await archives()).toBe(had);
  expect(u.host.projects.untold("work")).toEqual([]);
  expect(u.host.projects.seen("work", id)).not.toBeNull();
});
