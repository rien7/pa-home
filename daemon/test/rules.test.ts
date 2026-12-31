// An agent's rules: set by its tools, they fire when a time comes or a plugin's
// code tells of something; what they say is written where they were set and
// wakes the agent as something that happened, or at once for a reminder of the
// owner's. A time that passed while it was down fires once; `before` only
// while what it is before has not begun. What is told again unchanged fires
// nothing.

import { describe, expect, test } from "bun:test";
import { createInbox, createMemoryStore, type Inbox } from "@rien7/agent/inbox";
import { type KeyValue, memoryKv, type PluginParts, type ToolSet, type TurnScope } from "@rien7/agent/kit";
import type { Tool, ToolResult } from "@rien7/agent/tools";
import type { PluginEventKind } from "../../protocol/src/index.ts";
import { createRules, nextTime, RULE_MEMBER, type Rules } from "../src/rules.ts";

const T0 = Date.UTC(2026, 0, 5, 1, 0); // a Monday, 09:00 in Shanghai
const MIN = 60_000;
const HOUR = 60 * MIN;

interface World {
  rules: Rules;
  inbox: Inbox;
  kv: KeyValue;
  parts: PluginParts;
  at(t: number): void;
  use(tool: string, input: Record<string, unknown>, scope?: Partial<TurnScope>): Promise<ToolResult>;
  said(stream?: string): Promise<{ text: string; author: string; wake?: string; data?: Record<string, unknown> }[]>;
  changes: number;
  close(): Promise<void>;
}

const CALENDAR: PluginEventKind[] = [{ kind: "meeting", description: "A meeting on the owner's calendar." }, { kind: "mail" }];

async function world(o: { kinds?: { plugin: string; events: PluginEventKind[] }[]; kv?: KeyValue; zone?: string; now?: number } = {}): Promise<World> {
  let now = o.now ?? T0;
  const inbox = createInbox({ store: createMemoryStore() });
  for (const id of ["chat", "group"]) await inbox.saveStream({ id, kind: id === "chat" ? "chat" : "group", members: [{ id: "owner", kind: "person" }, { id: "work", kind: "agent" }], bindings: [] });
  const kv = o.kv ?? memoryKv();
  const w = {
    changes: 0,
  } as World;
  const rules = createRules({
    inbox,
    kv,
    chat: "chat",
    zone: () => o.zone ?? "Asia/Shanghai",
    kinds: () => o.kinds ?? [{ plugin: "cal", events: CALENDAR }],
    called: (p) => (p === "p1" ? "Garden" : undefined),
    onChange: () => void w.changes++,
    log: () => {},
    now: () => now,
  });
  const parts = await rules.plugin.setup({} as never);
  const sets = (parts.tools ?? []) as ToolSet<TurnScope>[];
  const tools = sets.flatMap((s) => (typeof s.tools === "function" ? s.tools() : s.tools)) as Tool<TurnScope>[];
  Object.assign(w, {
    rules,
    inbox,
    kv,
    parts,
    at: (t: number) => void (now = t),
    async use(name: string, input: Record<string, unknown>, scope: Partial<TurnScope> = {}) {
      const t = tools.find((x) => x.name === name);
      if (!t) throw new Error(`no tool ${name}`);
      const checked = t.input.check(input);
      if (!checked.ok) throw new Error(JSON.stringify(checked.issues));
      return t.run(checked.value, { scope: { stream: "chat", ...scope } as TurnScope, call: { id: "c1" }, signal: new AbortController().signal } as never);
    },
    async said(stream = "chat") {
      return (await inbox.history(stream, { limit: 100 })).map((e) => ({ text: e.text, author: e.author.id, ...(e.wake ? { wake: e.wake } : {}), ...(e.data ? { data: e.data } : {}) }));
    },
    close: async () => parts.close?.(),
  });
  return w;
}

const created = async (w: World, input: Record<string, unknown>, scope?: Partial<TurnScope>) => {
  const r = await w.use("rule_create", input, scope);
  if (!r.ok) throw new Error(r.error.message);
  return (r.value as { id: string }).id;
};

