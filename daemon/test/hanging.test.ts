import { afterEach, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { s } from "@rien7/agent/tools";
import type { Command, GivenPlugin, HungOn, Snapshot } from "../../protocol/src/index.ts";
import { approvalText } from "../src/approval-text.ts";
import { calledBy } from "../src/project-ids.ts";
import { fakeMcp } from "./mcp.ts";
import { makePlace, until } from "./place.ts";
import { allDown, answer, type Call, down, type Up, up } from "./up.ts";

let servers: ReturnType<typeof fakeMcp>[] = [];
afterEach(async () => {
  await allDown();
  for (const s of servers) s.close();
  servers = [];
});
const NOTES: GivenPlugin = { plugin: "server", agent: "work", name: "notes" };
const server = () => {
  const s = fakeMcp();
  servers.push(s);
  return s;
};
const hang = (u: Up, project: string, on = true, m: GivenPlugin = NOTES) => u.send({ kind: "plugin_mount", project, on, ...m });
const kit = (u: Up, id = "work") => u.host.agents().find((a) => a.row.id === id)!.hosted!.kit;
/** At which projects each domain of tools can be used, by the names the model has for them. */
const at = (u: Up, domain = "notes") => kit(u).domains().find((d) => d.name === domain)?.mounts;
const on = (s: Snapshot, id: string) => s.projects.find((p) => p.id === id)!.mounts.flatMap((m) => (m.plugin === "server" || m.plugin === "package" ? [{ plugin: m.plugin, agent: m.agent, name: m.name }] : []));
/** The projects it hangs on, by id. */
const where = (x: { mounts: HungOn[] } | undefined) => x?.mounts.map((m) => m.project);
const one = (s: Snapshot, name = "notes") => s.plugins.find((p) => p.name === name)!;
const codes = (all: { ok: boolean; code?: string }[]) => all.map((r) => r.code ?? r.ok);
/** An agent hangs a plugin on a project, or takes it off: the owner is asked, and agrees. */
const agreed = async (u: Up, tool: "plugin_mount" | "plugin_unmount", project: string, plugin = "notes") => {
  expect((await u.turn((call) => call(tool, { project, plugin }))).did).toMatchObject({ code: "held" });
  const a = await answer(u, "allow");
  await u.shows((s) => s.asks.every((x) => x.decision.state !== "open"), "it is settled");
  return a;
};
const last = async (u: Up) => (await u.desk.actions())[0]!;

/** A daemon with an agent that has a server, on projects of its own. */
const withServer = async (place = makePlace(), mcp = server(), ask: "never" | "always" = "never") => {
  const u = await up(place);
  expect(await u.send({ kind: "plugin_add", agent: "work", plugin: { name: "notes", at: mcp.url, values: [], ask } })).toMatchObject({ ok: true });
  await u.shows((s) => one(s)?.state === "idle" && s.agents.every((a) => a.state === "running"), "it has the server");
  return { u, mcp, id: await u.make("老房翻新") };
};
const look = (call: Call, project?: string) => call("notes-look", { q: "a", ...(project === undefined ? {} : { project }) });

test("a server hangs on the agent's own project, and where the owner hangs it; its tools are used for one that is open", async () => {
  const { u, mcp, id } = await withServer();
  expect(at(u)).toEqual(["home"]);
  // With one there is only, none need be named.
  expect((await u.turn(async (call) => [await look(call), await look(call, "老房翻新")])).did.map((r) => r.code ?? r.ok)).toEqual([true, "invalid_input"]);
  expect(await hang(u, id)).toEqual({ ok: true });
  expect(await last(u)).toMatchObject({ agent: { id: "work" }, did: { kind: "plugin_mount", plugin: "server", name: "notes", on: true, project: "老房翻新" }, undo: true });
  await u.shows((s) => Bun.deepEquals([on(s, "home:work"), on(s, id), on(s, "owner"), where(one(s))], [[NOTES], [NOTES], [], ["home:work", id]]), "it is shown on both");
  const { did } = await u.turn(async (call) => {
    const closed = await look(call, "老房翻新");
    const opened = await call("project_open", { project: "老房翻新" });
    const open = [await look(call, "老房翻新"), await look(call), await look(call, "home")];
    await call("project_close", { project: "老房翻新" });
    return { opened, all: [closed, ...open, await look(call, "老房翻新")], text: open[1]!.text };
  });
  expect(codes(did.all)).toEqual(["invalid_input", true, "invalid_input", true, "invalid_input"]);
  expect(did.opened.text).toContain("Plugins on it: notes.");
  // The server has the call without what is the kit's.
  expect(mcp.state.calls.map((c) => c.tool)).toEqual(["look", "look", "look"]);
});

test("the kit is told of every change of the projects: opened, renamed, hung, left, put away, and closed with the context", async () => {
  const { u, id } = await withServer();
  await hang(u, id);
  const open = () => u.turn((call) => call("project_open", { project: "老房翻新" }));
  await open();
  expect(at(u)).toEqual(["home", "老房翻新"]);
  const save = (name: string, agents = ["work"]) => u.send({ kind: "project_save", project: id, name, agents });
  await save("新房");
  expect(at(u)).toEqual(["home", "新房"]);
  await hang(u, "owner");
  expect(at(u)).toEqual(["owner", "home", "新房"]);
  await hang(u, "home:work", false);
  await hang(u, "owner", false);
  expect(at(u)).toEqual(["新房"]);
  await save("新房", ["life"]);
  // Nothing it can be used for: there is no such domain.
  expect(at(u)).toBeUndefined();
  await save("老房翻新");
  await open();
  expect(at(u)).toEqual(["老房翻新"]);
  await u.send({ kind: "project_archive", project: id });
  expect(at(u)).toBeUndefined();
  await u.send({ kind: "project_restore", project: id });
  await open();
  await u.compacted();
  await u.turn();
  await until(() => at(u) === undefined, "it is closed with the context");
});

test("one that hangs nowhere is not connected to, says so, and is used again once it hangs somewhere", async () => {
  const { u, mcp, id } = await withServer();
  await hang(u, "home:work", false);
  await u.shows((s) => !one(s).mounts.length && one(s).state === "idle", "it hangs nowhere");
  await u.send({ kind: "agent_pause", agent: "work" });
  const starts = mcp.state.starts;
  await u.send({ kind: "agent_resume", agent: "work" });
  await u.host.idle();
  await u.shows((s) => s.agents.every((a) => a.state === "running") && one(s).state === "idle", "it runs, and does not wait for it");
  expect([at(u), mcp.state.starts]).toEqual([undefined, starts]);
  // Trying again changes nothing: it is not that it failed.
  expect(await u.send({ kind: "plugin_retry", agent: "work", name: "notes" })).toMatchObject({ ok: true });
  // On a project that is not open it is had all the same, and is not left as one that is still starting.
  await hang(u, id);
  await u.send({ kind: "agent_pause", agent: "work" });
  await u.send({ kind: "agent_resume", agent: "work" });
  await u.host.idle();
  await u.shows((s) => s.agents.every((a) => a.state === "running") && Bun.deepEquals(where(one(s)), [id]) && one(s).state === "idle" && one(s).tools === 2, "it hangs on what is not open");
  // On one that is put away it is of no use either.
  await hang(u, id);
  await u.send({ kind: "project_archive", project: id });
  await u.shows((s) => Bun.deepEquals(where(one(s)), [id]) && one(s).state === "idle", "it hangs on what is put away");
  await hang(u, "home:work");
  expect((await u.turn((call) => look(call))).did).toMatchObject({ ok: true });
});

test("one hangs only where its agent takes part, and only when the agent has it", async () => {
  const { u, id } = await withServer();
  const theirs = await u.make("别人的", ["life"]);
  expect(await hang(u, theirs)).toMatchObject({ ok: false, code: "invalid" });
  expect(await hang(u, "home:life")).toMatchObject({ ok: false, code: "invalid" });
  expect(await hang(u, id, true, { ...NOTES, name: "other" })).toMatchObject({ ok: false, code: "not_found" });
  expect(await hang(u, id, true, { ...NOTES, plugin: "package" })).toMatchObject({ ok: false, code: "not_found" });
  expect(await hang(u, id, true, { ...NOTES, agent: "nobody" })).toMatchObject({ ok: false, code: "not_found" });
  expect(await hang(u, "p-none")).toMatchObject({ ok: false, code: "not_found" });
  expect(await u.send({ kind: "plugin_mount", project: id, plugin: "server", on: true } as unknown as Command)).toMatchObject({ ok: false, code: "unsupported" });
  // Hung there again as it is: nothing to note.
  const n = (await u.desk.actions()).length;
  expect(await hang(u, "home:work")).toEqual({ ok: true });
  expect((await u.desk.actions()).length).toBe(n);
});

test("an agent hangs its own server on a project and takes it off once the owner agrees; the owner sees it, and undoes it", async () => {
  const { u, id } = await withServer();
  await agreed(u, "plugin_mount", "老房翻新");
  await agreed(u, "plugin_unmount", "home");
  const { did } = await u.turn(async (call) => [await call("plugin_mount", { project: "老房翻新", plugin: "notes" }), await call("plugin_mount", { project: "老房翻新", plugin: "calendar" })]);
  expect(codes(did)).toEqual([true, "not_found"]);
  expect(did[1]!.text).toContain("There are: todo, notes");
  await u.shows((s) => Bun.deepEquals(where(one(s)), [id]), "it is shown");
  const [b, a] = (await u.desk.actions()).filter((x) => x.did.kind === "plugin_mount");
  expect([a, b].map((x) => [x!.agent?.id, x!.did])).toEqual([
    ["work", { kind: "plugin_mount", plugin: "server", name: "notes", on: true, self: true, project: "老房翻新" }],
    ["work", { kind: "plugin_mount", plugin: "server", name: "notes", on: false, self: true }],
  ]);
  for (const x of [b, a]) expect(await u.send({ kind: "action_undo", id: x!.id })).toEqual({ ok: true });
  expect(at(u)).toEqual(["home"]);
});

test("the same thing done by the owner and by an agent is one: only what was done last is undone", async () => {
  const { u, id } = await withServer();
  const TODOS = { plugin: "todo" } as const;
  for (const [name, m] of [["notes", NOTES], ["todo", TODOS]] as const) {
    const undoable = async () => (await u.desk.actions()).filter((a) => a.did.kind === "plugin_mount" && ("name" in a.did ? a.did.name : a.did.plugin) === name).map((a) => [a.did.kind === "plugin_mount" && !!a.did.self, a.undo === true]);
    await u.send({ kind: "plugin_mount", project: id, on: true, ...m });
    await agreed(u, "plugin_unmount", "老房翻新", name);
    await until(async () => (await undoable()).length === 2, "it is noted");
    expect(await undoable()).toEqual([[true, true], [false, false]]);
    // The other way round.
    await u.send({ kind: "plugin_mount", project: id, on: true, ...m });
    expect(await undoable()).toEqual([[false, true], [true, false], [false, false]]);
  }
});

test("a call that was given nothing is asked about too", () => {
  const tool = (input: unknown) => approvalText("Work", () => "老房翻新").tool!({ turn: { mount: "p-1" }, mountParam: "project", tool: { name: "notes-sync", input: s.object({}) }, call: { input } } as never, "");
  for (const input of [null, undefined, {}, { project: "老房翻新" }]) expect(tool(input)).toBe("Work 想在「老房翻新」里用 notes-sync");
  expect(tool({ project: "老房翻新", day: "周四" })).toBe("Work 想在「老房翻新」里用 notes-sync「周四」");
});

test("the owner is asked before an agent hangs anything on a project or takes it off, whatever the turn had in it", async () => {
  const { u } = await withServer();
  const { did } = await u.turn(async (call) => [await call("plugin_mount", { project: "owner", plugin: "notes" }), await call("plugin_mount", { project: "owner", plugin: "todo" })]);
  // The second is as it is already.
  expect(codes(did)).toEqual(["held", true]);
  const a = await answer(u, "allow");
  expect([a.title, ...a.options.map((o) => o.label)]).toEqual(["Work 想给「我」挂上 notes", "改", "不改", "不改，并停下"]);
  await u.shows((s) => where(one(s))!.includes("owner"), "it hangs there");
  expect((await agreed(u, "plugin_unmount", "owner")).title).toBe("Work 想从「我」卸下 notes");
  await u.shows((s) => !where(one(s))!.includes("owner"), "it is off");
});

test("an ask says which project the call is for, in the owner's words; for the agent's own it says nothing more", async () => {
  const { u, id } = await withServer(undefined, undefined, "always");
  await hang(u, id);
  await hang(u, "owner");
  const ask = async (project: string) => {
    const { did } = await u.turn(async (call) => (project === "老房翻新" && (await call("project_open", { project })), call("notes-add", { line: "买砖", project })));
    expect(did).toMatchObject({ ok: false });
    const { title } = await answer(u, "deny");
    await u.shows((s) => s.asks.every((a) => a.decision.state !== "open"), "it is settled");
    return title;
  };
  expect(await ask("老房翻新")).toBe("Work 想在「老房翻新」里用 Add a line「买砖」");
  expect(await ask("owner")).toBe("Work 想在「我」里用 Add a line「买砖」");
  expect(await ask("home")).toBe("Work 想用 Add a line「买砖」");
});

test("a tool with a field called as the one for the project is left out, and named; the others are there", async () => {
  const mcp = server();
  mcp.state.tools = [...mcp.state.tools, { name: "file", description: "File it", inputSchema: { type: "object", properties: { project: { type: "string" } } } }];
  const { u } = await withServer(undefined, mcp);
  await u.shows((s) => one(s).unusable && Bun.deepEquals([one(s).unusable, one(s).tools, one(s).state], [["notes-file"], 2, "idle"]), "it says which");
  expect((await u.see()).parts.find((p) => p.name === "notes")).toMatchObject({ plugin: "mcp", id: "server:notes", unusable: ["notes-file"] });
  expect((await u.turn((call) => look(call))).did).toMatchObject({ ok: true });
});

test("where they hang stays over a restart, and is in a backup; one that is removed leaves nothing for the next of its name", async () => {
  const place = makePlace();
  const first = await withServer(place);
  const { id, mcp } = first;
  await hang(first.u, id);
  await hang(first.u, "home:work", false);
  await down(first.u);
  const u = await up(place);
  const mounts = async () => where(one(await u.see()));
  await until(async () => Bun.deepEquals(await mounts(), [id]), "it hangs there still");
  await u.send({ kind: "backup_make" });
  const { path } = (await until(async () => (await u.see()).backup.last, "it is made"))!;
  await hang(u, id, false);
  await hang(u, "home:work");
  await hang(u, "owner");
  expect(await u.send({ kind: "backup_restore", path, settings: true, agents: ["work"] })).toEqual({ ok: true });
  await u.host.idle();
  await until(async () => Bun.deepEquals(await mounts(), [id]), "it is as it was");
  expect(await u.send({ kind: "plugin_remove", agent: "work", name: "notes" })).toEqual({ ok: true });
  await u.host.idle();
  expect(await u.send({ kind: "plugin_add", agent: "work", plugin: { name: "notes", at: mcp.url, values: [], ask: "never" } })).toEqual({ ok: true });
  await until(async () => Bun.deepEquals(await mounts(), ["home:work"]), "it hangs where a new one does");
}, 20_000);

test("an installed plugin hangs on projects as a server does; what it has besides servers is had everywhere", async () => {
  const mcp = server();
  const u = await up();
  const id = await u.make("老房翻新");
  const dir = join(u.place.dir, "src", "field-notes");
  mkdirSync(join(dir, "skills", "tidy"), { recursive: true });
  writeFileSync(join(dir, "plugin.json"), JSON.stringify({ name: "field-notes", version: "1.0.0" }));
  writeFileSync(join(dir, "mcp.json"), JSON.stringify({ mcpServers: { web: { url: mcp.url } } }));
  writeFileSync(join(dir, "skills", "tidy", "SKILL.md"), "---\nname: tidy\ndescription: Tidy the synthetic notes\n---\nTidy.");
  expect(await u.send({ kind: "package_install", path: dir })).toMatchObject({ ok: true });
  expect(await u.send({ kind: "package_set", agent: "work", package: "field-notes", on: true, ask: "never" })).toMatchObject({ ok: true });
  await u.host.idle();
  await until(() => at(u, "field-notes"), "it has its tools");
  const PACK: GivenPlugin = { plugin: "package", agent: "work", name: "field-notes" };
  expect(await hang(u, id, true, PACK)).toEqual({ ok: true });
  expect(await hang(u, "home:work", false, PACK)).toEqual({ ok: true });
  expect(on(await u.see(), id)).toEqual([PACK]);
  const { did } = await u.turn(async (call) => {
    const tool = "field-notes-look";
    const closed = await call(tool, { q: "a" });
    await call("project_open", { project: "老房翻新" });
    return [closed, await call(tool, { q: "a" })];
  });
  expect(codes(did)).toEqual(["denied", true]);
  // Begun with nothing open to use it for, it is connected to too.
  await u.turn((call) => call("project_close", { project: "老房翻新" }));
  await u.send({ kind: "agent_pause", agent: "work" });
  await u.send({ kind: "agent_resume", agent: "work" });
  await u.host.idle();
  await u.shows((s) => s.agents.every((a) => a.state === "running" && !a.projects.length) && s.parts.some((p) => p.id === "server:web" && (p.state === "ready" || p.state === "idle") && p.tools === 2), "its server is there");
  await hang(u, id, false, PACK);
  await u.shows((s) => Bun.deepEquals(s.parts.filter((p) => p.plugin === "field-notes" && p.state !== "failed").map((p) => p.id), ["skill:tidy"]), "its server is let go of, its skill is there");
  await hang(u, id, true, PACK);
  // One that is removed from the machine hangs nowhere.
  await u.send({ kind: "package_remove", package: "field-notes" });
  expect(on(await u.see(), id)).toEqual([]);
  await u.host.idle();
  // Installed and given again, it hangs where a new one does.
  expect(await u.send({ kind: "package_install", path: dir })).toMatchObject({ ok: true });
  expect(await u.send({ kind: "package_set", agent: "work", package: "field-notes", on: true, ask: "never" })).toMatchObject({ ok: true });
  await u.host.idle();
  await u.shows((s) => Bun.deepEquals(where(s.uses.find((x) => x.agent === "work" && x.package === "field-notes")), ["home:work"]), "it hangs with the agent alone");
  expect(on(await u.see(), id)).toEqual([]);
});

test("a reminder and a task are filed under a project; the app is told which, and so is the turn the reminder wakes", async () => {
  const u = await up();
  const id = await u.make("老房翻新");
  const soon = () => new Date(Date.now() + 1500).toISOString();
  const { did } = await u.turn(async (call) => {
    const later = new Date(Date.now() + 86_400_000).toISOString();
    const closed = await call("remind", { at: later, text: "问监理", project: "老房翻新" });
    await call("project_open", { project: "老房翻新" });
    return [
      closed,
      await call("remind", { at: later, text: "问监理", project: "老房翻新" }),
      await call("remind", { at: later, text: "喝水" }),
      await call("task_start", { title: "量尺寸", brief: "量", project: "老房翻新" }),
      await call("remind", { at: soon(), text: "催报价", project: "老房翻新" }),
      await call("remind", { at: soon(), text: "续保", project: "owner" }),
      await call("project_close", { project: "老房翻新" }),
    ];
  });
  expect(codes(did)).toEqual(["invalid_input", true, true, true, true, true, true]);
  const under = (s: Snapshot, text: string) => s.reminders.filter((r) => r.text === text).map((r) => r.project ?? "none");
  await u.shows((s) => Bun.deepEquals([under(s, "问监理"), under(s, "喝水"), s.tasks.map((t) => t.project)], [[id], ["none"], [id]]), "each is shown with its project");
  // Closed meanwhile, it is told by name all the same.
  await until(() => u.told("（属于「老房翻新」）") && u.told("（属于「我」（owner））"), "it is told");
  // Due within a moment of each other: either may come first.
  expect(new Set((await u.desk.history("work", "chat")).map((m) => m.text).slice(1))).toEqual(new Set(["催报价\n（属于「老房翻新」）", "续保\n（属于「我」（owner））"]));
}, 20_000);

test("no two projects are called the same by the agents' tools", async () => {
  const u = await up();
  for (const name of ["owner", "owner (project)", "home", "老房翻新"]) await u.make(name);
  const names = u.host.projects.reach("work").map((p) => p.name);
  expect(new Set(names).size).toBe(names.length);
  expect(names).toEqual(expect.arrayContaining(["owner", "home", "owner (project)", "owner (project) (project)", "home (project)", "老房翻新"]));
  expect(calledBy("owner's")).toBe("owner's");
  expect((await u.turn((call) => call("todo_list", {}))).did).toMatchObject({ ok: true });
});
