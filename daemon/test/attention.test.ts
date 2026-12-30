import { afterEach, expect, test } from "bun:test";
import { createInbox, createMemoryStore, type InboxItem, type ViewEntry } from "@rien7/agent/inbox";
import type { Answer } from "@rien7/agent/judge";
import { p, scriptedJudge } from "@rien7/agent/judge/testing";
import { memoryKv, type PluginContext } from "@rien7/agent/kit";
import type { ScreenItem } from "@rien7/agent/run";
import { type AttentionDid, type AttentionOptions, type AttentionSetup, createAttention, SELF_PER_DAY } from "../src/attention.ts";
import type { GroupInfo } from "../src/channels.ts";
import { memberOf } from "../src/plugin-code.ts";
import { allDown, up } from "./up.ts";

afterEach(allDown);

const GROUP = "group:telegram:-100";
const OTHER = "group:telegram:-200";
const CONTACT = "dm:telegram:9";
const choice = (value: string): Answer => ({ kind: "choice", value, probability: 0.9, confidence: null, distribution: [] });
const item = (stream: string, unread: number, waitingUnread = 0) => ({ stream, unread, waitingUnread }) as InboxItem;
const by = (id: string, kind = "person", text = "") => ({ author: { id, kind }, kind: "message", text, seq: 1, at: "2026-12-30T00:00:00Z" }) as unknown as ViewEntry;
const signal = new AbortController().signal;

async function made(more: Partial<AttentionOptions> = {}) {
  const inbox = createInbox({ store: createMemoryStore() });
  await inbox.saveStream({ id: "chat", kind: "chat", members: [{ id: "owner", kind: "person" }, { id: "work", kind: "agent" }], bindings: [] });
  const groups: GroupInfo[] = [
    { stream: GROUP, bridge: "telegram", chat: "-100", name: "家里", mode: "self", people: [] },
    { stream: OTHER, bridge: "telegram", chat: "-200", mode: "called", people: [] },
  ];
  const selves: [AttentionSetup, AttentionDid][] = [];
  let quiet: number | undefined;
  const a = createAttention({
    name: "Work",
    owner: { id: "owner", name: () => "Ann" },
    agent: "work",
    inbox,
    kv: memoryKv(),
    chat: "chat",
    judge: () => null,
    quietUntil: () => quiet,
    groups: () => groups,
    contactOf: (s) => (s === CONTACT ? "二姨" : null),
    contacts: () => ["二姨"],
    kinds: () => [{ plugin: "mail", events: ["mail", "bill"] }],
    onChange: () => {},
    onSelf: (was, did) => selves.push([was, did]),
    log: () => {},
    ...more,
  });
  const parts = await a.plugin.setup({} as PluginContext);
  await parts.start?.();
  return { a, parts, inbox, selves, quietFor: (ms: number | undefined) => (quiet = ms) };
}

test("without a judge, a group it reads along in wakes it when someone else wrote, as before; a contact's conversation is not screened", async () => {
  const { a, parts } = await made();
  await a.set({ sources: [{ kind: "group", stream: GROUP }, { kind: "contact", contact: "二姨" }] });
  expect([item(GROUP, 2), item(GROUP, 2, 1), item(GROUP, 0), item(OTHER, 2), item("chat", 1), item(CONTACT, 1, 1)].map((i) => parts.classify?.(i))).toEqual(["screen", undefined, undefined, undefined, undefined, undefined]);
  const verdicts = await parts.screen?.(
    [
      { item: item(GROUP, 2), entries: [by("owner"), by("二姨")] },
      { item: item(GROUP, 2), entries: [by("owner"), by("work", "agent"), by("app", "system")] },
    ],
    signal,
  );
  expect(verdicts).toEqual(["wake", "skip"]);
});

