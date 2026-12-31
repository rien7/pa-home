import { expect, open, test } from "nsh/test";

import { usual } from "../data/fixture";
import { pasted, toolName } from "../data/mcp";
import { hangsLine, unusableLine } from "../data/words";

const desktop = { clock: {}, width: 1280, height: 2400, platform: "macos" as const };
const sent = (app: { texts(): string[] }) => app.texts().find((t) => t.startsWith("sent:")) ?? "";
const page = async (entry = "./Plugins.app.tsx") => {
  const app = await open(entry, desktop);
  await app.press("插件");
  return app;
};

test("each server says how it stands in the list; on its page what it asks, and it is turned off and signed out of there", async () => {
  const app = await page("./Servers.app.tsx");
  for (const t of ["接着，12 个工具", "接好了，23 个工具，用到时会启动", "MCP 服务器 · 会改东西的先问你", "MCP 服务器 · 每次都先问你"]) expect(app.texts()).toContain(t);
  await app.press("notes");
  expect(app.texts()).toContain("工作 PA 的 MCP 服务器");
  await app.press("notes 停用");
  await app.press("回到插件");
  await app.press("tracker");
  await app.press("tracker 退出登录");
  expect(sent(app)).toBe("sent: plugin_set work notes false | plugin_logout work tracker");
});

test("where a server hangs is told unless it is with its agent alone; hung nowhere, it is of no use, and what cannot be used says why", async () => {
  const app = await page("./Servers.app.tsx");
  // `notes` hangs with its agent alone, `tracker` on a project too.
  expect(app.texts().filter((t) => /^(没)?挂在/.test(t))).toEqual(["挂在它自己、「供应商年审」"]);
  const wrong = await page();
  // The one project it hangs on is put away.
  expect(wrong.texts()).toContain("接好了，6 个工具");
  // The agent has not opened the one project this one hangs on.
  expect(wrong.texts()).toContain("挂在「供应商年审」，agent 打开项目后才能用");
  const [work, life] = usual.agents;
  const on = (...ids: string[]) => ids.map((project) => ({ project, private: false }));
  expect([hangsLine(usual, life!, on("p-move")), hangsLine(usual, work!, on("p-move")), hangsLine(usual, work!, on("owner", "p-move"))]).toEqual(["挂在「老房翻新」", "挂在「老房翻新」，agent 打开项目后才能用", "挂在「我」、「老房翻新」"]);
  expect(wrong.texts()).toContain("没挂在任何项目上，它的工具现在用不了。在项目页里挂上");
  await wrong.press("maps");
  expect(wrong.texts()).toContain("2 个工具用不了：它们自己有一个字段叫 project，和用来说「给哪个项目用」的那个重名（save_place、list_places）");
  expect([unusableLine({}), unusableLine({ unusable: [] })]).toEqual([undefined, "有的工具用不了：它们自己有一个字段叫 project，和用来说「给哪个项目用」的那个重名"]);
});

test("a server is made private on its page in each project it hangs on by itself, after a hold, and says where it is", async () => {
  const app = await page("./Servers.app.tsx");
  await app.press("tracker");
  expect(app.texts()).toContain("私密：读过外来的内容以后，要往里写会先问你");
  await app.press("tracker 在它自己那里设为私密");
  await app.press("撤回");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: none");
  await app.press("tracker 在它自己那里设为私密");
  await app.wait(5200);
  expect(app.texts()).toContain("把它自己的 tracker 设成了私密");
  await app.press("tracker 在「供应商年审」里不再私密");
  await app.wait(5200);
  // In one place alone: which one goes without saying.
  await app.press("回到插件");
  await app.press("notes");
  await app.press("notes 设为私密");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: mount_set home:work server work/tracker private | mount_set p-bids server work/tracker open | mount_set home:work server work/notes private");
  // One that hangs only on a project put away is private nowhere.
  const wrong = await page();
  await wrong.press("recipes");
  expect(wrong.texts()).not.toContain("recipes 设为私密");
});

test("the list says what waits for the owner; what went wrong is on the page as it was said, and can be tried again", async () => {
  const app = await page();
  expect(app.texts()).toContain("启动了，但一直没有回应。它要是后来答了，会自己接上");
  expect(app.texts()).toContain("读不出存着的 HOME_TOKEN，要重新填一下");
  expect(app.texts().filter((t) => t === "要登录")).toHaveLength(3);
  expect(app.texts()).toContain("要填 1 项");
  await app.press("notes");
  expect(app.texts()).toContain("MCP error -32000: Connection closed\nError: cannot open ~/Notes: no such directory");
  await app.press("再试一次");
  await app.press("回到插件");
  await app.press("music");
  await app.press("music 启用");
  expect(sent(app)).toBe("sent: plugin_retry work notes | plugin_set life music true");
});

