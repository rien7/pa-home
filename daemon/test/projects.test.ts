import { scriptedRuntime } from "@botiverse/oar/testing";
import type { CallOutcome } from "@rien7/agent/tools";
import { afterEach, expect, test } from "bun:test";
import type { Command, CommandResult, ProjectView, Snapshot } from "../../protocol/src/index.ts";
import { type Backups, createBackups } from "../src/backups.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import type { Host } from "../src/host.ts";
import { firstLine, MOST_OPEN } from "../src/projects.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { makePlace, type Place, until } from "./place.ts";

type Call = (tool: string, input?: unknown) => Promise<{ ok: boolean; code?: string; text: string }>;

/** A daemon whose agents do in a turn what the test says. */
interface Up {
  place: Place;
  host: Host;
  desk: Desk;
  backups: Backups;
  see(): Promise<Snapshot>;
  shows<T>(f: (s: Snapshot) => T | false | null | undefined, what: string): Promise<T>;
  send(c: Command): Promise<CommandResult>;
  project(name: string): Promise<ProjectView>;
  /** A new project; its id. */
  make(name: string, agents?: string[]): Promise<string>;
  /** One turn of the agent's: what it was given (the session's own context apart), and what `run` made of it. */
  turn<T = void>(run?: (call: Call) => Promise<T>, agent?: string): Promise<{ system: string; input: string; did: T }>;
  /** In how many of all the agent's turns so far it was told this: the kit also begins some by itself. */
  told(text: string, agent?: string): number;
  /** The agent's context starts anew. */
  anew(agent?: string): Promise<void>;
}
const ups: Up[] = [];

const said = (r: CallOutcome["result"]) => (r.ok ? { ok: true, text: r.text ?? "" } : { ok: false, code: r.error.code, text: r.error.message });

async function up(place = makePlace()): Promise<Up> {
  if (!place.store.agents().length) {
    place.add({ id: "work", name: "Work" });
    place.add({ id: "life", name: "Life" });
  }
  const jobs = new Map<string, (t: { system: string; input: string }, call: Call) => Promise<void>>();
  const inputs: [agent: string, input: string][] = [];
  const host = place.host({
    runtime: (_id, agent) => ({
      runtime: scriptedRuntime({
        id: "demo",
        turn: async (t) => {
          const id = agent()!.id;
          inputs.push([id, t.input]);
          const job = jobs.get(id);
          jobs.delete(id);
          await job?.({ system: JSON.stringify(t.options), input: t.input }, async (tool, input = {}) => said((await agent()!.kit.call(tool, input)).result));
          t.say("ok");
        },
      }),
    }),
  });
  const backups = createBackups({ host });
  const desk = createDesk({ host, backups, runtimes: createRuntimes({ list: [] }), settleMs: 5, tickMs: 50 });
  await host.idle();
  const kit = (id: string) => host.agents().find((a) => a.row.id === id)!.hosted!.kit;
  const u: Up = {
    place,
    host,
    desk,
    backups,
    see: () => desk.snapshot(),
    shows: (f, what) => until(async () => f(await desk.snapshot()), what, 3000),
    send: (c) => desk.command(c),
    project: async (name) => (await desk.snapshot()).projects.find((p) => p.name === name && p.kind === "project")!,
    async make(name, agents = ["work"]) {
      const r = await desk.command({ kind: "project_save", name, agents });
      expect(r).toMatchObject({ ok: true });
      return r.ok ? r.project! : "";
    },
    async turn(run, agent = "work") {
      let out: { system: string; input: string; did: never } | null = null;
      let failed: unknown;
      jobs.set(agent, async (t, call) => {
        try {
          out = { ...t, did: (await run?.(call)) as never };
        } catch (e) {
          failed = e;
        }
      });
      await until(async () => (await desk.command({ kind: "text", agent, text: "go on" })).ok, "it takes a message");
      await until(() => out || failed, "a turn ran", 3000);
      if (failed) throw failed;
      await until(async () => (await desk.snapshot()).agents.find((a) => a.id === agent)?.turn === null, "the turn is over");
      return out!;
    },
    told: (text, agent = "work") => inputs.filter(([id, input]) => id === agent && input.includes(text)).length,
    anew: async (agent = "work") => {
      const k = kit(agent);
      expect(await k.engine.recycle(k.conversation, "switch")).toMatchObject({ outcome: "done" });
    },
  };
  ups.push(u);
  return u;
}
const down = async (u: Up) => {
  ups.splice(ups.indexOf(u), 1);
  await u.desk.close();
};

afterEach(async () => {
  for (const u of ups) await u.desk.close();
  for (const p of new Set(ups.map((u) => u.place))) p.gone();
  ups.length = 0;
});

const write = (u: Up, project: string, text: string, key = "MEMORY.md") => u.send({ kind: "memory_edit", project, edits: [{ key, index: 0, was: null, text }] });
const lines = async (u: Up, project: string) => (await u.desk.memory(project)).notes.flatMap((n) => n.lines.filter((l) => l.text.trim()).map((l) => `${n.key} ${l.text}`));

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
  await b.anew();
  await b.shows((s) => !s.agents[0]!.projects.length, "nothing is open");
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
  await u.shows((s) => { const m = s.projects.at(-1)!.mounts[0]!; return m.notes === 1 && m.lines === 2; }, "its notes are counted");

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

test("a backup of everything has the projects, with who wrote each line; those that are here stay", async () => {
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
  const notes = (await b.desk.memory(id)).notes.flatMap((n) => n.lines.filter((l) => l.text.trim()).map((l) => [l.text, l.via?.kind]));
  expect(notes).toEqual([["- 用含税价", "owner"], ["等第三家", "turn"]]);

  // Once more: nothing is written over, and nothing comes twice.
  await write(b, id, "- 新的一行");
  await write(b, "owner", "- 不吃香菜");
  expect(await b.send({ kind: "backup_restore", path, settings: true })).toEqual({ ok: true });
  await b.host.idle();
  expect((await b.see()).projects.filter((p) => p.kind === "project")).toHaveLength(3);
  expect(await lines(b, id)).toContain("MEMORY.md - 新的一行");
  expect(await lines(b, "owner")).toEqual(["MEMORY.md - 住在杭州", "MEMORY.md - 不吃香菜"]);
}, 15_000);
