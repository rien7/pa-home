// What a plugin is given on one project alone: a synthetic server says which
// key each call came with.

import { afterEach, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Command, GivenPlugin, Snapshot } from "../../protocol/src/index.ts";
import { sealingKey } from "../src/home.ts";
import { commandServer, fakeMcp } from "./mcp.ts";
import { makePlace, type Place, until } from "./place.ts";
import { allDown, type Call, down, type Up, up } from "./up.ts";

let servers: ReturnType<typeof fakeMcp>[] = [];
afterEach(async () => {
  await allDown();
  for (const s of servers) s.close();
  servers = [];
});
const NOTES: GivenPlugin = { plugin: "server", agent: "work", name: "notes" };
const FIELD: GivenPlugin = { plugin: "package", agent: "work", name: "field-notes" };
const server = () => {
  const s = fakeMcp();
  servers.push(s);
  return s;
};
type Values = { name: string; value?: string }[];
const start = (place: Place) => up(place, [], { key: sealingKey(place.dir), tryMs: 5000 });
const give = (u: Up, project: string, values: Values, m = NOTES) => u.send({ kind: "mount_values", project, values, ...m });
const hang = (u: Up, project: string, on = true, m = NOTES) => u.send({ kind: "plugin_mount", project, on, ...m });
const runs = (s: Snapshot) => s.agents.every((a) => a.state === "running");
const one = (s: Snapshot) => s.plugins.find((p) => p.name === "notes")!;
/** What it has of its own on a project, as the project shows it. */
const ownOf = (s: Snapshot, project: string, m = NOTES) => {
  const x = s.projects.find((p) => p.id === project)!.mounts.find((x) => x.plugin === m.plugin && x.name === m.name);
  return x && "own" in x ? x.own : undefined;
};
/** A call for each of these, and the key each came with. */
const keys = async (u: Up, mcp: ReturnType<typeof fakeMcp>, ...projects: string[]) => {
  const from = mcp.state.calls.length;
  const look = (call: Call, project: string) => call("notes-look", { q: "a", project });
  const { did } = await u.turn(async (call) => {
    for (const p of projects) if (p !== "home" && p !== "owner") await call("project_open", { project: p });
    const all = [];
    for (const p of projects) all.push(await look(call, p));
    return all;
  });
  expect(did.map((r) => r.ok)).toEqual(projects.map(() => true));
  return mcp.state.calls.slice(from).map((c) => c.key);
};

/** An agent with a server that has a key, on its own project and two more. */
const withServer = async (place = makePlace()) => {
  const mcp = server();
  const u = await start(place);
  expect(await u.send({ kind: "plugin_add", agent: "work", plugin: { name: "notes", at: mcp.url, values: [{ name: "X-Key", value: "usual-key" }], ask: "never" } })).toEqual({ ok: true });
  await u.shows((s) => runs(s) && one(s)?.state === "idle", "it has the server");
  const [a, b] = [await u.make("老房翻新"), await u.make("新房")];
  for (const p of [a, b]) await hang(u, p);
  return { place, mcp, u, a, b };
};

test("a project gives a server values of its own; elsewhere it has the ones it always has", async () => {
  const { place, mcp, u, a, b } = await withServer();
  // However the header is written, it is the same one.
  expect(await give(u, a, [{ name: "x-key", value: "house-key" }])).toEqual({ ok: true });
  expect(await keys(u, mcp, "老房翻新", "新房", "home")).toEqual(["house-key", "usual-key", "usual-key"]);
  const s = await u.shows((s) => ownOf(s, a)?.state === "ready" && s, "it is connected to");
  expect([ownOf(s, a), ownOf(s, b)]).toEqual([{ names: ["x-key"], state: "ready" }, undefined]);
  expect(one(s).mounts.find((m) => m.project === a)).toEqual({ project: a, private: false, own: { names: ["x-key"], state: "ready" } });
  // One without a value stays; the same ones on another project are the same connection.
  const starts = mcp.state.starts;
  expect(await give(u, b, [{ name: "x-key", value: "house-key" }])).toEqual({ ok: true });
  expect(await give(u, a, [{ name: "x-key" }, { name: "X-Other", value: "" }])).toEqual({ ok: true });
  expect(await keys(u, mcp, "新房", "老房翻新")).toEqual(["house-key", "house-key"]);
  expect(mcp.state.starts).toBe(starts);
  // Without any it is as everywhere again.
  expect(await give(u, a, [])).toEqual({ ok: true });
  expect(await keys(u, mcp, "老房翻新")).toEqual(["usual-key"]);
  expect((await u.desk.actions()).slice(0, 3).map((x) => [x.agent?.id, x.did, x.undo])).toEqual([
    ["work", { kind: "mount_values", plugin: "server", name: "notes", values: [], project: "老房翻新" }, undefined],
    ["work", { kind: "mount_values", plugin: "server", name: "notes", values: ["x-key"], project: "新房" }, undefined],
    ["work", { kind: "mount_values", plugin: "server", name: "notes", values: ["x-key"], project: "老房翻新" }, undefined],
  ]);
  // Never shown, and sealed where they are kept.
  expect(JSON.stringify([await u.see(), await u.desk.actions(), await u.desk.diagnostics()])).not.toContain("house-key");
  for (const f of readdirSync(place.dir).filter((f) => f.startsWith("host.db"))) expect(readFileSync(join(place.dir, f)).includes("house-key")).toBe(false);
});