test("what is on the list is put to the judge: below the level it is let pass; above, it wakes, and says why; in quiet hours what is not for now waits", async () => {
  let answer: Record<string, Answer> = { wake: p(0.7), focus: choice("x"), urgency: choice("today") };
  const judge = scriptedJudge(() => answer);
  const { a, parts, quietFor } = await made({ judge: () => ({ judge, id: "1" }) });
  await a.set({ concerns: [{ label: "家里的事", about: "聚会、老人" }], sources: [{ kind: "group", stream: GROUP }] });
  const concern = (await a.view("work")).concerns[0]!;
  answer = { wake: p(0.7), focus: choice(concern.id), urgency: choice("today") };
  const group: ScreenItem = { item: item(GROUP, 1), entries: [by("二姨", "person", "周日聚餐")] };
  // Not on the list: as before.
  const other: ScreenItem = { item: item("group:telegram:-300", 1), entries: [by("x")] };
  expect(await parts.screen?.([group, other], signal)).toEqual([{ wake: true, why: "it is about 家里的事, which you pay attention to; it is for today" }, "skip"]);
  const asked = judge.calls[0]!;
  expect(asked.instructions).toContain("家里的事: 聚会、老人");
  expect(asked.questions.map((q) => q.name)).toEqual(["wake", "focus", "urgency"]);
  expect(asked.evidence).toMatchObject({ from: "the group 「家里」 on telegram, which it reads along in", entries: [{ text: "周日聚餐", author: "二姨" }] });

  await a.set({ level: "quiet" });
  expect(await parts.screen?.([group], signal)).toEqual(["skip"]);
  await a.set({ level: "eager" });
  quietFor(Date.now() + 3_600_000);
  const [later] = (await parts.screen?.([group], signal)) ?? [];
  expect((later as { laterMs: number }).laterMs).toBeGreaterThan(3_500_000);
  answer = { ...answer, urgency: choice("now") };
  expect(await parts.screen?.([group], signal)).toEqual([{ wake: true, why: "it is about 家里的事, which you pay attention to; it wants you now" }]);

  // Off: as if there were no judge.
  await a.set({ on: false });
  expect(await parts.screen?.([group], signal)).toEqual(["wake"]);
  expect(judge.calls.length).toBe(4);
  expect((await a.view("work")).recent.map((r) => [r.outcome, r.concern === concern.id, r.urgency])).toEqual([
    ["woke", true, "now"],
    ["later", true, "today"],
    ["skipped", true, "today"],
    ["woke", true, "today"],
  ]);
});

test("a contact on the list is screened; what a plugin on it tells of is written into the chat, to be judged", async () => {
  const judge = scriptedJudge(() => ({ wake: p(0.2), urgency: choice("later") }));
  const { a, parts, inbox } = await made({ judge: () => ({ judge, id: "1" }) });
  await a.heard("mail", { kind: "mail", key: "m1", text: "账单到了" });
  expect((await inbox.read("work", "chat")).entries).toEqual([]);
  expect(parts.classify?.(item(CONTACT, 1, 1))).toBeUndefined();

  await a.set({ sources: [{ kind: "contact", contact: "二姨" }, { kind: "plugin", plugin: "mail" }] });
  expect(parts.classify?.(item(CONTACT, 1, 1))).toBe("screen");
  await a.heard("mail", { kind: "mail", key: "m1", text: "账单到了", at: Date.parse("2026-12-31T00:00:00Z") });
  // Told again as it was: once.
  await a.heard("mail", { kind: "mail", key: "m1", text: "账单到了", at: Date.parse("2026-12-31T00:00:00Z") });
  const told = (await inbox.read("work", "chat")).entries;
  expect(told.map((e) => [e.kind, e.author.id, e.wake, e.text])).toEqual([["event", memberOf("mail").id, "screen", "mail 说（mail，2026-12-31T00:00:00.000Z 开始）：账单到了"]]);
  expect(await parts.screen?.([{ item: item("chat", 1, 1), entries: told }, { item: item(CONTACT, 1, 1), entries: [by("二姨")] }], signal)).toEqual(["skip", "skip"]);
  expect(judge.calls.map((c) => (c.evidence as { from: string }).from)).toEqual(["the plugin mail, of what it tells of as mail", "二姨, a contact, in their own conversation with it"]);
  expect((await a.view("work")).recent.map((r) => [r.source, r.outcome])).toEqual([
    [{ kind: "contact", contact: "二姨" }, "skipped"],
    [{ kind: "plugin", plugin: "mail", event: "mail" }, "skipped"],
  ]);
});

