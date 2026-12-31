import { expect, open, test } from "nsh/test";

import type { PaHome } from "../../protocol/src/extension.ts";
import type { FetchAsk } from "../../protocol/src/index.ts";
import { type Desk, fixedDesk } from "../data/desk";
import { API, extensionHost } from "../data/extensions";
import { mini, usual } from "../data/fixture";
import { mergedDesk } from "../data/hosts";
import manifest from "../nsh.json";
import { ui } from "../screens/Extensions";

const desktop = { clock: {}, width: 1280, height: 2600, platform: "macos" as const };
const sent = (app: { texts(): string[] }) => app.texts().find((t) => t.startsWith("sent:")) ?? "";
const section = (id: string, label = id) => ({ id, label, view: () => null });

test("the API is the one nsh.json declares", () => {
  expect(manifest.extensions.api).toBe(API);
});

test("an extension's page signs in, reads, writes and takes away through the daemon, and writes to the agent", async () => {
  const app = await open("./Extended.app.tsx", desktop);
  await app.press("工作 PA");
  await app.press("野外笔记");
  expect(app.texts()).toContain("要先登录，才看得到笔记");
  await app.press("登录");
  expect(app.openedUrls()).toEqual(["https://example.com/authorize?state=synthetic-9"]);
  expect(app.texts()).toContain("在浏览器里登录，完了会自己接上");
  expect(sent(app)).toBe("sent: plugin_login work web field-notes");
  await app.press("测试：登录好了");
  expect(app.texts()).toContain("山脊上的杜鹃开了第一批");
  await app.type("记一条", "石头上有新的青苔");
  await app.press("记下");
  expect(app.texts()).toContain("石头上有新的青苔");
  await app.press("让它整理");
  // Held like pa-home's own changes: taken back, then let go.
  await app.press("删掉 >> nth=0");
  await app.wait(1000);
  await app.press("撤回");
  expect(app.texts()).toContain("撤回了「删掉「石头上有新的青苔」」，还没改");
  await app.press("删掉 >> nth=0");
  await app.wait(5200);
  expect(app.texts()).toContain("删掉了「石头上有新的青苔」");
  expect(app.texts()).not.toContain("石头上有新的青苔");
  const at = "work/field-notes/server:web /field-notes/notes";
  expect(sent(app)).toBe(`sent: plugin_login work web field-notes | GET ${at} | POST ${at} {"text":"石头上有新的青苔"} | GET ${at} | text work 把还没写地方的野外笔记整理一下 | DELETE ${at}/n4 | GET ${at}`);
});

test("its card is on 现在 while it has something to say, and leads to its page", async () => {
  const app = await open("./Extended.app.tsx", desktop);
  expect(app.texts()).not.toContain("山脊上的杜鹃开了第一批");
  await app.press("测试：登录好了");
  expect(app.texts()).toContain("山脊上的杜鹃开了第一批");
  await app.press("生活 PA");
  expect(app.texts()).not.toContain("山脊上的杜鹃开了第一批");
  await app.press("现在");
  await app.press("野外笔记：全部");
  expect(app.texts()).toContain("路上记下的，按地方放");
});

test("the cards of 现在 lead to where all of it is", async () => {
  const app = await open("./Extended.app.tsx", desktop);
  await app.press("刚才：日志");
  expect(app.texts()).not.toContain("接下来");
  await app.press("现在");
  await app.press("进行中：任务");
  expect(app.texts()).toContain("整理三家供应商的报价对比");
  expect(app.texts()).not.toContain("接下来");
});

test("what breaks in an extension stays in its place, and the plugins page says which did not start", async () => {
  const app = await open("./Extended.app.tsx", desktop);
  expect(app.texts()).toContain("「坏掉的一块」出错了，这里先空着");
  expect(app.texts()).toContain("刚才");
  await app.press("坏掉的一页");
  expect(app.texts()).toContain("「坏掉的一页」出错了，这里先空着");
  expect(app.texts()).toContain("tides is not defined");
  await app.press("再试一次");
  expect(app.texts()).toContain("「坏掉的一页」出错了，这里先空着");
  await app.press("插件");
  for (const t of ["com.rien7.pahome.field-notes 1.0.0", "没能启动，它的页面不在", "no server to talk to", "没有用它：它是给 2.0 版的扩展接口做的，这里是 1.0 版"]) expect(app.texts()).toContain(t);
});

