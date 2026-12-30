import { afterEach, expect, test } from "bun:test";
import type { InboxItem, ViewEntry } from "@rien7/agent/inbox";
import type { PluginContext } from "@rien7/agent/kit";
import type { GroupInfo } from "../src/channels.ts";
import { groupsPlugin } from "../src/groups-plugin.ts";
import { allDown, up } from "./up.ts";

afterEach(allDown);

const GROUP = "group:telegram:-100";
const hosted = (u: Awaited<ReturnType<typeof up>>) => u.host.agents().find((a) => a.row.id === "work")!.hosted!;

test("the owner's conversation has the groups it reads, and says how it is with each; one that decides itself is told so there", async () => {
  const u = await up();
  const { inbox, owner } = hosted(u);
  await u.send({ kind: "contact_save", agent: "work", contact: { name: "二姨", description: "", kind: "person", identities: [{ bridge: "telegram", id: "telegram:9" }] } });
  await inbox.saveStream({ id: GROUP, kind: "chat", title: "家里", members: [{ id: "work", kind: "agent" }, { id: owner, kind: "person" }, { id: "二姨", kind: "person", name: "二姨" }], bindings: [{ bridge: "telegram", chat: "-100" }] });
  await inbox.append(GROUP, { author: owner, body: { text: "大家好" } }, { basis: null });
  await u.shows((s) => s.groups.length === 1, "a group");
  const { system, did } = await u.turn(async (call) => [await call("group_mode", { group: GROUP, mode: "self" }), await call("group_mode", { group: "group:telegram:-1", mode: "self" })]);
  expect(system).toContain(`\`${GROUP}\`: 「家里」 on telegram; answers when a contact calls it; there: 二姨`);
  expect(did.map((r) => r.ok)).toEqual([true, false]);
  await u.shows((s) => s.groups[0]?.mode === "self", "it decides itself");
  expect((await u.see()).groups[0]).toMatchObject({ stream: GROUP, name: "家里", mode: "self", people: ["二姨"] });
  // There, it is told it may speak unasked.
  const there = await u.turn(undefined, "work", () => inbox.append(GROUP, { author: "二姨", body: { text: "@work 周日聚餐" }, mentions: ["work"] }, { basis: null }), `g:${GROUP}`);
  expect(there.system).toContain("Say something when it helps them, asked or not");
  expect(there.system).toContain("a group: 家里");
}, 30_000);

test("in a group that decides itself, what is said there is put to it, unless it is only the owner's and its own", async () => {
  const groups: GroupInfo[] = [{ stream: GROUP, bridge: "telegram", chat: "-100", mode: "self", people: [] }, { stream: "group:telegram:-200", bridge: "telegram", chat: "-200", mode: "called", people: [] }];
  const parts = await groupsPlugin({ channels: { groups: () => groups, setGroup: async () => {}, bot: () => null }, owner: "owner", agent: "work" }).setup({} as PluginContext);
  const item = (stream: string, unread: number, waitingUnread = 0) => ({ stream, unread, waitingUnread }) as InboxItem;
  expect([item(GROUP, 2), item(GROUP, 2, 1), item(GROUP, 0), item("group:telegram:-200", 2), item("chat", 1)].map((i) => parts.classify?.(i))).toEqual(["screen", undefined, undefined, undefined, undefined]);
  const by = (id: string, kind = "person") => ({ author: { id, kind } }) as ViewEntry;
  const verdicts = await parts.screen?.(
    [
      { item: item(GROUP, 2), entries: [by("owner"), by("二姨")] },
      { item: item(GROUP, 2), entries: [by("owner"), by("work", "agent"), by("app", "system")] },
    ],
    new AbortController().signal,
  );
  expect(verdicts).toEqual(["wake", "skip"]);
});

test("reading no group yet, the owner's conversation is told what would make one read, once it has a messenger with groups", async () => {
  const blocks = async (bot: string | null) => {
    const parts = await groupsPlugin({ channels: { groups: () => [], setGroup: async () => {}, bot: () => bot }, owner: "owner", agent: "work" }).setup({} as PluginContext);
    const run = await parts.run?.({ id: null } as never);
    return (await run!.sources![0]!.blocks({} as never)).map((b) => b.text);
  };
  expect(await blocks(null)).toEqual([]);
  const [text] = await blocks("cli_x");
  expect(text).toContain("You read no group yet");
  expect(text).toContain("once you are called there");
});