test("where every project gives its own, the server is as those are, and none has the usual ones", async () => {
  const { mcp, u, a, b } = await withServer();
  await hang(u, "home:work", false);
  await give(u, a, [{ name: "X-Key", value: "a-key" }]);
  await give(u, b, [{ name: "X-Key", value: "b-key" }]);
  expect(await keys(u, mcp, "老房翻新", "新房")).toEqual(["a-key", "b-key"]);
  await u.shows((s) => one(s).state === "ready", "it is ready");
  // Tried again it is all of them.
  expect(await u.send({ kind: "plugin_retry", agent: "work", name: "notes" })).toEqual({ ok: true });
  await u.shows((s) => one(s).state === "ready" && ownOf(s, a)?.state === "ready" && ownOf(s, b)?.state === "ready", "they are again");
});

test("they are taken only where it hangs, by names that can be one; taken off, it has them once it is back", async () => {
  const { mcp, u, a } = await withServer();
  const refused = async (c: object) => ((await u.send({ kind: "mount_values", project: a, values: [{ name: "X-Key", value: "v" }], ...NOTES, ...c } as Command)) as { code?: string }).code;
  expect(await refused({ project: "owner" })).toBe("not_found");
  expect(await refused({ project: "p-none" })).toBe("not_found");
  expect(await refused({ name: "none" })).toBe("not_found");
  expect(await refused({ plugin: "todo" })).toBe("unsupported");
  expect(await refused({ values: [{ name: "a b", value: "v" }] })).toBe("invalid");
  expect(await refused({ values: [{ name: "A", value: "v" }, { name: "A", value: "w" }] })).toBe("invalid");
  // A header is one line; nothing is kept of what is not.
  expect(await u.send({ kind: "mount_values", project: a, values: [{ name: "X-Key", value: "a-key\n" }], ...NOTES })).toMatchObject({ ok: false, code: "invalid", field: "values" });
  expect(ownOf(await u.see(), a)).toBeUndefined();
  // Nothing where there was nothing: that is nothing done.
  const n = (await u.desk.actions()).length;
  expect(await refused({ values: [] })).toBeUndefined();
  expect((await u.desk.actions()).length).toBe(n);
  await give(u, a, [{ name: "X-Key", value: "a-key" }]);
  await hang(u, a, false);
  await hang(u, a);
  expect(await keys(u, mcp, "老房翻新")).toEqual(["a-key"]);
  // Another server of that name begins with nothing.
  await u.send({ kind: "plugin_remove", agent: "work", name: "notes" });
  await u.shows((s) => runs(s) && !s.plugins.length, "it is gone");
  await u.send({ kind: "plugin_add", agent: "work", plugin: { name: "notes", at: mcp.url, values: [], ask: "never" } });
  await u.shows((s) => runs(s) && one(s)?.state === "idle", "it is new");
  expect(await hang(u, a)).toEqual({ ok: true });
  expect(ownOf(await u.see(), a)).toBeUndefined();
});

