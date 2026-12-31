import { expect, open, test } from "nsh/test";
import { viaSettings } from "./ways";

import { memory, mini, ownValuesWrong, usual } from "../data/fixture";
import { fixedDesk } from "../data/desk";
import { addressOf, mergedDesk } from "../data/hosts";
import { grantWhat, todosFor } from "../data/words";

const MINI = { key: "h1", name: "家里的 Mac mini", url: "http://127.0.0.1:4320", token: "t-mini" };
const page = async (kept: object[] = [MINI], network: Record<string, object> = {}) => {
  const app = await open("./Hosts.app.tsx", { clock: {}, width: 1280, height: 2000, platform: "macos", storage: { hosts: JSON.stringify(kept) }, network: network as never });
  // Those it keeps are there once its storage is read, which the clock does not know of.
  if (kept.length) await app.waitUntil(() => app.texts().some((t) => t.includes("2 台电脑")));
  await app.wait(50);
  return app;
};
type App = Awaited<ReturnType<typeof page>>;
const sent = (app: App) => (app.texts().find((t) => t.startsWith("sent:")) ?? "").slice(6).split(" | ");
const has = (app: App, part: string) => app.texts().some((t) => t.includes(part));
const toHosts = async (app: App) => {
  await app.press("设置");
  await app.press("电脑");
};

test("only a port on this machine is an address", () => {
  expect(["4320", " 127.0.0.1:4320 ", "http://localhost:4320/", "http://127.0.0.1:4320"].map(addressOf)).toEqual(Array(4).fill("http://127.0.0.1:4320"));
  expect(["example.com:4320", "192.0.2.4", "https://127.0.0.1:4320", "http://127.0.0.1.example.com:4320", "99999", "http://127.0.0.1:4320@example.com", ""].map(addressOf)).toEqual(Array(7).fill(null));
});

test("one computer is as it was: no headings, and the same snapshot", async () => {
  const here = fixedDesk(usual);
  expect(mergedDesk({ all: () => [{ key: "", name: "这台电脑", desk: here }] }).snapshot()).toBe(usual);
  const app = await page([]);
  expect(app.texts()).not.toContain("这台电脑");
});

test("agents of both are picked at the top and listed under their computer, and what is said goes to the right one", async () => {
  const app = await page();
  await app.hover("label:家务 PA");
  await app.wait(600);
  expect(app.texts()).toContain("家里的 Mac mini");
  expect(app.texts()).toContain("连着 2 台电脑");
  // On 现在, each computer's agents under its name, said once.
  const roster = app.texts().slice(app.texts().indexOf("14:20"), app.texts().indexOf("06:00"));
  expect(roster.slice(1, 3)).toEqual(["这台电脑", "工作 PA"]);
  expect(roster.filter((t) => t === "家里的 Mac mini")).toHaveLength(1);
  expect(roster[roster.indexOf("家里的 Mac mini") + 1]).toBe("家务 PA");
  // Both have an agent `work`.
  await app.press("家务 PA");
  await app.press("今天换");
  await app.wait(5500);
  await app.press("家务 PA · 设置");
  await app.press("暂停");
  expect(sent(app)).toEqual(["h1: answer work chat 4 a", "h1: agent_pause work"]);
  await app.press("对话");
  await app.press("家务 PA · 和你的对话");
  await app.waitFor("text:chat of h1");
  await app.press("工作 PA · 和你的对话");
  await app.waitFor("text:chat of here");
  await app.press("工作 PA >> nth=0");
  await app.press("工作 PA · 设置");
  await app.press("暂停");
  expect(sent(app).at(-1)).toBe("here: agent_pause work");
});