describe("when a time comes", () => {
  test("of several times each fires once, and it ends after the last; it is written where it was set, and wakes as something that happened", async () => {
    const w = await world();
    const id = await created(w, { title: "Water", do: "Ask whether the plants were watered.", when: { kind: "times", at: [new Date(T0 + HOUR).toISOString(), new Date(T0 + 2 * HOUR).toISOString()] } }, { stream: "group" });
    await w.parts.start!();
    expect(await w.said("group")).toEqual([]);
    w.at(T0 + HOUR + MIN);
    await w.parts.start!();
    await w.parts.start!();
    const said = await w.said("group");
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({ author: RULE_MEMBER.id, wake: "auto", data: { rule: id } });
    expect(said[0]!.text).toContain("Ask whether the plants were watered.");
    expect((await w.rules.view("work"))[0]).toMatchObject({ state: "on", fired: 1, nextAt: T0 + 2 * HOUR });
    w.at(T0 + 3 * HOUR);
    await w.parts.start!();
    expect(await w.said("group")).toHaveLength(2);
    expect((await w.rules.view("work"))[0]).toMatchObject({ state: "ended", fired: 2 });
    expect((await w.rules.view("work"))[0]!.nextAt).toBeUndefined();
    await w.close();
  });

  test("daily at a time of day in the owner's zone, on the weekdays said; missed while down, it fires once when back", async () => {
    // Monday 09:00 in Shanghai is 01:00 UTC.
    expect(nextTime({ kind: "daily", at: "09:30" }, T0, "Asia/Shanghai")).toBe(T0 + 30 * MIN);
    expect(nextTime({ kind: "daily", at: "08:00" }, T0, "Asia/Shanghai")).toBe(T0 + 23 * HOUR);
    // Saturdays only: the 10th.
    expect(nextTime({ kind: "daily", at: "09:00", weekdays: [6] }, T0, "Asia/Shanghai")).toBe(T0 + 5 * 24 * HOUR);
    // Across the clocks changing: 09:00 in New York is 14:00 UTC before 8 March 2026, 13:00 after.
    const before = Date.UTC(2026, 2, 7, 15, 0);
    expect(nextTime({ kind: "daily", at: "09:00" }, before, "America/New_York")).toBe(Date.UTC(2026, 2, 8, 13, 0));

    const w = await world();
    await created(w, { title: "Morning", do: "Say what is on today.", when: { kind: "daily", time: "09:30" } });
    w.at(T0 + 3 * 24 * HOUR);
    await w.parts.start!();
    expect(await w.said()).toHaveLength(1);
    expect((await w.rules.view("work"))[0]!.nextAt).toBe(T0 + 3 * 24 * HOUR + 30 * MIN);
    await w.close();
  });

  test("every so many hours, until a time; a reminder of the owner's wakes the agent at once", async () => {
    const w = await world();
    await created(w, { title: "Stretch", do: "Remind them to stand up.", remind: true, when: { kind: "hours", every: 2 }, until: new Date(T0 + 5 * HOUR).toISOString() });
    w.at(T0 + 2 * HOUR);
    await w.parts.start!();
    const [first] = await w.said();
    expect(first!.wake).toBeUndefined();
    expect(first!.text).toContain("这是给我的提醒");
    w.at(T0 + 6 * HOUR);
    await w.parts.start!();
    // The one at 4h, once; the one at 6h is after `until`.
    expect(await w.said()).toHaveLength(2);
    expect((await w.rules.view("work"))[0]!.state).toBe("ended");
    await w.close();
  });

  test("what is wrong with it is said, and nothing is set", async () => {
    const w = await world();
    const no = async (input: Record<string, unknown>) => {
      const r = await w.use("rule_create", { title: "x", do: "y", ...input });
      expect(r.ok).toBe(false);
      return r.ok ? "" : r.error.message;
    };
    expect(await no({ when: { kind: "times", at: [new Date(T0 - HOUR).toISOString()] } })).toContain("passed");
    expect(await no({ when: { kind: "daily", time: "25:00" } })).toContain("HH:MM");
    expect(await no({ when: { kind: "event", plugin: "mail", event: "mail" } })).toContain("cal (meeting, mail)");
    expect(await no({ when: { kind: "event", plugin: "cal", event: "call" } })).toContain("not call");
    expect(await no({ when: { kind: "event", plugin: "cal", event: "mail" }, match: [{ path: "from", op: "regex", value: "(" }] })).toContain("regular expression");
    expect(await no({ when: { kind: "daily", time: "09:00" }, match: [{ path: "from", op: "exists" }] })).toContain("match is for");
    expect(await w.rules.view("work")).toEqual([]);
  });
});

