import { afterEach, expect, test } from "bun:test";
import { createInbox, createMemoryStore, type InboxItem, type ViewEntry } from "@rien7/agent/inbox";
import type { Answer } from "@rien7/agent/judge";
import { p, scriptedJudge } from "@rien7/agent/judge/testing";
import { memoryKv, type PluginContext } from "@rien7/agent/kit";
import type { ScreenItem } from "@rien7/agent/run";
import { AFTER_DUE, type AttentionDid, type AttentionOptions, type AttentionSetup, createAttention, ROUND_ID, ROUND_MS, ROUND_QUIET, SELF_PER_DAY, WATCH_CLOCK } from "../src/attention.ts";
import type { GroupInfo } from "../src/channels.ts";
import { memberOf } from "../src/plugin-code.ts";
import type { Happened } from "../src/rules.ts";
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

// ——— its own looks ———

const until = async <T>(f: () => Promise<T | undefined | false> | T | undefined | false, what: string, ms = 3_000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
};
const MIN = 60_000;
const happened = (key: string, at: number, text: string, kind = "bill"): Happened => ({ plugin: "mail", kind, key, text, at, told: Date.now() });

async function looking(more: Partial<AttentionOptions> = {}) {
  const kept = new Map<string, Happened>();
  let said: string | null = null;
  const judge = scriptedJudge(() => ({ wake: p(0.9), urgency: choice("now") }));
  const m = await made({
    judge: () => ({ judge, id: "1" }),
    told: { happened: async (_p, key) => kept.get(key), kept: async () => [...kept.values()] },
    timing: (plugin, kind) => (plugin !== "mail" ? undefined : kind === "bill" ? "due" : kind === "meeting" ? "starts" : undefined),
    situation: async (which) => (said !== null && which("mail") ? [{ plugin: "mail", text: said }] : []),
    kinds: () => [{ plugin: "mail", events: ["mail", "bill", "meeting"] }],
    zone: () => "UTC",
    ...more,
  });
  const looks = await m.a.watches.setup({ kv: () => memoryKv(), now: () => new Date(), inbox: m.inbox } as unknown as PluginContext);
  await looks.start?.();
  const written = async () => (await m.inbox.history("chat", { limit: 50 })).filter((e) => e.author.id === WATCH_CLOCK.id);
  return { ...m, kept, judge, looks, written, says: (x: string | null) => (said = x) };
}

test("what a plugin on the list says is due is looked at then, and again a while after; what is gone, or at another time, writes nothing", async () => {
  const { a, kept, written, judge, parts, looks } = await looking();
  // Not on the list: not looked at.
  const bill = happened("b1", Date.now() - MIN, "电费 120 元，今天交");
  kept.set("b1", bill);
  await a.timed(bill);
  expect(await a.watches.list()).toEqual([]);

  await a.set({ sources: [{ kind: "plugin", plugin: "mail" }] });
  await a.timed(bill);
  const [e] = await until(async () => {
    const w = await written();
    return w.length === 1 && w;
  }, "it is looked at");
  expect(e!.text).toStartWith("A look at what mail told of (bill). It was due at ");
  expect(e!.text).toEndWith("and is still open.\n电费 120 元，今天交");
  expect([e!.kind, e!.wake]).toEqual(["event", "screen"]);
  const dues = async () => (await a.watches.list()).filter((w) => w.id.startsWith("due:"));
  const [again] = await until(async () => {
    const l = await dues();
    return l.length === 1 && Date.parse(l[0]!.at) === bill.at! + AFTER_DUE && l;
  }, "again later");
  expect(again).toMatchObject({ id: "due:mail:b1", by: "host" });
  // And a round, once there is something to look over.
  expect((await a.view("work")).next).toEqual([
    { at: bill.at! + AFTER_DUE, look: "due", about: "电费 120 元，今天交", plugin: "mail" },
    { at: expect.any(Number), look: "round", about: "A look over how the owner's day stands." },
  ]);
  // Told again as it is: no second look set.
  await a.timed(bill);
  expect(await dues()).toHaveLength(1);

  expect(await parts.screen?.([{ item: item("chat", 1, 1), entries: [e!] }], signal)).toEqual([{ wake: true, why: "it wants you now" }]);
  expect((judge.calls[0]!.evidence as { from: string }).from).toBe("the plugin mail, of what it tells of as bill: a look at something of it, as it begins or is due");
  expect(judge.calls[0]!.instructions).toContain("A look over the owner's day shows how things stand now and at the last look");
  expect((await a.view("work")).recent[0]).toMatchObject({ look: "due", source: { kind: "plugin", plugin: "mail", event: "bill" }, outcome: "woke" });

  // A meeting: a while before it begins. Moved meanwhile: that look writes nothing, and goes.
  const meeting = happened("m1", Date.now() + 10 * MIN, "周会", "meeting");
  kept.set("m1", { ...meeting, at: meeting.at! + 60 * MIN });
  await a.timed(meeting);
  await until(async () => !(await a.watches.list()).some((w) => w.id === "due:mail:m1"), "it goes");
  expect(await written()).toHaveLength(1);
  // What began long ago, or was due long ago, is the rounds'.
  await a.timed(happened("m2", Date.now() - 60 * MIN, "早会", "meeting"));
  await a.timed(happened("b2", Date.now() - 3 * 60 * MIN, "水费"));
  expect((await dues()).map((w) => w.id)).toEqual(["due:mail:b1"]);
  await looks.close?.();
});