test("a server is added by hand, its secret masked and sent once", async () => {
  const app = await page("./Servers.app.tsx");
  await app.press("接 MCP 服务器 >> nth=1");
  await app.press("接上");
  expect(app.texts()).toContain("用小写字母、数字和 -，以字母开头，最多 24 个");
  await app.type("名字", "home");
  await app.type("命令或网址", "npx -y @example/home-server");
  await app.press("加一项");
  await app.type("第 1 项的名字", "HOME_TOKEN");
  await app.press("接上");
  expect(app.texts()).toContain("有一项还没填值");
  await app.type("第 1 项的值", "synthetic");
  await app.press("每次都先问你");
  await app.press("接上");
  expect(sent(app)).toBe('sent: plugin_add life {"name":"home","at":"npx -y @example/home-server","values":[{"name":"HOME_TOKEN","value":"synthetic"}],"ask":"always"}');
});

test("a server is private wherever it hangs when the owner says so as it is added", async () => {
  const app = await page("./Servers.app.tsx");
  await app.press("接 MCP 服务器 >> nth=1");
  await app.type("名字", "mail");
  await app.type("命令或网址", "https://example.com/mcp");
  await app.press("默认私密");
  await app.press("接上");
  expect(sent(app)).toBe('sent: plugin_add life {"name":"mail","at":"https://example.com/mcp","values":[],"ask":"writes","private":true}');
});

test("the JSON other programs take fills the form in", async () => {
  const app = await page("./Servers.app.tsx");
  await app.press("接 MCP 服务器 >> nth=0");
  await app.type("命令或网址", '{"mcpServers":{"My Notes":{"command":"npx","args":["-y","@example/n","/a b"],"env":{"KEY":"synthetic"}}}}');
  await app.press("接上");
  expect(sent(app)).toBe(`sent: plugin_add work {"name":"my-notes","at":"npx -y @example/n '/a b'","values":[{"name":"KEY","value":"synthetic"}],"ask":"writes"}`);
});

test("how it is used takes effect when picked; a value is changed alone, and what is not typed again stays", async () => {
  const app = await page("./Servers.app.tsx");
  await app.press("notes");
  await app.press("不用问你");
  await app.press("默认私密");
  expect(sent(app)).toBe('sent: plugin_set work notes never | plugin_update work {"name":"notes","at":"npx -y @example/notes-server ~/Notes","values":[{"name":"NOTES_KEY"}],"ask":"writes","private":true}');
  await app.press("NOTES_KEY，平时：存着");
  await app.press("存下");
  expect(app.texts()).toContain("还没填");
  await app.type("NOTES_KEY", "synthetic-2");
  await app.press("存下");
  expect(sent(app).endsWith('plugin_update work {"name":"notes","at":"npx -y @example/notes-server ~/Notes","values":[{"name":"NOTES_KEY","value":"synthetic-2"}],"ask":"writes"}')).toBe(true);
  await app.press("加一项");
  await app.type("新一项的名字", "EXTRA");
  await app.type("新一项的值", "synthetic-3");
  await app.press("存下");
  expect(sent(app).endsWith('"values":[{"name":"NOTES_KEY"},{"name":"EXTRA","value":"synthetic-3"}],"ask":"writes"}')).toBe(true);
  await app.press("NOTES_KEY，平时：存着");
  await app.press("清掉这个值");
  expect(sent(app).endsWith('"values":[],"ask":"writes"}')).toBe(true);
});

test("a sign-in opens the browser; the address can be pasted when it does not come back", async () => {
  const app = await page();
  await app.press("calendar");
  await app.press("登录");
  expect(app.openedUrls()).toEqual(["https://example.com/authorize?state=synthetic-2"]);
  await app.type("登录完的地址", "http://127.0.0.1:4319/signed-in?state=x");
  await app.press("接上");
  expect(app.texts()).toContain("这个地址不是这次登录的，再看一眼");
});

test("a server that registers no clients asks for one", async () => {
  const app = await page();
  await app.press("maps");
  await app.press("登录");
  await app.type("客户端 ID", "mine");
  await app.press("存下");
  expect(sent(app)).toContain('"client":{"id":"mine"}');
});

test("removing is held, and can be taken back", async () => {
  const app = await page("./Servers.app.tsx");
  await app.press("notes");
  await app.press("notes 移除");
  await app.press("撤回");
  await app.wait(6000);
  expect(sent(app)).toBe("sent: none");
  await app.press("notes 移除");
  await app.wait(5200);
  expect(sent(app)).toBe("sent: plugin_remove work notes");
});