test("what was kept before the app had its id is taken over, once, and kept under the new one", async () => {
  const old = (dir: Record<string, string>) => ({
    process: { platform: "macos", dataDir: "/data/com.rien7.pahome" },
    "fs/promises": {
      readFile: async (path: string) => {
        const [, name] = /\/com\.example\.pahome\/([\w.]+)$/.exec(path) ?? [];
        if (!name || !(name in dir)) throw new Error("ENOENT");
        return dir[name];
      },
    },
  });
  const start = async (dir: Record<string, string>, storage: Record<string, string> = {}) => {
    const app = await open("./Hosts.app.tsx", { clock: {}, width: 1280, height: 2000, platform: "macos", storage, modules: old(dir) });
    await app.wait(50);
    return app;
  };
  const set = (name: string) => JSON.stringify(["set", "hosts", JSON.stringify([{ ...MINI, name }])]);
  const app = await start({ "storage.json": JSON.stringify({ hosts: JSON.stringify([{ ...MINI, name: "从前的" }]) }), "storage.log": `${set("后来的")}\n["set","ho` });
  await app.waitFor("text:后来的");
  expect(app.texts()).toContain(`kept: ${JSON.stringify([{ ...MINI, name: "后来的" }])}`);
  // Its own is there, also an empty one: the old directory is not asked again.
  expect(has(await start({ "storage.log": set("后来的") }, { hosts: "[]" }), "后来的")).toBe(false);
  // Taken away before the move, or nothing there at all.
  expect(has(await start({ "storage.log": `${set("后来的")}\n["remove","hosts"]\n` }), "后来的")).toBe(false);
  expect(has(await start({}), "连着 2 台电脑")).toBe(false);
});

test("a new agent is made on the computer picked first, with a runtime of that one", async () => {
  const app = await page();
  await app.press("新 agent");
  expect(app.texts()).toContain("Pi");
  await app.press("家里的 Mac mini");
  expect(app.texts()).not.toContain("Pi");
  expect(app.texts().some((t) => t.includes(" · 家里的 Mac mini"))).toBe(false);
  await app.type("名字", "园艺");
  await app.press("Claude Code");
  await app.press("建好它");
  expect(sent(app).at(-1)).toBe("h1: agent_create - 园艺 on claude");
});

test("who wrote in another computer's notes is an agent of that one", async () => {
  const hosts = [{ key: "", name: "这台电脑", desk: fixedDesk(usual, {}, memory) }, { key: "h1", name: "家里的 Mac mini", desk: fixedDesk(mini, {}, { "p-tank": { ...memory["p-move"]!, project: "p-tank" } }) }];
  const desk = mergedDesk({ all: () => hosts });
  const writers = async (project: string) => (await desk.memory(project))!.notes.find((n) => n.key === "notes/people.md")!;
  const [ours, theirs] = [await writers("p-move"), await writers("h1~p-tank")];
  expect([ours.lines[1]!.via!.agent, ours.revisions[0]!.agent]).toEqual(["work", "work"]);
  expect([theirs.lines[1]!.via!.agent, theirs.revisions[0]!.agent]).toEqual(["h1~work", "h1~work"]);
});