test("they last over a restart and come back with a backup; those that cannot be read are not made up for with the usual ones", async () => {
  const { place, mcp, u: first, a } = await withServer();
  await give(first, a, [{ name: "X-Key", value: "a-key" }]);
  await give(first, "home:work", [{ name: "X-Key", value: "home-key" }]);
  await down(first);
  let u = await start(place);
  expect(await keys(u, mcp, "老房翻新", "home")).toEqual(["a-key", "home-key"]);
  await u.send({ kind: "backup_make" });
  const { path } = (await until(async () => (await u.see()).backup.last, "it is made"))!;
  await give(u, a, [{ name: "X-Key", value: "later-key" }]);
  await give(u, "home:work", []);
  expect(await u.send({ kind: "backup_restore", path, settings: true, agents: ["work"] })).toEqual({ ok: true });
  await u.host.idle();
  await u.shows((s) => runs(s) && ownOf(s, a) && ownOf(s, "home:work"), "they are back");
  expect(await keys(u, mcp, "老房翻新", "home")).toEqual(["a-key", "home-key"]);
  await down(u);
  // As on another machine: the key is not that one.
  u = await up(place, [], { key: new Uint8Array(32).fill(7) });
  await u.send({ kind: "plugin_update", agent: "work", plugin: { name: "notes", at: mcp.url, values: [{ name: "X-Key", value: "usual-key" }], ask: "never" } });
  await hang(u, "owner");
  await u.shows((s) => runs(s) && one(s).state === "idle", "it has the server");
  const { did } = await u.turn(async (call) => {
    await call("project_open", { project: "老房翻新" });
    return [await call("notes-look", { q: "a", project: "老房翻新" }), await call("notes-look", { q: "a", project: "owner" })];
  });
  expect(did.map((r) => r.code ?? r.ok)).toEqual(["invalid_input", true]);
  expect(mcp.state.calls.at(-1)!.key).toBe("usual-key");
  expect(ownOf(await u.see(), a)).toEqual({ names: ["X-Key"], lost: true });
  await give(u, a, [{ name: "X-Key", value: "again-key" }]);
  expect(await keys(u, mcp, "老房翻新")).toEqual(["again-key"]);
});

test("a server that moves elsewhere does not take them along", async () => {
  const { mcp, u, a } = await withServer();
  await give(u, a, [{ name: "X-Key", value: "a-key" }]);
  const other = server();
  const move = (at: string) => u.send({ kind: "plugin_update", agent: "work", plugin: { name: "notes", at, values: [{ name: "X-Key", value: "usual-key" }], ask: "never" } });
  // On the same one, they stay.
  await move(`${mcp.url}?v=2`);
  expect(ownOf(await u.see(), a)).toMatchObject({ names: ["X-Key"] });
  expect(ownOf(await u.see(), a)?.lost).toBeUndefined();
  await move(other.url);
  await u.shows((s) => ownOf(s, a)?.lost, "they are to be given again");
  await u.shows((s) => runs(s) && one(s).state === "idle", "it is there");
  expect(await keys(u, other, "home")).toEqual(["usual-key"]);
  expect(JSON.stringify(other.state.calls)).not.toContain("a-key");
});

test("a command that does not start with what it has starts once a project gives it its own, and what it says is told without them", async () => {
  const place = makePlace();
  const u = await start(place);
  const at = (how = "") => `${process.execPath} "${commandServer(place.dir)}" ${how}`;
  await u.send({ kind: "plugin_add", agent: "work", plugin: { name: "notes", at: at(), values: [], ask: "never" } });
  await u.shows((s) => one(s)?.state === "failed", "it did not start");
  const a = await u.make("老房翻新");
  await hang(u, a);
  await hang(u, "home:work", false);
  await give(u, a, [{ name: "KEY", value: "synthetic-ledger-key" }]);
  await u.shows((s) => runs(s) && one(s).state === "idle", "it starts");
  const { did } = await u.turn(async (call) => (await call("project_open", { project: "老房翻新" }), call("notes-look", { q: "a", project: "老房翻新" })));
  expect(did).toMatchObject({ ok: true });
  await u.send({ kind: "plugin_update", agent: "work", plugin: { name: "notes", at: at("broken"), values: [], ask: "never" } });
  await u.shows((s) => one(s).state === "failed", "it fails");
  await u.send({ kind: "plugin_retry", agent: "work", name: "notes" });
  const said = await u.shows((s) => one(s).state === "failed" && one(s).detail?.includes("•••") && one(s).detail, "it is said without the key");
  expect(said).not.toContain("synthetic-ledger-key");
});