test("what is pasted is read in the shapes there are, and else left alone", () => {
  expect(pasted('{"url":"https://example.com/mcp","headers":{"X-Key":"a"}}')).toEqual({ at: "https://example.com/mcp", values: [{ name: "X-Key", value: "a" }] });
  expect(pasted('{"tracker":{"url":"https://example.com/mcp"}}')).toEqual({ name: "tracker", at: "https://example.com/mcp", values: [] });
  expect(pasted(`{"command":"run","args":["it's"]}`)!.at).toBe(`run "it's"`);
  for (const t of ["npx -y a", "{", "{}", '{"a":1}']) expect(pasted(t)).toBeNull();
  expect(toolName("1 Géant Server!")).toBe("g-ant-server");
});

test("with no source, pa-home's own source of plugins is added when the owner says so", async () => {
  const app = await page();
  expect(app.texts()).toContain("还没有来源。来源是一个网址，那里的 index.json 列着有哪些插件；pa-home 自己的仓库里就有一个");
  expect(sent(app)).toBe("sent: none");
  await app.press("加上 pa-home 的插件中心");
  expect(sent(app)).toBe('sent: settings_update {"sources":["https://raw.githubusercontent.com/rien7/pa-home/main/plugins/index.json"]}');
});

test("a plugin's values are a table of everywhere and each project it hangs on; one is given or taken back on one project alone", async () => {
  const app = await page("./Values.app.tsx");
  expect(app.texts()).toContain("1 项单独的值不管用");
  await app.press("tracker");
  for (const t of ["平时", "「供应商年审」里", "不管用", "跟平时一样"]) expect(app.texts()).toContain(t);
  await app.press("X-Key，「供应商年审」里：不管用");
  expect(app.texts()).toContain("X-Key · 只在「供应商年审」里用");
  expect(app.texts()).toContain("上次用的时候：HTTP 403: this key is of another team");
  await app.type("X-Key", "synthetic");
  await app.press("存下");
  expect(sent(app)).toBe('sent: mount_values p-bids server work/tracker [{"name":"X-Key","value":"synthetic"}]');
  // Another value there keeps the one it has.
  await app.press("X-Team，「供应商年审」里：跟平时一样");
  await app.type("X-Team", "synthetic-2");
  await app.press("存下");
  expect(sent(app).endsWith('mount_values p-bids server work/tracker [{"name":"X-Key"},{"name":"X-Team","value":"synthetic-2"}]')).toBe(true);
  await app.press("X-Key，「供应商年审」里：不管用");
  await app.press("不单独给了，用平时的");
  expect(sent(app).endsWith("mount_values p-bids server work/tracker []")).toBe(true);
  // A new one for that project alone.
  await app.press("加一项");
  await app.type("新一项的名字", "X-Region");
  await app.type("新一项的值", "synthetic-3");
  await app.press("只在「供应商年审」里");
  await app.press("存下");
  expect(sent(app).endsWith('mount_values p-bids server work/tracker [{"name":"X-Key"},{"name":"X-Region","value":"synthetic-3"}]')).toBe(true);
});

test("an installed plugin's values are given on its page too, and a project's own of them there", async () => {
  const app = await page("./Values.app.tsx");
  await app.press("field-notes >> nth=1");
  await expect(app.press("加一项")).rejects.toThrow();
  await app.press("FIELD_KEY，「供应商年审」里：存着");
  await app.type("FIELD_KEY", "synthetic");
  await app.press("存下");
  expect(sent(app)).toBe('sent: mount_values p-bids package work/field-notes [{"name":"FIELD_KEY","value":"synthetic"}]');
});

test("a server moved elsewhere is told first that what it keeps does not go with it", async () => {
  const app = await page("./Values.app.tsx");
  await app.press("tracker");
  await app.press("改连接");
  // On the same site it is the same.
  await app.clear("命令或网址");
  await app.type("命令或网址", "https://mcp.example.com/tracker/v2");
  expect(app.texts()).not.toContain("换了地方，存着的值不会带过去");
  await app.clear("命令或网址");
  await app.type("命令或网址", "https://other.example.com/tracker");
  expect(app.texts()).toContain("换了地方，存着的值不会带过去");
  expect(app.texts()).toContain("平时的在下面重新填，空着的就去掉；「供应商年审」里单独给的要到时候重新填，填上之前那里用不了它；登录也要重新登");
  await app.type("X-Key 的新值", "synthetic");
  await app.press("存下");
  expect(sent(app)).toBe('sent: plugin_update work {"name":"tracker","at":"https://other.example.com/tracker","values":[{"name":"X-Key","value":"synthetic"}],"ask":"writes"}');
});