test("what is to do, and what hangs where, is told by the ids of its computer, and 我的待办 has only what is there", async () => {
  const work = usual.projects.find((p) => p.id === "home:work")!;
  const other = { ...mini, projects: mini.projects.map((p) => (p.kind === "home" ? { ...work, id: p.id } : p)), plugins: usual.plugins.slice(0, 1), grants: [{ agent: "work", principal: "work", what: "tool:add@p-tank", tool: "add", project: "p-tank" }], tasks: [{ ...usual.tasks[0]!, project: "p-tank" }], reminders: [{ ...usual.reminders[0]!, project: "owner" }, usual.reminders[1]!] };
  const s = mergedDesk({ all: () => [{ key: "", name: "这台电脑", desk: fixedDesk(usual, {}, memory) }, { key: "h1", name: "家里的 Mac mini", desk: fixedDesk(other, {}, {}) }] }).snapshot()!;
  const project = (id: string) => s.projects.find((p) => p.id === id)!;
  expect(todosFor(s, project("h1~p-tank")).map((x) => x.t.from)).toEqual(["h1~work"]);
  expect(project("h1~home:work").mounts.filter((m) => m.plugin === "package")[0]).toEqual({ plugin: "package", private: false, agent: "h1~work", name: "h1~field-notes" });
  expect(s.tasks.map((t) => t.project)).toContain("h1~p-tank");
  expect(s.reminders.filter((r) => r.agent.startsWith("h1~")).map((r) => r.project)).toEqual(["h1~owner", undefined]);
  expect(s.plugins.map((p) => p.mounts)).toContainEqual([{ project: "h1~home:work", private: false }]);
  expect(s.grants.filter((g) => g.project).map((g) => [g.what, grantWhat(g, s)])).toEqual([["tool:tracker__add_row@p-bids", "「供应商年审」的 tracker__add_row"], ["tool:add@p-tank", "「鱼缸换水」的 add"]]);
  expect(todosFor(s, project("owner")).map((x) => x.t.text)).not.toContain("周末换滤芯");
  expect(todosFor(s, project("h1~owner")).map((x) => x.t.text)).toContain("周末换滤芯");
  const app = await page();
  await app.press("项目 >> nth=0");
  await app.press("鱼缸换水 · 家里的 Mac mini");
  await app.press("做完了：周末换滤芯");
  expect(sent(app).at(-1)).toBe("h1: todo_change p-tank t-filter 1 true");
  // Which agent does it is told by the id it has there.
  await app.press("修改：周末换滤芯");
  await app.press("家务 PA 做");
  await app.press("保存");
  expect(sent(app).at(-1)).toBe("h1: todo_change p-tank t-filter 1 周末换滤芯 agent work");
  // So is whose plugin is hung there, and which.
  await app.press("挂上 field-notes");
  await app.wait(5200);
  expect(sent(app).at(-1)).toBe("h1: plugin_mount p-tank package work field-notes true");
  await app.press("笔记设为私密");
  await app.wait(5200);
  expect(sent(app).at(-1)).toBe("h1: mount_set p-tank true memory");
  await app.press("插件");
  await app.press("field-notes >> nth=3");
  await app.press("field-notes 设为私密");
  await app.wait(5200);
  expect(sent(app).at(-1)).toBe("h1: mount_set home:work true package work field-notes");
});

test("what a plugin has of its own on a project of another computer is told, given and approved with the ids it has there", async () => {
  const got: unknown[] = [];
  const there = { ...fixedDesk(ownValuesWrong), command: async (c: unknown) => (got.push(c), { ok: true as const }), trust: async (...x: unknown[]) => (got.push(x), null) };
  const desk = mergedDesk({ all: () => [{ key: "", name: "这台电脑", desk: fixedDesk(usual) }, { key: "h1", name: MINI.name, desk: there }] });
  const s = desk.snapshot()!;
  expect(s.parts.filter((p) => p.project).map((p) => [p.agent, p.plugin, p.project])).toEqual([["h1~work", "h1~field-notes", "h1~p-bids"]]);
  expect(s.plugins.find((p) => p.agent === "h1~work" && p.name === "tracker")!.mounts.at(-1)).toMatchObject({ project: "h1~p-bids", own: { names: ["X-Key"], state: "failed" } });
  await desk.trust("h1~work", "h1~field-notes", "local", "h1~p-bids");
  await desk.command({ kind: "package_trust", agent: "h1~work", package: "h1~field-notes", name: "local", project: "h1~p-bids", hash: "synthetic" });
  await desk.command({ kind: "mount_values", project: "h1~p-bids", plugin: "package", agent: "h1~work", name: "h1~field-notes", values: [] });
  expect(got).toEqual([
    ["work", "field-notes", "local", "p-bids"],
    { kind: "package_trust", agent: "work", package: "field-notes", name: "local", project: "p-bids", hash: "synthetic" },
    { kind: "mount_values", project: "p-bids", plugin: "package", agent: "work", name: "field-notes", values: [] },
  ]);
});

