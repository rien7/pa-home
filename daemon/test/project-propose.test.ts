import { afterEach, expect, test } from "bun:test";
import { MOST_OPEN } from "../src/projects.ts";
import { until } from "./place.ts";
import { allDown, answer, asked, down, type Up, up } from "./up.ts";

afterEach(allDown);

const NAME = "老房翻新";
const WHY = "要跑好几个月，预算和进度得记在一处";
const propose = async (u: Up, name = NAME, agent = "work") => (await u.turn((call) => call("project_propose", { name, why: WHY }), agent)).did;
const rows = (u: Up) => u.host.projects.all().map(({ name, agents, archivedAt }) => ({ name, agents, away: !!archivedAt }));
const open = (u: Up) => u.host.projects.opened("work").map((id) => u.host.projects.all().find((p) => p.id === id)!.name);

test("a project an agent proposes is made once the owner agrees, with the agent in it, and is open for it, which it is told", async () => {
  const u = await up();
  expect(await propose(u)).toMatchObject({ code: "held" });
  const a = await asked(u);
  expect(a).toMatchObject({ stream: "chat", title: `Work 想建一个项目「${NAME}」。原因：${WHY}` });
  expect(a.options.map((o) => o.label)).toEqual(["建", "不建", "不建，并停下"]);
  expect([rows(u), open(u)]).toEqual([[], []]);
  await answer(u, "allow");
  await until(() => rows(u).length === 1, "it is made");
  await until(() => u.told("你允许的 建项目 已经执行了"), "it is told");
  expect([rows(u), open(u)]).toEqual([[{ name: NAME, agents: ["work"], away: false }], [NAME]]);
  expect((await u.desk.actions()).find((x) => x.did.kind === "project_add")).toMatchObject({ agent: { id: "work" }, did: { project: NAME } });
  // It goes on with it at once.
  expect((await u.turn((call) => call("project_status", { project: NAME, text: "在比价" }))).did).toMatchObject({ ok: true });
  // The first it has: it is told how they go.
  expect(u.told("project_open it first")).toBeGreaterThan(0);
}, 20_000);

test("when the owner does not want it nothing is made, and the agent is told; also after a restart", async () => {
  let u = await up();
  await propose(u);
  await answer(u, "deny");
  await until(() => u.told("不建"), "it is told");
  expect(rows(u)).toEqual([]);
  // They are not asked the same again.
  expect(await propose(u)).toMatchObject({ code: "denied", text: "the call was declined" });
  await propose(u, "报价");
  await asked(u);
  const { place } = u;
  await down(u);
  u = await up(place);
  await answer(u, "allow");
  await until(() => rows(u).length === 1, "it is made");
  await until(() => open(u).length === 1, "it is open");
}, 20_000);

test("where there is one of that name the owner is told so, and agrees that the agent has that one; it is taken back when it was put away, and that is undone", async () => {
  const u = await up();
  const id = await u.make(NAME, ["life"]);
  await u.turn(async (call) => (await call("project_open", { project: NAME }), call("project_status", { project: NAME, text: "水电改完" })), "life");
  await propose(u);
  const a = await asked(u);
  expect(a.title).toBe(`Work 想建一个项目「${NAME}」。这是已有的项目「${NAME}」；同意就让 agent 加入，不另建。原因：${WHY}`);
  expect(a.options[0]!.label).toBe("让它加入");
  await answer(u, "allow");
  await until(() => u.told("project_open it to read what is there"), "it is told");
  expect([rows(u), open(u)]).toEqual([[{ name: NAME, agents: ["life", "work"], away: false }], [NAME]]);
  // It has not read it, so it writes over nothing.
  expect((await u.turn((call) => call("project_status", { project: NAME, text: "刚开始" }))).did).toMatchObject({ code: "conflict" });
  // One it has is not proposed.
  expect(await propose(u)).toMatchObject({ code: "denied", text: expect.stringContaining(`you have it already: project_open ${NAME}`) });

  await u.send({ kind: "project_archive", project: id });
  await propose(u);
  expect((await asked(u)).title).toStartWith(`Work 想建一个项目「${NAME}」。这是已有的项目「${NAME}」，收起来了；同意就把项目拿回来，不另建。`);
  await answer(u, "allow");
  await until(() => !rows(u)[0]!.away && open(u).length === 1, "it is back");
  await u.send({ kind: "project_save", project: id, name: NAME, agents: ["life"] });
  await u.send({ kind: "project_archive", project: id });
  await propose(u);
  expect((await asked(u)).title).toContain("收起来了；同意就把项目拿回来，并让 agent 加入，不另建");
  await answer(u, "allow");
  await until(() => open(u).length === 1, "it is back, with the agent in it");
  expect(rows(u)).toEqual([{ name: NAME, agents: ["life", "work"], away: false }]);
  const [joined, back] = await u.desk.actions();
  expect([joined!.did, back!.did]).toEqual([{ kind: "project_change", project: NAME, joined: ["Work"] }, { kind: "project_restore", project: NAME }]);
  expect(await u.send({ kind: "action_undo", id: joined!.id })).toMatchObject({ ok: true });
  expect(rows(u)).toEqual([{ name: NAME, agents: ["life"], away: false }]);
}, 30_000);

test("with as many open as may be, it is made and not opened", async () => {
  const u = await up();
  const names = Array.from({ length: MOST_OPEN }, (_, i) => `报价 ${i}`);
  for (const name of names) await u.make(name);
  await u.turn(async (call) => {
    for (const project of names) expect(await call("project_open", { project })).toMatchObject({ ok: true });
    return call("project_propose", { name: NAME, why: WHY });
  });
  await answer(u, "allow");
  await until(() => u.told("It is not open, as too many others are"), "it is told");
  expect([rows(u).length, open(u)]).toEqual([MOST_OPEN + 1, names]);
}, 20_000);

test("it is not there in a conversation with others", async () => {
  const u = await up();
  expect(await u.send({ kind: "contact_save", agent: "work", contact: { name: "妈妈", description: "", kind: "person", identities: [{ bridge: "telegram", id: "8" }] } })).toEqual({ ok: true });
  const { inbox } = u.host.agents().find((a) => a.row.id === "work")!.hosted!;
  const says = async () => void (await inbox.append("contact:telegram:8", { author: "妈妈", body: { text: "在吗" } }, { basis: null }));
  const { did } = await u.turn((call) => call("project_propose", { name: NAME, why: WHY }).catch((e: Error) => e.message), "work", says, "c:妈妈");
  expect(did).toBe("no tool project_propose");
}, 20_000);
