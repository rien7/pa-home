import { expect, open, test } from "nsh/test";

import { usual } from "../data/fixture";
import { useLine, useStatus } from "../data/words";

const desktop = { clock: {}, width: 1280, height: 2600, platform: "macos" as const };
const sent = (app: { texts(): string[] }) => app.texts().find((t) => t.startsWith("sent:")) ?? "";
const page = async (scope?: string) => {
  const app = await open("./Packages.app.tsx", desktop);
  if (scope) await app.press(scope);
  await app.press("插件");
  return app;
};

test("what is installed says what is in it, what of it does not work, and who has it", async () => {
  const app = await page();
  for (const t of ["带着 2 个技能、2 个 MCP 服务器、给 agent 的说明，要填 FIELD_KEY", "web：https://mcp.example.com/field-notes", "钩子：这里不支持，不会用到", "MCP 服务器 old：读不懂，用不了（mcp.json: old: transport sse is not supported）"]) expect(app.texts()).toContain(t);
  await app.press("给谁用 field-notes：工作 PA");
  await app.press("给谁用 reading-list：工作 PA");
  expect(sent(app)).toBe("sent: package_set work field-notes false | package_set work reading-list true");
});

test("one whose servers hang nowhere is not still going in; one of skills alone hangs on nothing", async () => {
  const [u, a] = [{ ...usual.uses[0]!, mounts: [] }, usual.agents[0]!];
  expect([useLine(u, [], a, false), useStatus(u, [], a, false)]).toEqual(["装好了", "planned"]);
  expect([useLine(u, [], a), useStatus(u, [], a)]).toEqual(["正在装进去", "live"]);
  const app = await page("生活 PA");
  expect(app.texts()).toContain("reading-list");
  expect(app.texts()).not.toContain("没挂在任何项目上，它的工具现在用不了。在项目页里挂上");
});

test("an installed plugin is made private where it hangs; one of skills alone has nothing to be private", async () => {
  const app = await page("生活 PA");
  await app.press("field-notes 设为私密");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: mount_set home:life package life/field-notes private");
  await expect(app.press("reading-list 设为私密")).rejects.toThrow();
});

test("a directory is installed, updated from where it was, and a wrong one is told why", async () => {
  const app = await page();
  await app.type("插件的目录", "/nowhere");
  await app.press("装上");
  expect(app.texts()).toContain("没装上：那台电脑上没有这个目录");
  await app.clear("插件的目录");
  await app.type("插件的目录", "~/plugins/field-notes");
  await app.press("装上");
  expect(app.texts()).toContain("「field-notes」装好了，挑一下给谁用");
  await app.press("从那里更新 >> nth=0");
  expect(sent(app)).toBe("sent: package_install /nowhere | package_install ~/plugins/field-notes | package_install /home/owner/plugins/field-notes");
});

test("a program of a plugin runs once its owner saw what it is", async () => {
  const app = await page("工作 PA");
  expect(app.texts()).toContain("有 1 个技能、说明，2 样要你看一下");
  await app.press("看看它要运行什么");
  expect(app.texts()).toContain("/usr/bin/node /home/owner/.pa-home/plugins/field-notes/server.js --store /home/owner/.pa-home/agents/work/packages/field-notes");
  await app.press("让它运行");
  expect(app.texts()).toContain("local：接着，3 个工具");
  await app.press("登录");
  expect(app.openedUrls()).toEqual(["https://example.com/authorize?state=synthetic-3"]);
  await app.press("不让它运行了");
  expect(sent(app)).toBe("sent: package_trust work field-notes local synthetic | plugin_login work field-notes/web | package_untrust work field-notes local");
});

test("the values it wants are typed once, for one agent; what is not typed stays", async () => {
  const app = await page("生活 PA");
  expect(app.texts()).toContain("web：还差 FIELD_KEY");
  expect(app.texts()).toContain("这台电脑上没装它，在上面装好就能接着用");
  await app.press("填上");
  await app.type("FIELD_KEY", "synthetic");
  await app.press("不用问你");
  await app.press("存下");
  expect(sent(app)).toBe('sent: package_set life field-notes {"ask":"never","values":[{"name":"FIELD_KEY","value":"synthetic"}]}');
  await app.press("再试一次");
  await app.press("启用");
  expect(sent(app)).toContain("plugin_retry life field-notes local | package_set life reading-list true");
});

test("removing one is held, and can be taken back", async () => {
  const app = await page();
  await app.press("移除 >> nth=0");
  await app.press("撤回");
  await app.wait(6000);
  expect(sent(app)).toBe("sent: none");
  await app.press("移除 >> nth=0");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: package_remove field-notes");
  expect(app.texts()).toContain("移除了「field-notes」，填过的值和登录也删了；它在各个 agent 那里存的东西还在");
});
