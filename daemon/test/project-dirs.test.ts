import { afterEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { until } from "./place.ts";
import { allDown, down, type Up, up } from "./up.ts";

afterEach(allDown);

const dir = (u: Up, name: string) => {
  const path = join(u.place.dir, name);
  mkdirSync(path, { recursive: true });
  return path;
};
const own = (u: Up) => join(u.place.dir, "agents/work/work");

test("a worker sent for a project works in its directory; for one without, or for none, in the agent's own, where the agent stays", async () => {
  const u = await up();
  const reno = dir(u, "reno");
  const id = await u.make("老房翻新");
  await u.make("报价");
  expect(await u.send({ kind: "project_save", project: id, name: "老房翻新", agents: ["work"], cwd: ` ${reno} ` })).toMatchObject({ ok: true });
  expect((await u.project("老房翻新")).cwd).toBe(reno);
  // In one turn: what the workers say wakes the agent.
  const { system, did } = await u.turn(async (call) => {
    const start = (title: string, project?: string) => call("task_start", { title, brief: "量", ...(project ? { project } : {}) });
    const opened = [await call("project_open", { project: "老房翻新" }), await call("project_open", { project: "报价" })];
    return { opened, started: [await start("一", "老房翻新"), await start("二", "报价"), await start("三")] };
  });
  expect(did.started.map((r) => r.ok)).toEqual([true, true, true]);
  const where = async (title: string) => {
    const task = await u.shows((s) => s.tasks.find((t) => t.title === title), "the task is shown");
    await until(() => u.worked(task.id).length > 0, "it is worked on");
    return new Set(u.worked(task.id));
  };
  expect([await where("一"), await where("二"), await where("三")]).toEqual([new Set([reno]), new Set([own(u)]), new Set([own(u)])]);
  expect(JSON.parse(system).cwd).toBe(own(u));
  // It is told where they do, for what it asks of them.
  expect(did.opened[0]!.text).toContain(`The workers you send for it work in ${reno}.`);
  expect(did.opened[1]!.text).not.toContain("work in");
}, 20_000);

test("the owner's conversation sends files from the directories of its projects, kept as they were then; one with others does not", async () => {
  const u = await up();
  const put = (path: string, name: string) => (mkdirSync(path, { recursive: true }), writeFileSync(join(path, name), name), join(path, name));
  const save = async (name: string, agents: string[], cwd: string) => {
    const r = await u.send({ kind: "project_save", name, agents, cwd });
    return r.ok ? r.project! : "";
  };
  const [reno, trip, theirs] = [dir(u, "reno"), dir(u, "trip"), dir(u, "theirs")];
  await save("老房翻新", ["work"], reno);
  const away = await save("旅行", ["work"], trip);
  await save("别人的", ["life"], theirs);
  const files = [put(join(reno, "图"), "量房.md"), put(trip, "行程.md"), put(theirs, "a.md"), put(reno, ".env")];
  const h = u.host.agents().find((a) => a.row.id === "work")!.hosted!;
  const sends = async (run?: string) => (await Promise.all(files.map((f) => h.channels.files.attach!(f, "work", { inbox: h.inbox, stream: "chat", ...(run ? { run } : {}) })))).map((a) => a && fileURLToPath(a.uri));
  // None of them needs to be open.
  const [sent, ...rest] = await sends();
  expect(rest).toEqual([expect.stringContaining("行程.md"), null, null]);
  writeFileSync(files[0]!, "later");
  expect(readFileSync(sent!, "utf8")).toBe("量房.md");
  expect(sent).toStartWith(join(u.place.dir, "agents/work/files"));
  expect(await sends("c:妈妈")).toEqual([null, null, null, null]);
  await u.send({ kind: "project_archive", project: away });
  expect((await sends())[1]).toBeNull();
  // It names them by their full path, so it is given that.
  await save("家目录", ["work"], "~");
  expect((await u.turn((call) => call("project_open", { project: "家目录" }))).did.text).toContain(`work in ${homedir()}. You may send files from there`);
}, 20_000);

test("only a directory that is there is taken; one that is gone since does not keep the rest from being changed; a change is noted, and undone", async () => {
  let u = await up();
  const [a, b] = [dir(u, "a"), dir(u, "b")];
  const save = (more: object, project?: string) => u.send({ kind: "project_save", ...(project ? { project } : {}), name: "报价", agents: ["work"], ...more });
  for (const cwd of ["a", join(a, "none"), join(u.place.dir, "host.db")]) expect(await save({ cwd })).toMatchObject({ ok: false, code: "invalid", field: "cwd" });
  expect((await u.see()).projects.some((p) => p.name === "报价")).toBe(false);
  const made = await save({ cwd: a });
  const id = made.ok ? made.project! : "";
  expect((await u.desk.actions())[0]).toMatchObject({ did: { kind: "project_add" } });
  await save({ cwd: b }, id);
  const [moved] = await u.desk.actions();
  expect(moved!.did).toEqual({ kind: "project_change", project: "报价", cwd: { was: a, now: b } });
  expect(await u.send({ kind: "action_undo", id: moved!.id })).toMatchObject({ ok: true });
  // It is there after a restart.
  const { place } = u;
  await down(u);
  u = await up(place);
  expect((await u.project("报价")).cwd).toBe(a);
  rmSync(a, { recursive: true });
  expect(await save({ name: "三家报价", cwd: a }, id)).toMatchObject({ ok: true });
  expect(await u.project("三家报价")).toMatchObject({ cwd: a });
  await save({ name: "三家报价" }, id);
  expect(await u.project("三家报价")).not.toHaveProperty("cwd");
  expect((await u.desk.actions())[0]!.did).toEqual({ kind: "project_change", project: "三家报价", cwd: { was: a } });
}, 20_000);

test("it comes back with the project from a backup, where there is such a directory", async () => {
  const u = await up();
  const [a, b] = [dir(u, "a"), dir(u, "b")];
  const save = async (project: string | undefined, name: string, cwd?: string) => {
    const r = await u.send({ kind: "project_save", ...(project ? { project } : {}), name, agents: ["work"], ...(cwd ? { cwd } : {}) });
    return r.ok ? r.project! : "";
  };
  const ids = [await save(undefined, "报价", a), await save(undefined, "老房翻新", b)];
  const { projects } = await u.host.projects.keep();
  const brought: string[] = [];
  const bring = () => u.host.projects.bring(projects, async () => "", (x) => void brought.push(x.name));
  await bring();
  expect(brought).toEqual([]);
  await save(ids[0], "报价", b);
  await save(ids[1], "老房翻新", a);
  rmSync(b, { recursive: true });
  await bring();
  expect(brought.toSorted()).toEqual(["报价", "老房翻新"].toSorted());
  expect(ids.map((id) => u.host.projects.all().find((p) => p.id === id)!.cwd)).toEqual([a, undefined]);
}, 20_000);