test("the owner's change is checked", async () => {
  const { a } = await made();
  await expect(a.set({ concerns: [{ label: " " }] })).rejects.toThrow("label");
  await expect(a.set({ concerns: [{ id: "nope", label: "x" }] })).rejects.toThrow("no concern nope");
  await expect(a.set({ sources: [{ kind: "plugin", plugin: "mail" }, { kind: "plugin", plugin: "mail" }] })).rejects.toThrow("twice");
  expect(await a.set({ on: true })).toBeNull();
  const changed = await a.set({ concerns: [{ label: "钱" }], level: "eager" });
  expect(changed?.did).toEqual({ level: "eager", added: [{ kind: "concern", label: "钱" }] });
  const id = (await a.view("work")).concerns[0]!.id;
  expect((await a.set({ concerns: [{ id, label: "账单" }] }))?.did).toEqual({ added: [{ kind: "concern", label: "账单" }], removed: [{ kind: "concern", label: "钱" }] });
  await a.putBack(changed!.was);
  expect(await a.view("work")).toMatchObject({ level: "normal", concerns: [] });
});

test("the agent may add, take off what it added, put sources on and off, and lower the level; the owner sees each, and the rest is theirs", async () => {
  const u = await up();
  const h = u.host.agents().find((x) => x.row.id === "work")!.hosted!;
  expect((await u.send({ kind: "attention_set", agent: "work", concerns: [{ label: "钱" }] })).ok).toBe(true);
  const { did } = await u.turn(async (call) => [
    await call("attention_update", { add_concerns: [{ label: "快递", about: "到了、取件码" }], level: "quiet" }),
    await call("attention_update", { level: "normal" }),
    await call("attention_update", { remove_concerns: [(await h.attention.view("work")).concerns[0]!.id] }),
    await call("attention_update", { add_sources: [{ kind: "group", name: GROUP }] }),
    await call("attention_update", { add_sources: [{ kind: "contact", name: "nobody" }] }),
    await call("attention_get"),
  ]);
  expect(did.map((r) => r.ok)).toEqual([true, false, false, false, false, true]);
  expect(did[1]!.text).toContain("raising it is the owner's");
  expect(did[2]!.text).toContain("is the owner's; ask them");
  expect(did[3]!.text).toContain("no group you read along in");
  expect(did[5]!.text).toContain("no judge is set");
  expect(did[5]!.text).toContain("(yours): 快递: 到了、取件码");
  const s = await u.shows((x) => x.attention.find((v) => v.agent === "work" && v.level === "quiet"), "it is quieter");
  expect(s.concerns.map((c) => [c.label, c.by])).toEqual([
    ["钱", "owner"],
    ["快递", "agent"],
  ]);
  const log = await u.desk.actions();
  const mine = log.find((x) => x.did.kind === "attention_set" && x.did.self);
  expect(mine).toMatchObject({ agent: { id: "work" }, did: { kind: "attention_set", self: true, level: "quiet", added: [{ kind: "concern", label: "快递" }] }, undo: true });
  expect((await u.send({ kind: "action_undo", id: mine!.id })).ok).toBe(true);
  await u.shows((x) => x.attention.find((v) => v.agent === "work" && v.level === "normal" && v.concerns.length === 1), "taken back");
}, 30_000);

test(`the agent changes it ${SELF_PER_DAY} times a day at most`, async () => {
  const { parts } = await made();
  const tool = parts.run?.({ id: null } as never);
  const update = (tool as unknown as { tools: { tools: { name: string; run: (i: unknown, c: unknown) => Promise<{ ok: boolean }> }[] }[] }).tools[0]!.tools.find((t) => t.name === "attention_update")!;
  const outcomes = [];
  for (let i = 0; i <= SELF_PER_DAY; i++) outcomes.push((await update.run({ add_concerns: [{ label: `c${i}` }] }, {})).ok);
  expect(outcomes.filter(Boolean).length).toBe(SELF_PER_DAY);
  expect(outcomes.at(-1)).toBe(false);
});