test("one that does not start is tried with what a project was just given, then with what it has elsewhere", async () => {
  const place = makePlace();
  const u = await start(place);
  // It starts with one key only, and says whose it had.
  const path = commandServer(place.dir);
  writeFileSync(path, readFileSync(path, "utf8").replace("if (!process.env.KEY)", 'if (process.env.KEY !== "right-key")').replace('"KEY is not set"', '"not with " + process.env.WHO + ";"'));
  const spec = { name: "notes", at: `${process.execPath} "${path}"`, values: [{ name: "WHO", value: "all" }], ask: "never" as const };
  await u.send({ kind: "plugin_add", agent: "work", plugin: spec });
  await u.shows((s) => one(s)?.state === "failed", "it did not start");
  const [a, b] = [await u.make("老房翻新"), await u.make("新房")];
  for (const p of [a, b]) await hang(u, p);
  const says = (who: string) => u.shows((s) => one(s).state === "failed" && one(s).detail?.includes(`not with ${who};`), `it is told of ${who}`);
  await give(u, a, [{ name: "WHO", value: "a" }, { name: "KEY", value: "wrong-key" }]);
  await says("a");
  await give(u, b, [{ name: "WHO", value: "b" }, { name: "KEY", value: "worse-key" }]);
  await says("b");
  // The first of them still does not do.
  await give(u, b, [{ name: "WHO", value: "b" }, { name: "KEY", value: "right-key" }]);
  const starts = () => u.shows((s) => runs(s) && ["idle", "ready"].includes(ownOf(s, b)?.state ?? ""), "it starts with that");
  await starts();
  // Nothing was just given: each is tried, the one that does last.
  await u.send({ kind: "plugin_update", agent: "work", plugin: { ...spec, at: `${spec.at} broken` } });
  await u.shows((s) => one(s).state === "failed" && one(s).since, "it fails with any");
  await u.send({ kind: "plugin_update", agent: "work", plugin: spec });
  await starts();
  const { did } = await u.turn(async (call) => (await call("project_open", { project: "新房" }), call("notes-look", { q: "a", project: "新房" })));
  expect(did).toMatchObject({ ok: true });
});

test("a private server is private wherever it hangs, but where the owner opens it", async () => {
  const place = makePlace();
  const mcp = server();
  let u = await start(place);
  const spec = { name: "notes", at: mcp.url, values: [], ask: "never" as const };
  await u.send({ kind: "plugin_add", agent: "work", plugin: { ...spec, private: true } });
  await u.shows((s) => runs(s) && one(s)?.state === "idle", "it has the server");
  const [a, b] = [await u.make("老房翻新"), await u.make("新房")];
  for (const p of [a, b]) await hang(u, p);
  const hidden = (want: Record<string, boolean>) => u.shows((s) => runs(s) && one(s) && Bun.deepEquals(Object.fromEntries(one(s).mounts.map((m) => [m.project, m.private])), want), "it is private there");
  await hidden({ "home:work": true, [a]: true, [b]: true });
  expect(one(await u.see()).private).toBe(true);
  expect(await u.send({ kind: "mount_set", project: a, private: false, ...NOTES })).toEqual({ ok: true });
  await down(u);
  u = await start(place);
  await hidden({ "home:work": true, [a]: false, [b]: true });
  // What others may see of it is where it was opened.
  expect(u.host.projects.shown("work", NOTES).map((p) => p.id)).toEqual([a]);
  await u.send({ kind: "plugin_update", agent: "work", plugin: spec });
  await hidden({ "home:work": false, [a]: false, [b]: false });
});

test("what the owner said of a project stays when what is so by default changes", async () => {
  const place = makePlace();
  const mcp = server();
  const u = await start(place);
  const spec = { name: "notes", at: mcp.url, values: [], ask: "never" as const };
  const dir = join(place.dir, "a plugin");
  mkdirSync(dir);
  const install = async (over: object) => {
    writeFileSync(join(dir, "plugin.json"), JSON.stringify({ name: "field-notes", ...over }));
    expect(await u.send({ kind: "package_install", path: dir })).toMatchObject({ ok: true });
    // The agent starts again with it: what is said to it next waits for that.
    await u.host.idle();
  };
  writeFileSync(join(dir, "mcp.json"), JSON.stringify({ mcpServers: { web: { type: "http", url: mcp.url } } }));
  await install({ version: "1", private: true });
  await u.send({ kind: "package_set", agent: "work", package: "field-notes", ask: "never", values: [] });
  await u.shows((s) => runs(s) && s.parts.some((p) => p.name === "web"), "it has the plugin");
  expect(await u.send({ kind: "plugin_add", agent: "work", plugin: { ...spec, private: true } })).toEqual({ ok: true });
  await u.shows((s) => runs(s) && one(s)?.state === "idle", "it has the server");
  const [back, same, open, unsaid] = [await u.make("老房翻新"), await u.make("新房"), await u.make("装修"), await u.make("搬家")];
  const say = async (project: string, on: boolean, m: GivenPlugin) => expect(await u.send({ kind: "mount_set", project, private: on, ...m })).toEqual({ ok: true });
  for (const m of [NOTES, FIELD]) {
    for (const p of [back, same, open, unsaid]) expect(await hang(u, p, true, m)).toEqual({ ok: true });
    await say(back, false, m);
    await say(back, true, m);
    // As it is already: that is said too.
    await say(same, true, m);
    await say(open, false, m);
  }
  const are = (want: boolean[], what: string) =>
    u.shows((s) => {
      const at = [one(s)?.mounts, s.uses[0]?.mounts].map((on) => [back, same, open, unsaid].map((p) => on?.find((m) => m.project === p)?.private));
      return runs(s) && Bun.deepEquals(at, [want, want]);
    }, what);
  await are([true, true, false, true], "they are as it was said");
  const change = async (over: object) => {
    expect(await u.send({ kind: "plugin_update", agent: "work", plugin: { ...spec, ...over } })).toEqual({ ok: true });
    await u.shows((s) => runs(s) && one(s).state === "idle", "it has it again");
  };
  await change({});
  await install({ version: "2" });
  await are([true, true, false, false], "only where nothing was said is it as by default");
  await change({ private: true });
  await install({ version: "3", private: true });
  await are([true, true, false, true], "and again");
});

