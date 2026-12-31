import { expect, open, test } from "nsh/test";

import type { Did } from "../../protocol/src/index.ts";
import { actions, usual } from "../data/fixture";
import { didWord, findActions } from "../data/actions";

test("a line says what was done, and what it was before", () => {
  expect(didWord({ kind: "answer", title: "去吗？", choice: "去", text: "下午" }, usual)).toEqual({ text: "答了「去吗？」", detail: "去，还说：下午" });
  expect(didWord({ kind: "settings_update", setting: "timeZone", was: {}, now: { timeZone: "Asia/Tokyo" } }, usual)).toEqual({ text: "改了设置：时区", detail: "跟着电脑 → 东京" });
  expect(didWord({ kind: "agent_update", fields: ["runtime"], was: { runtime: "claude" }, now: { runtime: "codex" } }, usual).detail).toBe("Claude Code → Codex");
  expect(didWord({ kind: "memory_edit", lines: [{ was: "- a", text: null }, { was: "- b", text: null }] }, usual)).toEqual({ text: "删了 2 条记忆", detail: "a\nb" });
});

test("a project's status and one that is back from a backup are told by its name", () => {
  const moved = (cwd: { was?: string; now?: string }) => didWord({ kind: "project_change", project: "报价", cwd }, usual).detail;
  expect(moved({ now: "~/a" })).toBe("worker 改到 ~/a 干活");
  expect(moved({ was: "~/a", now: "~/b" })).toBe("worker 改到 ~/b 干活，原来在 ~/a");
  expect(moved({ was: "~/b" })).toBe("worker 不再在 ~/b 干活，回到 agent 自己的目录");
  expect(didWord({ kind: "project_status", project: "报价", was: "旧的", text: "新的" }, usual)).toEqual({ text: "改了「报价」的现状", detail: "新的" });
  expect(didWord({ kind: "project_status_confirm", project: "报价", text: "等报价" }, usual)).toEqual({ text: "说「报价」的现状还是这样", detail: "等报价" });
  expect(didWord({ kind: "project_status", project: "报价", was: "旧的", text: "" }, usual)).toEqual({ text: "清空了「报价」的现状", detail: "旧的" });
  const at = { kind: "backup_restore" as const, madeAt: usual.now };
  expect([didWord({ ...at, project: "报价" }, usual), didWord({ ...at, owner: true }, usual), didWord(at, usual)].map((w) => w.text.split("恢复到")[0])).toEqual(["把「报价」", "把「我」", "把它"]);
});

test("found by any word on screen, all of them", () => {
  const ids = (q: string) => findActions(actions, q, usual).map((a) => a.id);
  expect(ids("洁家")).toEqual([20]);
  expect(ids("生活 昨天 答了")).toEqual([14]);
  expect(ids("SEND_MAIL")).toEqual([18]);
  expect(ids(" ")).toHaveLength(actions.length);
});

const page = async () => {
  const app = await open("./Actions.app.tsx", { clock: {}, width: 1280, height: 1600, platform: "macos" });
  await app.press("日志 >> nth=0");
  await app.press("你做的");
  await app.waitFor("text:改了一条记忆");
  return app;
};