test("what the agent said it would look at again wakes it also where nothing is judged; its own looks there do not", async () => {
  const { parts } = await made();
  const look = (who: "agent" | "host", watch: string) => ({ ...by(WATCH_CLOCK.id, "system", "x"), data: { watch, by: who, at: "2026-12-31T00:00:00Z" } }) as unknown as ViewEntry;
  expect(await parts.screen?.([{ item: item("chat", 1, 1), entries: [look("agent", "w1")] }, { item: item("chat", 1, 1), entries: [look("host", ROUND_ID)] }], signal)).toEqual(["wake", "skip"]);
});

test("a round: how things stand, beside the last look; when nothing changed nothing is written, and the next is later; none in the quiet hours", async () => {
  const { a, kept, written, judge, parts, says, looks, quietFor } = await looking();
  // Nothing on the list: no rounds.
  await a.set({ level: "eager" });
  await until(async () => true, "swept");
  expect(await a.watches.list()).toEqual([]);
  await a.set({ sources: [{ kind: "plugin", plugin: "mail" }] });
  const round = await until(async () => (await a.watches.list()).find((w) => w.id === ROUND_ID), "a round is set");
  expect(Date.parse(round.at)).toBeGreaterThan(Date.now() + ROUND_MS.first - MIN);

  kept.set("b9", happened("b9", Date.now() - 30 * MIN, "燃气费"));
  says("3 封未读账单");
  const go = () => a.watches.set({ id: ROUND_ID, stream: "chat", at: new Date().toISOString(), about: "A look over how the owner's day stands.", of: ROUND_ID });
  const next = async (n: number) => {
    await until(async () => (await written()).length === n && Date.parse((await a.watches.list()).find((w) => w.id === ROUND_ID)?.at ?? "0") > Date.now(), `round ${n}`);
    return Date.parse((await a.watches.list()).find((w) => w.id === ROUND_ID)!.at) - Date.now();
  };
  await go();
  const gap = await next(1);
  expect(gap).toBeGreaterThan(ROUND_MS.changed - MIN);
  expect(gap).toBeLessThanOrEqual(ROUND_MS.changed);
  const first = (await written())[0]!;
  expect(first.text).toContain("How things stand now:");
  expect(first.text).toContain("overdue (mail, bill): 燃气费");
  expect(first.text).toContain("mail says how things stand:\n3 封未读账单");
  expect(first.text).toEndWith("This is the first look.");

  // The same: nothing written, and it looks less often.
  await go();
  await until(async () => Date.parse((await a.watches.list()).find((w) => w.id === ROUND_ID)?.at ?? "0") > Date.now() + ROUND_MS.changed + MIN, "later");
  expect(await written()).toHaveLength(1);

  says("4 封未读账单");
  await go();
  await next(2);
  const second = (await written())[1]!;
  expect(second.text).toContain("mail says how things stand:\n4 封未读账单");
  expect(second.text).toContain("At the last look,");
  expect(second.text).toContain("3 封未读账单");
  expect(await parts.screen?.([{ item: item("chat", 1, 1), entries: [second] }], signal)).toEqual([{ wake: true, why: "it wants you now" }]);
  expect((judge.calls.at(-1)!.evidence as { from: string }).from).toBe("its regular look over how the owner's day stands, with how it stood at the last look");
  expect((await a.view("work")).recent[0]).toMatchObject({ look: "round", outcome: "woke" });
  expect((await a.view("work")).recent[0]!.source).toBeUndefined();

  // Within quiet hours: the next is once they end.
  const end = Date.now() + 5 * 3_600_000;
  quietFor(end);
  says("5 封未读账单");
  await go();
  await until(async () => (await a.watches.list()).find((w) => w.id === ROUND_ID && Date.parse(w.at) === end + ROUND_QUIET.after), "after the quiet hours");

  // Taken off the list: no more rounds.
  await a.set({ sources: [] });
  await until(async () => !(await a.watches.list()).some((w) => w.id === ROUND_ID), "no round");
  await looks.close?.();
});

test("the last round of the day is a while before the quiet hours begin", async () => {
  const from = Date.now() + 2 * 3_600_000;
  const { a, says, looks, written } = await looking({ quietFrom: () => from });
  await a.set({ sources: [{ kind: "plugin", plugin: "mail" }] });
  says("1 封未读账单");
  await until(async () => (await a.watches.list()).find((w) => w.id === ROUND_ID), "a round is set");
  await a.watches.set({ id: ROUND_ID, stream: "chat", at: new Date().toISOString(), about: "x", of: ROUND_ID });
  await until(async () => (await written()).length === 1, "looked");
  await until(async () => (await a.watches.list()).find((w) => w.id === ROUND_ID && Date.parse(w.at) === from - ROUND_QUIET.before), "the last before them");
  await looks.close?.();
});