test("pages of extensions change places, are opened by them, and leave 现在 when they are taken away", async () => {
  const app = await open("./Extended.app.tsx", desktop);
  await app.press("会走的一页");
  expect(app.texts()).toContain("还在");
  await app.press("别的一页");
  expect(app.texts()).toContain("这里是 all");
  expect(app.texts()).not.toContain("还在");
  await app.press("会走的一页");
  await app.press("测试：拿走一页");
  expect(app.texts()).not.toContain("会走的一页");
  expect(app.texts()).toContain("接下来");
  await app.press("测试：扩展打开一页");
  expect(app.texts()).toContain("这里是 life");
});

test("an id is taken once; giving it back makes room", () => {
  const { home, sections } = extensionHost(fixedDesk(usual), ui);
  const off = home.addSection(section("a"));
  expect(() => home.addSection(section("a"))).toThrow("section a is there already");
  home.addOverview({ id: "a", title: "a", view: () => null });
  off();
  home.addSection(section("a", "again"));
  // A second call of the first one's does not take the second away.
  off();
  expect(sections().map((s) => s.label)).toEqual(["again"]);
});

test("servers are told by their plugin's name on every computer, and asked where they are", async () => {
  const asked: string[] = [];
  const at = (host: string, d: Desk): Desk => ({
    ...d,
    fetch: async (to, ask: FetchAsk) => {
      asked.push(`${host}: ${to.agent}/${to.plugin}/${to.part} ${ask.url}`);
      return ask.url === "/gone" ? { error: "sign in", reason: "needs_login" as const } : { status: ask.url === "/none" ? 204 : 404, headers: { "x-kept": "1" }, body: new ArrayBuffer(0) };
    },
  });
  const there = { ...mini, agents: mini.agents.map((a) => ({ ...a, up: true })), parts: usual.parts.filter((p) => p.id === "server:web").map((p) => ({ ...p, agent: mini.agents[0]!.id })) };
  const desk = mergedDesk({ all: () => [{ key: "", name: "这台电脑", desk: at("here", fixedDesk(usual)) }, { key: "h1", name: "Mac mini", desk: at("h1", fixedDesk(there)) }] });
  const { home }: { home: PaHome } = extensionHost(desk, ui);
  const mine = home.servers().filter((s) => s.plugin === "field-notes" && s.name === "web");
  expect(mine.map((s) => [s.agent, s.state, s.login, s.fetchable])).toEqual([["work", "ready", "done", true], [`h1~${mini.agents[0]!.id}`, "ready", "done", true]]);
  const res = await home.fetch(mine[1]!, "/notes");
  expect([res.status, res.headers.get("x-kept")]).toEqual([404, "1"]);
  expect((await home.fetch(mine[0]!, "/none")).status).toBe(204);
  let reason = "";
  await home.fetch(mine[0]!, "/gone").catch((e) => (reason = e.reason));
  expect(reason).toBe("needs_login");
  expect(asked).toEqual([`h1: ${mini.agents[0]!.id}/field-notes/server:web /notes`, "here: work/field-notes/server:web /none", "here: work/field-notes/server:web /gone"]);
});

test("what is held on an extension's page goes to the agent it was asked of, when the page is left or another agent picked", async () => {
  for (const to of ["现在", "生活 PA"]) {
    const app = await open("./Extended.app.tsx", desktop);
    await app.press("工作 PA");
    await app.press("野外笔记");
    await app.press("登录");
    await app.press("测试：登录好了");
    await app.press("删掉 >> nth=0");
    await app.press(`${to} >> nth=0`);
    await app.wait(5200);
    // An extension only says how it went: it is said where the owner is now, which is no longer its page.
    expect([app.texts().includes("「删掉「山脊上的杜鹃开了第一批」」"), app.texts().includes("删掉了「山脊上的杜鹃开了第一批」")]).toEqual([true, true]);
    expect([to, sent(app).match(/DELETE \S+/g)]).toEqual([to, ["DELETE work/field-notes/server:web"]]);
  }
});