test("what was done to todos and plugins, and that an agent hung one up itself", () => {
  const todo = { text: "交物业费", by: "owner" as const, done: false };
  const word = (did: Did) => { const w = didWord(did, usual); return [w.text, w.detail]; };
  expect(word({ kind: "plugin_mount", plugin: "todo", on: true, self: true, project: "老房翻新" })).toEqual(["它自己动手，给「老房翻新」挂上了待办", undefined]);
  expect(word({ kind: "plugin_mount", plugin: "todo", on: false, project: "老房翻新" })).toEqual(["从「老房翻新」卸下了待办", undefined]);
  expect(word({ kind: "plugin_mount", plugin: "todo", on: false, owner: true })[0]).toBe("从「我」卸下了待办");
  expect(word({ kind: "plugin_mount", plugin: "server", name: "tracker", on: true, self: true, project: "老房翻新" })[0]).toBe("它自己动手，给「老房翻新」挂上了 tracker");
  expect(word({ kind: "plugin_mount", plugin: "package", name: "field-notes", on: false })[0]).toBe("从它自己卸下了 field-notes");
  expect(word({ kind: "contact_remove", contact: "小林", note: true })).toEqual(["删了联系人「小林」，连同记下的关于对方的事", undefined]);
  expect(word({ kind: "contact_remove", contact: "小林" })[0]).toBe("删了联系人「小林」");
  expect(word({ kind: "mount_set", plugin: "memory", private: false, owner: true })).toEqual(["把「我」的笔记改成了不再私密", undefined]);
  expect(word({ kind: "mount_values", plugin: "server", name: "tracker", values: ["X-Key", "X-Team"], project: "老房翻新" })).toEqual(["改了「老房翻新」的 tracker 单独用的值", "X-Key、X-Team"]);
  expect(word({ kind: "mount_values", plugin: "package", name: "field-notes", values: [], owner: true })).toEqual(["让「我」的 field-notes 用回默认的值", undefined]);
  expect(word({ kind: "mount_set", plugin: "server", name: "tracker", private: true, project: "老房翻新" })[0]).toBe("把「老房翻新」的 tracker 设成了私密");
  expect(word({ kind: "revoke_grant", what: "write", project: "老房翻新" })).toEqual(["收回了长期允许的 write", "只在「老房翻新」里有效的"]);
  expect(word({ kind: "revoke_grant", what: "write", home: true, worker: "research" })[1]).toBe("给它的 worker（research）的，只在它自己那里有效的");
  expect(word({ kind: "revoke_grant", what: "write" })[1]).toBeUndefined();
  expect(word({ kind: "todo_add", text: "交物业费", by: "agent", agent: "生活 PA" })).toEqual(["在它自己的待办里加了一件", "交物业费（生活 PA 做）"]);
  expect(word({ kind: "todo_change", owner: true, was: todo, now: { ...todo, done: true } })).toEqual(["把「我」的一件待办标成做完了", "交物业费"]);
  expect(word({ kind: "todo_change", owner: true, was: todo, now: { ...todo, text: "交水费", by: "agent", agent: "生活 PA" } })).toEqual(["改了「我」的一件待办", "交物业费\n→ 交水费（你做 → 生活 PA 做）"]);
  expect(word({ kind: "todo_change", owner: true, was: { ...todo, by: "agent", agent: "生活 PA" }, now: { ...todo, by: "agent", agent: "工作 PA" } })[1]).toBe("交物业费（生活 PA 做 → 工作 PA 做）");
  // One that is gone for good has no name.
  expect(word({ kind: "todo_add", text: "交物业费", by: "agent", owner: true })[1]).toBe("交物业费（agent 做）");
  expect(word({ kind: "todo_remove", project: "老房翻新", text: "交物业费", by: "owner" })).toEqual(["删了「老房翻新」的一件待办", "交物业费"]);
});

test("undone where it can be; what moved on says so at its line", async () => {
  const app = await page();
  expect(app.texts().filter((t) => t === "撤销")).toHaveLength(10);
  await app.press("撤销 >> nth=0");
  await app.wait(50);
  expect(app.texts().filter((t) => t === "撤销")).toHaveLength(9);
  expect(app.texts().filter((t) => t === "撤销了")).toHaveLength(2);
  for (let i = 0; i < 6; i++) {
    await app.press("撤销 >> nth=0");
    await app.wait(50);
  }
  await app.press("撤销 >> nth=0");
  await app.waitFor("text:没撤销：那之后又变过了，撤不回去");
});

test("searched as it is typed; an agent's record has only its own", async () => {
  const app = await page();
  await app.type("找你做过的事", "微信");
  await app.wait(20);
  expect(app.texts()).toContain("接上了微信");
  expect(app.texts()).not.toContain("改了一条记忆");
  await app.clear("找你做过的事");
  await app.type("找你做过的事", "没有的事");
  await app.waitFor("text:没有提到「没有的事」的");
  await app.clear("找你做过的事");
  await app.press("工作 PA");
  await app.press("工作 PA · 记录");
  await app.press("操作");
  await app.waitFor("text:收回了长期允许的 send_mail");
  expect(app.texts()).not.toContain("接上了微信");
  expect(app.texts()).not.toContain("改了设置：安静时段");
});
