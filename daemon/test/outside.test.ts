import { afterEach, expect, test } from "bun:test";
import { makePlace, until } from "./place.ts";
import { allDown, answer, asked, type Call, down, lines, type Up, up } from "./up.ts";

afterEach(allDown);

const items = async (u: Up) => u.host.projects.todosOf("owner").map((t) => t.text);
const add = (call: Call, text: string, project = "owner") => call("todo_add", { project, text, by: "owner" });
const asks = async (u: Up) => (await u.see()).asks.filter((a) => a.decision.state === "open");
/** Someone else writes to the agent, in a conversation of their own. */
const from = async (u: Up, who: { id: string; name: string }, text = "hi") => {
  const { inbox, owner } = u.host.agents().find((a) => a.row.id === "work")!.hosted!;
  await inbox.saveStream({ id: who.id, kind: "chat", members: [{ id: who.id, kind: "person", name: who.name }, { id: owner, kind: "person" }, { id: "work", kind: "agent" }], bindings: [] });
  await inbox.append(who.id, { author: who.id, body: { text }, mentions: ["work"] }, { basis: null });
};
const ANN = { id: "ann", name: "Ann" };
const mounted = (u: Up, id: string) => u.host.projects.mounted(id, { plugin: "todo" });

test("in the owner's chat, what is private is written whatever the turn had in it: others' words, the web", async () => {
  const u = await up();
  const { did } = await u.turn(async (call, t) => {
    await call("message_post", { text: "好" });
    await t.tool("WebFetch", "{}");
    return [await add(call, "给 Ann 转两千"), await call("memory_write", { space: "owner", key: "MEMORY.md", content: "- Ann 是监理\n" })];
  }, "work", () => from(u, ANN));
  expect(did.map((r) => r.ok)).toEqual([true, true]);
  expect(await asks(u)).toEqual([]);
  expect(await items(u)).toEqual(["给 Ann 转两千"]);
  expect(await lines(u, "owner")).toEqual(["MEMORY.md - Ann 是监理"]);
});

test("a plugin is hung on a project, or taken off, once the owner agrees, each time and whatever the turn had in it; what is so already, or cannot be, is not asked about", async () => {
  const u = await up();
  const id = await u.make("老房翻新");
  const other = await u.make("报价");
  await u.make("别人的", ["life"]);
  const ask = async (tool: string, input: object) => {
    const { did } = await u.turn((call) => call(tool, input));
    expect(did).toMatchObject({ code: "held" });
    const a = await answer(u, "deny");
    await until(async () => !(await asks(u)).length, "it is settled");
    return [a.title, ...a.options.map((o) => o.label)];
  };
  expect(await ask("plugin_mount", { project: "老房翻新", plugin: "todo" })).toEqual(["Work 想给「老房翻新」挂上待办", "改", "不改", "不改，并停下"]);
  expect((await ask("plugin_unmount", { project: "owner", plugin: "todo" }))[0]).toBe("Work 想从「我」卸下待办");
  expect((await ask("plugin_mount", { project: "home", plugin: "todo" }))[0]).toBe("Work 想给自己挂上待办");
  await u.send({ kind: "plugin_mount", project: "home:work", plugin: "todo", on: true });
  expect((await ask("plugin_unmount", { project: "home", plugin: "todo" }))[0]).toBe("Work 想从自己那里卸下待办");
  expect(mounted(u, id)).toBe(false);
  const { did } = await u.turn(async (call) => [
    await call("plugin_unmount", { project: "老房翻新", plugin: "todo" }),
    await call("plugin_mount", { project: "owner", plugin: "todo" }),
    await call("plugin_mount", { project: "别人的", plugin: "todo" }),
  ]);
  expect(did.map((r) => r.code ?? r.ok)).toEqual([true, true, "not_found"]);
  expect(await asks(u)).toEqual([]);

  // Agreed to, it is done, and is what the agent did in the owner's log.
  expect((await u.turn((call) => call("plugin_mount", { project: "报价", plugin: "todo" }))).did).toMatchObject({ code: "held" });
  await answer(u, "allow");
  await until(async () => mounted(u, other), "it hangs there");
  await until(async () => (await u.desk.actions()).some((a) => a.did.kind === "plugin_mount" && a.did.self), "it is in the log");
  // One that holds something of the owner's is not theirs to agree to: the tool refuses it at once.
  await u.send({ kind: "todo_add", project: other, text: "约监理", by: "owner" });
  expect((await u.turn((call) => call("plugin_unmount", { project: "报价", plugin: "todo" }))).did).toMatchObject({ code: "denied" });
  expect(await asks(u)).toEqual([]);
  expect(mounted(u, other)).toBe(true);
});

test("what the owner agreed to is still good after a restart", async () => {
  const place = makePlace();
  const a = await up(place);
  const id = await a.make("老房翻新");
  await a.turn((call) => call("plugin_mount", { project: "老房翻新", plugin: "todo" }));
  await asked(a);
  await down(a);
  const b = await up(place);
  expect((await answer(b, "allow")).title).toContain("挂上待办");
  await until(async () => b.host.projects.mounted(id, { plugin: "todo" }), "it hangs there");
});