test("a project stays on its computer: read, changed and made there, with the agents of that one", async () => {
  const app = await page();
  await app.press("项目 >> nth=0");
  expect(app.texts()).toContain("我 · 家里的 Mac mini");
  await app.press("鱼缸换水 · 家里的 Mac mini");
  await app.press("改名字、agent 和目录");
  expect(app.texts()).not.toContain("生活 PA");
  await app.type("名字", "二");
  await app.press("存下");
  expect(sent(app).at(-1)).toBe("h1: project_save p-tank 鱼缸换水二 work");
  await app.press("收起来");
  await app.wait(5200);
  expect(sent(app).at(-1)).toBe("h1: project_archive p-tank");
  await app.press("回到项目");
  await app.press("新项目");
  await app.press("家里的 Mac mini");
  await app.type("名字", "花园");
  await app.press("谁参与：家务 PA");
  await app.press("建好");
  expect(sent(app).at(-1)).toBe("h1: project_save 花园 work");
});

test("an agent stays on its computer: its settings offer the runtimes there", async () => {
  const app = await page();
  await viaSettings(app, "家务 PA", "运行时与模型");
  expect(has(app, "Claude Code")).toBe(true);
  expect(app.texts()).not.toContain("Codex");
  // Where it runs is no setting of its own.
  expect(app.texts()).not.toContain("在哪台电脑");
});

test("a new agent like another, or from a template, is made on the same computer", async () => {
  const app = await page();
  await app.press("新 agent");
  // Only what is on the computer picked is there to start from.
  expect(app.texts()).not.toContain("家务 PA >> nth=1");
  await app.press("家里的 Mac mini");
  expect(app.texts()).not.toContain("工作 PA >> nth=1");
  await app.press("家务 PA >> nth=1");
  expect(app.texts()).not.toContain("Pi");
  await app.type("名字", "园艺");
  await app.press("建好它");
  expect(sent(app).at(-1)).toBe("h1: agent_create - 园艺 on claude like work");
  await app.press("新 agent");
  await app.press("家里的 Mac mini");
  await app.press("查资料的");
  await app.type("名字", "读书");
  await app.press("建好它");
  expect(sent(app).at(-1)).toBe("h1: agent_create - 读书 on claude like 1");
  await app.press("新 agent");
  // Each computer's templates, with the computer.
  expect(app.texts()).not.toContain("删掉");
  await app.press("家里的 Mac mini");
  await app.press("删掉");
  await app.wait(5500);
  expect(sent(app).at(-1)).toBe("h1: template_remove 1");
});

test("the owner's log is one, and an action is undone where it was done", async () => {
  const app = await page();
  await app.press("家务 PA");
  await app.press("家务 PA · 记录");
  await app.press("操作");
  await app.waitFor("text:撤销");
  await app.press("撤销 >> nth=0");
  await app.wait(5500);
  expect(sent(app).at(-1)).toMatch(/^h1: action_undo [0-9]{1,6}$/);
});

test("what is the owner's own is set once for all; what is a computer's, for the one picked", async () => {
  const app = await page();
  await app.press("设置");
  expect(app.texts()).toContain("每台电脑自己的");
  expect(app.texts()).toContain("各台电脑自己的");
  await app.press("东京");
  expect(sent(app)).toEqual(['here: settings_update {"timeZone":"Asia/Tokyo"}']);
  // Below, one computer's own: picking another leaves what is above as it is.
  await app.press("家里的 Mac mini");
  expect(app.texts().filter((t) => t === "东京")).toHaveLength(1);
  await app.press("一律不许");
  expect(sent(app).at(-1)).toBe('h1: settings_update {"approvals":"deny"}');
});

test("what is held for one computer goes to that one when another is picked", async () => {
  const app = await page();
  await app.press("设置");
  await app.press("直接放行");
  await app.press("家里的 Mac mini");
  expect(sent(app)).toEqual(['here: settings_update {"approvals":"allow"}']);
  await app.press("备份");
  await app.press("30 天 >> nth=0");
  expect(app.texts()).toContain("5 秒后清掉 30 天以前的对话");
  await app.press("这台电脑");
  expect(sent(app).at(-1)).toBe('h1: settings_update {"keepMessages":30}');
  expect(sent(app)).toHaveLength(2);
});