describe("when a plugin tells of something", () => {
  test("a rule of that event fires for what its conditions hold of, as from the plugin; told again unchanged, nothing", async () => {
    const w = await world();
    const id = await created(w, { title: "Boss mail", do: "Sum it up for the owner.", when: { kind: "event", plugin: "cal", event: "mail" }, match: [{ path: "from", op: "contains", value: "boss@" }, { path: "size", op: "lt", value: 100 }] });
    // What no rule took is said to be so (for the judge, `attention.ts`); told again unchanged, it is nothing new.
    expect(await w.rules.emit("cal", { kind: "mail", key: "m1", text: "Lunch?", record: { from: "friend@x", size: 3 } })).toMatchObject({ e: { key: "m1", text: "Lunch?" }, fired: false });
    expect(await w.rules.emit("cal", { kind: "mail", key: "m2", text: "The report, please", record: { from: "Boss@work", size: 5 } })).toMatchObject({ e: { key: "m2" }, fired: true });
    expect(await w.rules.emit("cal", { kind: "mail", key: "m2", text: "The report, please", record: { from: "Boss@work", size: 5 } })).toBeNull();
    let said = await w.said();
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({ author: "plugin:cal", wake: "auto", data: { rule: id, event: { plugin: "cal", kind: "mail", key: "m2" } } });
    expect(said[0]!.text).toContain("cal 说：The report, please");
    // Changed, it is told of again.
    await w.rules.emit("cal", { kind: "mail", key: "m2", text: "The report, now", record: { from: "Boss@work", size: 5 } });
    said = await w.said();
    expect(said).toHaveLength(2);
    expect((await w.rules.view("work"))[0]).toMatchObject({ fired: 2 });
  });

  test("what is standing is kept, for `before` and to be looked at, and no rule of the event fires for it; changed and told as news, it does", async () => {
    const w = await world();
    await created(w, { title: "Any mail", do: "Tell the owner.", when: { kind: "event", plugin: "cal", event: "mail" } });
    expect(await w.rules.emit("cal", { kind: "mail", key: "m1", text: "Open since Monday", at: T0 + HOUR, standing: true })).toMatchObject({ e: { key: "m1", at: T0 + HOUR }, fired: false, standing: true });
    expect(await w.rules.emit("cal", { kind: "mail", key: "m1", text: "Open since Monday", at: T0 + HOUR, standing: true })).toBeNull();
    expect(await w.said()).toEqual([]);
    expect(await w.rules.happened("cal", "m1")).toMatchObject({ kind: "mail", text: "Open since Monday", at: T0 + HOUR });
    expect((await w.rules.happened("cal", "m1")) as unknown as { standing?: true }).not.toHaveProperty("standing");
    expect((await w.rules.kept()).map((e) => e.key)).toEqual(["m1"]);
    expect(await w.rules.emit("cal", { kind: "mail", key: "m1", text: "Answered", at: T0 + HOUR })).toMatchObject({ fired: true });
    expect(await w.said()).toHaveLength(1);
    await expect(w.rules.emit("cal", { kind: "mail", key: "m2", text: "x", standing: "yes" })).rejects.toThrow("standing");
    await w.rules.emit("cal", { kind: "mail", key: "m1", gone: true });
    expect(await w.rules.happened("cal", "m1")).toBeUndefined();
  });

  test("what the plugin does not say it tells of, or not rightly, is refused", async () => {
    const w = await world();
    await expect(w.rules.emit("cal", { kind: "call", key: "c1", text: "x" })).rejects.toThrow("kind is one of meeting, mail");
    await expect(w.rules.emit("other", { kind: "mail", key: "c1", text: "x" })).rejects.toThrow("no events");
    await expect(w.rules.emit("cal", { kind: "mail", key: "", text: "x" })).rejects.toThrow("key");
    await expect(w.rules.emit("cal", { kind: "mail", key: "k" })).rejects.toThrow("text");
    await expect(w.rules.emit("cal", { kind: "mail", key: "k", text: "x", record: [1] })).rejects.toThrow("record");
  });

  test("before: so long before it begins, once for each, and only while it has not begun; what is gone fires nothing", async () => {
    const w = await world();
    const id = await created(w, { title: "Prepare", do: "Get the notes for it ready.", when: { kind: "before", plugin: "cal", event: "meeting", minutes: 30 }, match: [{ path: "room", op: "eq", value: "A" }] });
    await w.parts.start!();
    await w.rules.emit("cal", { kind: "meeting", key: "e1", at: T0 + 2 * HOUR, text: "Planning", record: { room: "A" } });
    await w.rules.emit("cal", { kind: "meeting", key: "e2", at: T0 + 2 * HOUR, text: "Elsewhere", record: { room: "B" } });
    await w.rules.emit("cal", { kind: "meeting", key: "e3", at: T0 + 3 * HOUR, text: "Taken off", record: { room: "A" } });
    await w.rules.emit("cal", { kind: "meeting", key: "e4", at: T0 + 10 * MIN, text: "Too late to wait for", record: { room: "A" } });
    expect((await w.rules.view("work"))[0]!.nextAt).toBe(T0);
    // Within the half hour before e4: at once.
    await w.parts.start!();
    expect((await w.said()).map((e) => e.data?.event)).toEqual([{ plugin: "cal", kind: "meeting", key: "e4" }]);
    expect((await w.rules.view("work"))[0]!.nextAt).toBe(T0 + 90 * MIN);
    await w.rules.emit("cal", { kind: "meeting", key: "e3", gone: true });
    w.at(T0 + 100 * MIN);
    await w.parts.start!();
    await w.parts.start!();
    w.at(T0 + 4 * HOUR);
    await w.parts.start!();
    const said = await w.said();
    expect(said.map((e) => (e.data?.event as { key: string }).key)).toEqual(["e4", "e1"]);
    expect(said[1]!.text).toContain(`（${new Date(T0 + 2 * HOUR).toISOString()} 开始）`);
    expect((await w.rules.view("work"))[0]).toMatchObject({ id, fired: 2, state: "on" });
  });

  test("the agent can see what was told of, and try a rule on it first", async () => {
    const w = await world();
    await w.rules.emit("cal", { kind: "mail", key: "m1", text: "Invoice 42", record: { from: "shop@x", total: 120 } });
    await w.rules.emit("cal", { kind: "mail", key: "m2", text: "Invoice 43", record: { from: "shop@x", total: 30 } });
    const events = await w.use("rule_events", {});
    expect(events.ok && events.text).toContain("cal meeting: A meeting on the owner's calendar.");
    expect(events.ok && events.text).toContain('record: {"from":"shop@x","total":120}');
    expect(events.ok && events.value).toMatchObject({ from: ["cal"] });
    const tried = await w.use("rule_test", { when: { kind: "event", plugin: "cal", event: "mail" }, match: [{ path: "total", op: "gt", value: 100 }] });
    expect(tried.ok && tried.text).toContain("Of 2 mail told of lately, it fires for 1");
    const times = await w.use("rule_test", { when: { kind: "daily", time: "10:00", weekdays: [1, 2] } });
    expect(times.ok && (times.value as { times: number[] }).times.slice(0, 3)).toEqual([T0 + HOUR, T0 + 25 * HOUR, T0 + (7 * 24 + 1) * HOUR]);
  });
});

