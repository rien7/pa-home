import { expect, open, test } from "nsh/test";
import { viaSettings } from "./ways";

import { codePlugin, usual } from "../data/fixture";
import { useLine, useStatus } from "../data/words";

const desktop = { clock: {}, width: 1280, height: 2600, platform: "macos" as const };
const sent = (app: { texts(): string[] }) => app.texts().find((t) => t.startsWith("sent:")) ?? "";
const page = async (scope?: string) => {
  const app = await open("./Packages.app.tsx", desktop);
  if (scope) await viaSettings(app, scope, "插件");
  else await app.press("插件");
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
  await app.press("field-notes >> nth=1");
  await app.press("field-notes 设为私密");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: mount_set home:life package life/field-notes private");
  await app.press("回到插件");
  await app.press("reading-list >> nth=1");
  expect(app.texts()).not.toContain("挂在哪");
  await expect(app.press("reading-list 设为私密")).rejects.toThrow();
});

test("a directory is installed, updated from where it was, and a wrong one is told why", async () => {
  const app = await page();
  await app.type("插件的目录", "/nowhere");
  // The first is of one the source has.
  await app.press("装上 >> nth=1");
  expect(app.texts()).toContain("没装上：那台电脑上没有这个目录");
  await app.clear("插件的目录");
  await app.type("插件的目录", "~/plugins/field-notes");
  await app.press("装上 >> nth=1");
  expect(app.texts()).toContain("「field-notes」装好了，挑一下给谁用");
  await app.press("从那里更新 >> nth=0");
  expect(sent(app)).toBe("sent: package_install /nowhere | package_install ~/plugins/field-notes | package_install /home/owner/plugins/field-notes");
});

test("a program of a plugin runs once its owner saw what it is", async () => {
  const app = await page("工作 PA");
  expect(app.texts()).toContain("有 1 个技能、说明，2 样要你看一下");
  expect(app.texts()).toContain("要登录");
  await app.press("field-notes >> nth=1");
  await app.press("看看它要运行什么");
  expect(app.texts()).toContain("/usr/bin/node /home/owner/.pa-home/plugins/field-notes/server.js --store /home/owner/.pa-home/agents/work/packages/field-notes");
  await app.press("让它运行");
  expect(app.texts()).toContain("local：接着，3 个工具");
  await app.press("登录");
  expect(app.openedUrls()).toEqual(["https://example.com/authorize?state=synthetic-3"]);
  await app.press("不让它运行了");
  expect(sent(app)).toBe("sent: package_trust work field-notes local synthetic | plugin_login work field-notes/web | package_untrust work field-notes local");
});

test("the values it wants are typed once, for one agent; how it is asked takes effect when picked", async () => {
  const app = await page("生活 PA");
  expect(app.texts()).toContain("它所在的电脑上没装这个，在上面装好就能接着用");
  expect(app.texts()).toContain("要填 1 项");
  await app.press("field-notes >> nth=1");
  expect(app.texts()).toContain("web：还差 FIELD_KEY");
  await app.press("FIELD_KEY，平时：还没填");
  await app.type("FIELD_KEY", "synthetic");
  await app.press("存下");
  await app.press("不用问你");
  expect(sent(app)).toBe('sent: package_set life field-notes {"values":[{"name":"FIELD_KEY","value":"synthetic"}]} | package_set life field-notes {"ask":"never"}');
  await app.press("再试一次");
  await app.press("回到插件");
  await app.press("reading-list >> nth=1");
  await app.press("reading-list 启用");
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

test("a plugin's code runs once its files were approved, and the approval is taken back as plainly", async () => {
  const app = await page();
  expect(app.texts()).toContain("带着 在 daemon 里运行的代码、给 agent 的说明");
  expect(app.texts()).toContain("它带着代码，要在 daemon 里运行。批准以前不会运行，它的工具也用不了");
  await app.press("lody 看看它的代码");
  expect(app.texts()).toContain("INSTRUCTIONS.md、daemon/cli.ts、daemon/index.ts、daemon/watch.ts、plugin.json");
  expect(app.texts()).toContain(codePlugin().code!.hash);
  await app.press("批准");
  expect(app.texts().some((t) => t.startsWith("它的代码在 daemon 里运行，"))).toBe(true);
  await app.press("lody 收回批准");
  expect(sent(app)).toBe(`sent: package_code_trust lody ${codePlugin().code!.hash} | package_code_untrust lody`);
  expect(app.texts()).toContain("它带着代码，要在 daemon 里运行。批准以前不会运行，它的工具也用不了");
});

test("a setting is picked from what its code lists, and what depends on it is listed again", async () => {
  const app = await page("工作 PA");
  expect(app.texts()).toContain("要填 1 项");
  await app.press("lody >> nth=1");
  await app.press("LODY_WORKSPACE，平时：还没填");
  expect(app.texts()).toContain("批准它的代码以后才列得出来");
  // Its code is approved from its page too.
  await app.press("lody 看看它的代码");
  await app.press("批准");
  // Listed now; the one the code says first is picked.
  await app.wait(50);
  expect(app.texts()).toContain("自己的");
  await app.press("团队");
  await app.press("存下");
  // What depends on it is listed by the one it has now.
  await app.press("LODY_MACHINE，平时：没给");
  await app.wait(50);
  expect(app.texts()).toContain("build (offline)");
  expect(app.texts()).not.toContain("laptop");
  await app.press("studio");
  await app.press("存下");
  expect(sent(app)).toBe(`sent: package_code_trust lody ${codePlugin().code!.hash} | package_set work lody {"values":[{"name":"LODY_WORKSPACE","value":"ws-team"}]} | package_set work lody {"values":[{"name":"LODY_WORKSPACE"},{"name":"LODY_MACHINE","value":"m-studio"}]}`);
  expect(app.texts()).not.toContain("还没填");
});

test("a computer is not set when it need not be; why the list is not there is said", async () => {
  const app = await page("工作 PA");
  await app.press("lody 看看它的代码");
  await app.press("批准");
  await app.press("lody >> nth=1");
  await app.press("LODY_WORKSPACE，平时：还没填");
  await app.wait(50);
  await app.press("存下");
  expect(sent(app)).toContain(`package_set work lody {"values":[{"name":"LODY_WORKSPACE","value":"ws-own"}]}`);
  // Saved: the computers of the one it has are listed.
  await app.press("LODY_MACHINE，平时：没给");
  await app.wait(50);
  expect(app.texts()).toContain("laptop");
  await app.press("不设");
  await app.press("存下");
  expect(sent(app).endsWith(`package_set work lody {"values":[{"name":"LODY_WORKSPACE"}]}`)).toBe(true);
});

test("what the sources have is installed and updated from there; one refused says why", async () => {
  const app = await page();
  expect(app.texts()).toContain("插件中心");
  expect(app.texts()).toContain("weather 1.0.0");
  await app.press("weather 装上");
  expect(app.texts()).toContain("没装上：下载下来的文件和来源列的不一样，没装");
  await app.press("lody 更新到 0.2.0");
  expect(app.texts()).toContain("「lody」换成现在的样子了。它带着代码，批准以后才会运行");
  await app.press("从那里更新 >> nth=2");
  expect(sent(app)).toBe("sent: package_install https://plugins.example.com/index.json weather | package_install https://plugins.example.com/index.json lody | package_install https://plugins.example.com/index.json lody");
});