test("one that cannot be reached is said, and its agents stay without their buttons", async () => {
  const app = await page([{ ...MINI, url: "http://127.0.0.1:4399" }]);
  await app.hover("label:家务 PA");
  await app.wait(600);
  expect(app.texts()).toContain("家里的 Mac mini · 连不上");
  expect(app.texts()).toContain("2 台电脑，1 台连不上");
  expect(app.texts()).toContain("「家里的 Mac mini」现在连不上，它的 agent 是最后一次看到的样子");
  // The footer and the bar lead to the computers.
  await app.press("看看");
  expect(app.texts()).toContain("这个应用看着的");
  await app.press("现在");
  await app.press("2 台电脑，1 台连不上，看电脑");
  expect(app.texts()).toContain("这个应用看着的");
  await app.press("现在");
  await app.press("家务 PA");
  expect(app.texts()).toContain("连不上家里的 Mac mini");
  expect(app.texts()).not.toContain("暂停");
  await app.press("工作 PA");
  await app.press("工作 PA · 设置");
  expect(app.texts()).toContain("暂停");
});

test("a computer is added with its code, and kept with a token of its own", async () => {
  const app = await page([], { "POST http://127.0.0.1:4320/pair": { body: { ok: true, token: "t-new" } } });
  await toHosts(app);
  await app.press("加一台电脑");
  await app.type("那台电脑给的码", "k7mw-q2xf");
  await app.type("叫它什么", "书房");
  await app.type("它叫这台什么", "笔记本");
  await app.press("连上它");
  await app.waitFor("text:连着 2 台电脑");
  const asked = app.requests().at(-1)!;
  expect(JSON.parse(String(asked.body))).toEqual({ code: "k7mw-q2xf", name: "笔记本" });
  expect(asked.headers.authorization).toBeUndefined();
  expect(app.texts()).toContain("书房");
  const kept = app.texts().filter((t) => t.includes("t-new"));
  expect(kept).toEqual([`kept: ${JSON.stringify([{ key: "h1", name: "书房", url: "http://127.0.0.1:4320", token: "t-new" }])}`]);
});

const wrongs: [string, object, string][] = [
  ["a wrong code", { body: { ok: false, code: "invalid" } }, "码不对"],
  ["a code that is over", { body: { ok: false, code: "expired" } }, "这个码过期了"],
  ["a daemon from before the codes", { status: 401, body: { error: "unauthorized" } }, "那边的 daemon 太旧"],
  ["nobody there", { error: "connection refused" }, "那里没有 daemon 应答"],
];
for (const [what, answer, said] of wrongs)
  test(`${what} is said at its field, and nothing is added`, async () => {
    const app = await page([], { "POST http://127.0.0.1:4320/pair": answer });
    await toHosts(app);
    await app.press("加一台电脑");
    await app.type("那台电脑给的码", "AAAA-AAAA");
    await app.press("连上它");
    await app.wait(50);
    expect(has(app, said)).toBe(true);
    expect(has(app, "连着 2 台")).toBe(false);
  });

test("an address elsewhere, or one followed already, is not asked", async () => {
  const app = await page();
  await toHosts(app);
  await app.press("再加一台");
  await app.press("连上它");
  expect(has(app, "这个地址已经连着了")).toBe(true);
  await app.clear("通道在这台电脑上的端口");
  await app.type("通道在这台电脑上的端口", "example.com:4320");
  await app.press("连上它");
  expect(has(app, "要写这台电脑上的端口")).toBe(true);
  expect(app.requests().length).toBe(0);
});

test("renamed at once; removed after a while, unless taken back", async () => {
  const app = await page();
  await toHosts(app);
  await app.press("改名");
  await app.clear("这台叫什么");
  await app.type("这台叫什么", "客厅");
  await app.press("存下");
  expect(app.texts()).toContain("客厅");
  await app.press("移除");
  await app.press("撤回");
  await app.wait(5500);
  expect(app.texts()).toContain("客厅");
  await app.press("移除");
  await app.wait(5500);
  expect(app.texts()).not.toContain("家务 PA");
  expect(has(app, "不看「客厅」了")).toBe(true);
  // The daemon there is told nothing: it goes on.
  expect(sent(app)).toEqual(["none"]);
});