describe("the agent's and the owner's say", () => {
  test("paused it does not fire; changed, it goes on from then; listed with where it is for", async () => {
    const w = await world();
    const id = await created(w, { title: "Check", do: "Look at the garden.", when: { kind: "hours", every: 1 } }, { mount: "p1" });
    expect(await w.rules.set(id, false)).toEqual({ title: "Check", changed: true });
    expect(await w.rules.set(id, false)).toEqual({ title: "Check", changed: false });
    w.at(T0 + 2 * HOUR);
    await w.parts.start!();
    expect(await w.said()).toEqual([]);
    expect((await w.rules.view("work"))[0]).toMatchObject({ state: "off", project: "p1" });
    expect((await w.rules.view("work"))[0]!.nextAt).toBeUndefined();
    const r = await w.use("rule_update", { rule: id, on: true, count: 1, when: { kind: "hours", every: 3 } });
    expect(r.ok).toBe(true);
    const listed = await w.use("rule_list", {});
    expect(listed.ok && listed.text).toContain(`${id} [on] "Check": every 3h from ${new Date(T0 + 2 * HOUR).toISOString()}`);
    expect(listed.ok && listed.text).toContain("project Garden");
    w.at(T0 + 5 * HOUR);
    await w.parts.start!();
    const [said] = await w.said();
    expect(said!.text).toContain("（属于「Garden」）");
    expect((await w.rules.view("work"))[0]).toMatchObject({ state: "ended", fired: 1 });
    await expect(w.rules.set(id, true)).rejects.toThrow("ended");
  });

  test("removed by the owner and put back, it is as it was, and what came meanwhile is not had again", async () => {
    const w = await world();
    const id = await created(w, { title: "Hourly", do: "Check.", when: { kind: "hours", every: 1 } });
    const back = await w.rules.remove(id);
    expect(await w.rules.view("work")).toEqual([]);
    await expect(w.rules.remove(id)).rejects.toThrow("no rule");
    w.at(T0 + 3 * HOUR + MIN);
    await w.rules.putBack(back);
    await w.parts.start!();
    expect(await w.said()).toEqual([]);
    expect((await w.rules.view("work"))[0]).toMatchObject({ id, title: "Hourly", nextAt: T0 + 4 * HOUR });
  });

  test("kept: what is set, and what was told of, are there when the agent starts again; a rule of a plugin it no longer has waits", async () => {
    const kv = memoryKv();
    const a = await world({ kv });
    await created(a, { title: "Soon", do: "Prepare.", when: { kind: "before", plugin: "cal", event: "meeting", minutes: 60 } });
    await a.rules.emit("cal", { kind: "meeting", key: "e1", at: T0 + 3 * HOUR, text: "Review" });
    const b = await world({ kv, now: T0 + 2 * HOUR + MIN });
    await b.parts.start!();
    expect((await b.said()).map((e) => e.data?.event)).toEqual([{ plugin: "cal", kind: "meeting", key: "e1" }]);
    expect((await b.rules.view("work"))[0]).toMatchObject({ fired: 1 });
    const c = await world({ kv, kinds: [] });
    expect((await c.rules.view("work"))[0]).toMatchObject({ missing: true });
    await b.close();
  });
});
