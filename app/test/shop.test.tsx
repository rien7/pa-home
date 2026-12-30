import { expect, open, test } from "nsh/test";

import type { SourceView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import type { ExtensionHost } from "../data/extensions";
import { after, shopOf } from "../data/shop";

const AT = "https://example.com/pa-home/index.json";
const page = async (how = "") => {
  const app = await open("./Shop.app.tsx", { clock: {}, width: 1280, height: 3400, platform: "macos", storage: { how } });
  await app.waitFor("text:潮汐 0.4.0");
  return app;
};
type App = Awaited<ReturnType<typeof page>>;
const line = (app: App, what: string) => (app.texts().find((t) => t.startsWith(`${what}: `)) ?? "").slice(what.length + 2);

test("a version is after another by its numbers", () => {
  expect([["1.10.0", "1.9.9"], ["2", "1.9"], ["1.0.1", "1.0"]].map(([a, b]) => after(a!, b!))).toEqual([true, true, true]);
  expect([["1.0", "1.0.0"], ["1.0.0-beta", "1.0.0"], ["0.9", "1.0"]].map(([a, b]) => after(a!, b!))).toEqual([false, false, false]);
});

test("one goes in only after the page said where it comes from and what it may do", async () => {
  const app = await page();
  await app.press("装上 >> nth=1");
  for (const t of ["它会在这个应用里运行，应用能做的它都能：看所有 agent 的对话和记忆，替你回答和批准，在这台电脑上运行程序", AT, "https://example.com/pa-home/tides-0.4.0.nshpkg", "没有人核对过它是谁写的。只装你信得过的来源里的"]) expect(app.texts()).toContain(t);
  expect(line(app, "kept")).toBe("");
  await app.press("先不");
  expect(app.texts()).not.toContain("没有人核对过它是谁写的。只装你信得过的来源里的");
  await app.press("装上 >> nth=1");
  await app.press("装进应用");
  await app.wait(50);
  expect(JSON.parse(line(app, "kept"))).toEqual({ "com.rien7.pahome.field-notes": AT, "org.example.tides": AT });
  // Among those that are in, and no longer to be had.
  expect(app.texts().filter((t) => t === "潮汐 0.4.0").length).toBe(2);
  expect(app.texts().filter((t) => t === "装着").length).toBe(2);
});

test("a newer one is taken from where it came from; one for another API is not offered", async () => {
  const app = await page();
  expect(app.texts()).toContain("装不了：它是给 2.0 版的扩展接口做的，这里是 1.0 版");
  await app.press("更新到 1.1.0");
  await app.waitFor("text:野外笔记 1.1.0 >> nth=1");
  expect(app.texts()).not.toContain("更新到 1.1.0");
});

test("one goes out after a while, unless taken back", async () => {
  const app = await page();
  await app.press("卸载 >> nth=1");
  await app.wait(1000);
  await app.press("撤回");
  await app.wait(6000);
  expect(app.texts()).toContain("野外笔记 1.0.0");
  await app.press("卸载 >> nth=1");
  await app.wait(5500);
  expect(app.texts()).toContain("卸载了「野外笔记」");
  expect(app.texts()).not.toContain("野外笔记 1.0.0");
  expect(line(app, "kept")).toBe("{}");
});

test("why one did not go in is said where it was asked for", async () => {
  const why = async (how: string) => {
    const app = await page(how);
    await app.press("装上 >> nth=1");
    await app.press("装进应用");
    await app.wait(50);
    expect(line(app, "kept")).toBe("");
    return app;
  };
  expect((await why("older")).texts()).toContain("没装上：装过一样新或更新的，发布它的人要把 build 加大");
  expect((await why("unsigned")).texts()).toContain("没装上：它没用 pa-home 公开的钥匙签过，应用不收");
  expect((await why("damaged")).texts()).toContain("没装上：下载到的跟来源里写的对不上，可能传坏了或者被换过");
  const app = await why("fails");
  expect(app.texts()).toContain("没装上：它没启动起来");
  expect(app.texts()).toContain("no way");
});

test("sources are added and taken away, and what each has is read again", async () => {
  const app = await page();
  await app.type("来源的网址", "http://example.org/extensions");
  await app.press("加上");
  expect(app.texts()).toContain("要一个 https:// 开头的网址");
  await app.clear("来源的网址");
  await app.type("来源的网址", "https://example.net/index.json");
  await app.press("加上");
  await app.waitFor("text:那里没有 index.json，看看网址对不对");
  await app.press("去掉来源 >> nth=0");
  await app.wait(5500);
  expect(app.texts()).toContain("去掉了这个来源，从它装的扩展还在");
  expect(app.texts()).not.toContain("潮汐 0.4.0");
  expect(line(app, "sent").split(" | ").at(-1)).toBe('{"kind":"settings_update","settings":{"sources":["https://example.net/index.json"]}}');
});

test("an app built on pa-home with an id of its own sees what its sources have for it, and asks for its own build", async () => {
  const S = "https://example.com/a/index.json";
  const T = "https://example.com/b/index.json";
  const views: SourceView[] = [
    { source: S, offers: [
      { id: "org.example.tides", name: "潮汐", version: "1.0.0", url: "https://example.com/a/home.nshpkg" },
      { id: "org.example.tides", name: "潮汐", version: "1.0.0", host: "org.example.center", url: "https://example.com/a/center.nshpkg" },
      { id: "org.example.stars", name: "星图", version: "1.0.0", host: "com.rien7.pahome", url: "https://example.com/a/stars.nshpkg" },
    ] },
    { source: T, offers: [{ id: "org.example.moon", name: "月亮", version: "1.0.0", url: "https://example.com/b/moon.nshpkg" }] },
  ];
  const asked: unknown[][] = [];
  const desk = { extensions: async () => views, extension: async (...a: unknown[]) => (asked.push(a), new ArrayBuffer(8)) } as unknown as Desk;
  const extended = { went: () => {} } as unknown as ExtensionHost;
  const engine = { list: () => [], install: async () => ({ id: "org.example.tides", ok: true }), uninstall: async () => {} };
  const storage = { getItem: async () => null, setItem: async () => {} } as never;

  const center = shopOf(desk, extended, engine, { storage, self: "org.example.center" });
  await center.look();
  expect(center.sources()!.map((v) => [v.offers.map((o) => o.url), v.elsewhere ?? 0])).toEqual([
    [["https://example.com/a/center.nshpkg"], 2],
    [[], 1],
  ]);
  await center.put(S, "org.example.tides");
  expect(asked.at(-1)).toEqual([S, "org.example.tides", "org.example.center"]);

  // pa-home's own asks as before, so a daemon from before hosts still gives it.
  const home = shopOf(desk, extended, engine, { storage, self: "com.rien7.pahome" });
  await home.look();
  expect(home.sources()![0]!.offers.map((o) => o.id)).toEqual(["org.example.tides", "org.example.stars"]);
  await home.put(S, "org.example.tides");
  expect(asked.at(-1)).toEqual([S, "org.example.tides", undefined]);
});

test("a source whose extensions are all for another app says so", async () => {
  const app = await open("./Shop.app.tsx", { clock: {}, width: 1280, height: 3400, platform: "macos", storage: { how: "elsewhere" } });
  await app.waitFor("text:这里的 3 个扩展都是给别的 app 的");
  expect(app.texts()).not.toContain("潮汐 0.4.0");
});