test("the owner sets the judge; its key is kept, and never shown", async () => {
  const u = await up();
  expect(await u.send({ kind: "judge_set", judge: { provider: "openrouter", model: "jev-latest" } })).toMatchObject({ ok: false, code: "invalid" });
  expect(await u.send({ kind: "judge_set", judge: { provider: "openai", url: "http://x" } })).toMatchObject({ ok: false, code: "invalid" });
  expect((await u.send({ kind: "judge_set", judge: { provider: "openrouter", model: "jev-latest", key: "sk-synthetic" } })).ok).toBe(true);
  const s = await u.shows((x) => x.judge, "a judge");
  expect(s).toEqual({ provider: "openrouter", model: "jev-latest" });
  // The kept key goes on with another model of its provider's.
  expect((await u.send({ kind: "judge_set", judge: { provider: "openrouter" } })).ok).toBe(true);
  expect(u.host.judges.current()?.judge.model).toBe("jev-latest");
  expect(JSON.stringify(await u.see())).not.toContain("sk-synthetic");
  expect(u.place.store.get("judge")).not.toContain("sk-synthetic");
  expect((await u.send({ kind: "judge_set", judge: null })).ok).toBe(true);
  await u.shows((x) => !x.judge, "none");
  expect(u.host.judges.current()).toBeNull();
}, 30_000);

test("a plugin may be on the list for one kind of what it tells of; on it for all of it, every kind is", async () => {
  const judge = scriptedJudge(() => ({ wake: p(0.9), urgency: choice("now") }));
  const { a, parts, inbox } = await made({ judge: () => ({ judge, id: "1" }) });
  await a.set({ sources: [{ kind: "plugin", plugin: "mail", event: "bill" }] });
  await a.heard("mail", { kind: "mail", key: "m1", text: "周末聚餐？" });
  await a.heard("mail", { kind: "bill", key: "b1", text: "电费 120 元" });
  const told = (await inbox.read("work", "chat")).entries;
  expect(told.map((e) => e.text)).toEqual(["mail 说（bill）：电费 120 元"]);
  expect(await parts.screen?.([{ item: item("chat", 1, 1), entries: told }], signal)).toEqual([{ wake: true, why: "it wants you now" }]);
  expect((judge.calls[0]!.evidence as { from: string }).from).toBe("the plugin mail, of what it tells of as bill");
  expect((await a.view("work")).recent[0]!.source).toEqual({ kind: "plugin", plugin: "mail", event: "bill" });

  // The agent's own: a kind it does not tell of is refused; with the whole plugin on the list, one of its kinds is there already.
  const run = parts.run?.({ id: null } as never) as unknown as { tools: { tools: { name: string; run: (i: unknown, c: unknown) => Promise<{ ok: boolean; error?: { message: string }; text?: string }> }[] }[] };
  const tool = (name: string) => run.tools[0]!.tools.find((t) => t.name === name)!;
  const refused = await tool("attention_update").run({ add_sources: [{ kind: "plugin", name: "mail", event: "parcel" }] }, {});
  expect(refused.ok).toBe(false);
  expect(refused.error?.message).toContain("mail tells of mail, bill, not parcel");
  expect((await tool("attention_update").run({ add_sources: [{ kind: "plugin", name: "mail" }] }, {})).ok).toBe(true);
  expect((await tool("attention_update").run({ add_sources: [{ kind: "plugin", name: "mail", event: "mail" }] }, {})).text).toContain("Nothing changed");
  await a.heard("mail", { kind: "mail", key: "m2", text: "周末聚餐，定了" });
  expect((await inbox.read("work", "chat")).entries.map((e) => e.text)).toEqual(["mail 说（mail）：周末聚餐，定了"]);
  expect((await tool("attention_get").run({}, {})).text).toContain("- plugin mail (event bill) (the owner's): the plugin mail, of what it tells of as bill");
});