test("a code for another device is shown until it is taken back, and a device is shut out after a while", async () => {
  const app = await page([]);
  await toHosts(app);
  await app.press("给一个码");
  expect(app.texts()).toContain("K7MW-Q2XF");
  expect(has(app, "还能用 10 分钟")).toBe(true);
  await app.press("不用了");
  expect(app.texts()).not.toContain("K7MW-Q2XF");
  await app.press("收回");
  await app.wait(5500);
  expect(app.texts()).not.toContain("旧笔记本");
  expect(sent(app)).toEqual(["here: pair_begin", "here: pair_cancel", "here: device_remove 7"]);
});

test("a plugin is each computer's own: installed, given and taken away where it is", async () => {
  const app = await page();
  await app.press("插件");
  await app.press("家里的 Mac mini");
  await app.type("插件的目录", "~/plugins/other");
  await app.press("装上");
  await app.press("给谁用 field-notes：家务 PA");
  await app.press("移除 >> nth=1");
  await app.wait(5500);
  expect(sent(app)).toEqual(["h1: package_install ~/plugins/other", "h1: package_set work field-notes false", "h1: package_remove field-notes"]);
});

const toMove = async (app: App, agent = "生活 PA") => {
  await app.press(agent);
  await app.press(`${agent} · 设置`);
  await app.press("迁移到其他电脑");
};
const at = (port: number) => [{ ...MINI, url: `http://127.0.0.1:${port}` }];

test("an agent moves to another computer after a while: stopped here, carried in pieces, started there", async () => {
  const app = await page();
  await toMove(app);
  await app.press("搬过去");
  await app.wait(1000);
  await app.press("撤回");
  await app.wait(6000);
  expect(sent(app)).toEqual(["none"]);
  await app.press("搬过去");
  await app.wait(5500);
  expect(sent(app)).toEqual(["here: agent_remove life 家里的 Mac mini", "h1: piece - 0+60/100", "h1: piece p1 60+40/100", "h1: backup_restore /y/life.tar.gz"]);
  expect(has(app, "「生活 PA」搬到「家里的 Mac mini」了")).toBe(true);
  // Its page is open, where it is now.
  expect(has(app, "家里的 Mac mini · 没在回复谁")).toBe(true);
  await app.press("生活 PA · 设置");
  await app.press("暂停");
  expect(sent(app).at(-1)).toBe("h1: agent_pause life");
  await app.press("新 agent");
  expect(app.texts().some((t) => t.includes("搬去了「家里的 Mac mini」，在那边运行"))).toBe(true);
});

test("one that does not arrive goes on where it was", async () => {
  for (const [port, why] of [[4322, "半路断了"], [4323, ""]] as const) {
    const app = await page(at(port));
    await toMove(app);
    await app.press("搬过去");
    await app.wait(5500);
    expect(sent(app).at(-1)).toBe("here: agent_restore life");
    expect(has(app, `没搬成「生活 PA」：${why}`)).toBe(true);
    expect(has(app, "它还在「这台电脑」，照旧")).toBe(true);
    expect(app.texts().filter((t) => t === "生活 PA").length > 0).toBe(true);
  }
});

test("when the other one does not say whether it has it, it is not started here again", async () => {
  const app = await page(at(4324));
  await toMove(app);
  await app.press("搬过去");
  await app.wait(5500);
  expect(sent(app).at(-1)).toBe("h1: backup_restore /y/life.tar.gz");
  expect(has(app, "最后没应答，不知道「生活 PA」在那边起来没有")).toBe(true);
});

test("a place that is taken, a runtime that is not there and computers out of reach are said before", async () => {
  const app = await page();
  await toMove(app, "工作 PA");
  expect(has(app, "那边已经有一个 agent 占着它的位置")).toBe(true);
  expect(app.texts()).not.toContain("搬过去");
  await toMove(app, "家务 PA");
  expect(app.texts()).not.toContain("搬过去");
  const down = await page(at(4399));
  await toMove(down);
  expect(down.texts()).toContain("别的电脑现在都连不上，连上了再搬");
  const alone = await page([]);
  await alone.press("生活 PA");
  await alone.press("生活 PA · 设置");
  expect(alone.texts()).not.toContain("迁移到其他电脑");
});