test("a plugin says itself that it is private, and has values of its own on a project; what it runs there is approved apart", async () => {
  const place = makePlace();
  const u = await start(place);
  const mcp = server();
  const dir = join(place.dir, "a plugin");
  mkdirSync(dir);
  commandServer(dir);
  const write = (over: object) => writeFileSync(join(dir, "plugin.json"), JSON.stringify({ name: "field-notes", version: "1", ...over }));
  write({ private: true });
  writeFileSync(join(dir, "mcp.json"), JSON.stringify({ mcpServers: { web: { type: "http", url: mcp.url, headers: { "X-Key": "${FIELD_KEY}" } }, local: { command: process.execPath, args: ["${PLUGIN_ROOT}/server with space.ts"], env: { KEY: "${FIELD_KEY}" } } } }));
  await u.send({ kind: "package_install", path: dir });
  expect((await u.see()).packages[0]!.private).toBe(true);
  await u.send({ kind: "package_set", agent: "work", package: "field-notes", ask: "never", values: [{ name: "FIELD_KEY", value: "usual-key" }] });
  await u.shows((s) => runs(s) && s.parts.some((p) => p.name === "web"), "it has it");
  const a = await u.make("老房翻新");
  await hang(u, a, true, FIELD);
  const mounts = async () => (await u.see()).uses[0]!.mounts;
  expect(await mounts()).toEqual([{ project: "home:work", private: true }, { project: a, private: true }]);
  expect(await give(u, a, [{ name: "FIELD_KEY", value: "house-key" }], FIELD)).toEqual({ ok: true });
  const part = (s: Snapshot, name: string, project?: string) => s.parts.find((p) => p.plugin === "field-notes" && p.name === name && p.project === project);
  const both = await u.shows((s) => runs(s) && part(s, "web")?.state && part(s, "web", a) && part(s, "local", a)?.state === "needs_approval" && part(s, "local")?.state === "needs_approval" && s, "each has parts of its own");
  expect(ownOf(both, a, FIELD)).toEqual({ names: ["FIELD_KEY"] });
  const { did } = await u.turn(async (call) => {
    await call("project_open", { project: "老房翻新" });
    return [await call("field-notes-web-look", { q: "a", project: "老房翻新" }), await call("field-notes-web-look", { q: "a", project: "home" })];
  });
  expect(did.map((r) => r.ok)).toEqual([true, true]);
  expect(mcp.state.calls.map((c) => c.key)).toEqual(["house-key", "usual-key"]);
  const t = await u.desk.trust("work", "field-notes", { name: "local", project: a });
  expect(JSON.stringify(t)).not.toContain("house-key");
  expect(await u.send({ kind: "package_trust", agent: "work", package: "field-notes", name: "local", project: a, hash: t.hash })).toEqual({ ok: true });
  const s = await u.shows((s) => part(s, "local", a)?.state !== "needs_approval" && part(s, "local", a)?.state !== "starting" && s, "it runs there");
  expect([part(s, "local", a)!.state, part(s, "local")!.state]).toEqual(["ready", "needs_approval"]);
  // As it is installed now is what it says.
  write({ version: "2" });
  await u.send({ kind: "package_install", path: dir });
  await until(async () => (await mounts()).every((m) => !m.private), "it is not private any more");
});
