import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type { Command, Did } from "../../protocol/src/index.ts";
import { KEEP } from "../src/actions.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { type Host } from "../src/host.ts";
import type { Machine } from "../src/machine.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { serveDesk } from "../src/server.ts";
import { makePlace, type Place, until } from "./place.ts";

const GRACE_MS = 7 * 24 * 3_600_000;
let desk: Desk | null = null;
let host: Host | null = null;
let place: Place | null = null;
let clock = 0;

async function open(): Promise<Desk> {
  if (!place) {
    place = makePlace();
    place.add({ id: "work", name: "Work" });
  }
  host = place.host({ now: () => Date.now() + clock });
  let on = false;
  const machine: Machine = {
    view: () => ({ versions: { daemon: "1", kit: "1", oar: "1" }, startedAt: 0, home: place!.dir, timeZone: "UTC", service: { kind: "systemd", on } }),
    atLogin: async (v) => void (on = v),
  } as Machine;
  desk = createDesk({ host, machine, runtimes: createRuntimes({ list: [] }), settleMs: 10, tickMs: 100, now: () => Date.now() + clock });
  await host.idle();
  return desk;
}

afterEach(async () => {
  await desk?.close();
  desk = null;
  place?.gone();
  place = null;
  clock = 0;
});

const does = async (d: Desk, c: Command) => {
  const r = await d.command(c);
  expect(r).toMatchObject({ ok: true });
  await host!.idle();
  return (await d.actions())[0]!;
};
const undo = async (d: Desk, id: number) => {
  const r = await d.command({ kind: "action_undo", id });
  await host!.idle();
  return r;
};

test("an agent's changes are noted with what they were, and undone latest first", async () => {
  const d = await open();
  const { tone, host: where, runtime } = (await d.snapshot()).agents[0]!;
  const spec = { name: "Work", tone, host: where, runtime };
  const first = await does(d, { kind: "agent_update", agent: "work", version: 1, spec: { ...spec, name: "Desk" } });
  expect(first).toMatchObject({ agent: { id: "work", name: "Desk" }, did: { kind: "agent_update", fields: ["name"], was: { name: "Work" }, now: { name: "Desk" } }, undo: true });
  const second = await does(d, { kind: "agent_update", agent: "work", version: 2, spec: { ...spec, name: "Desk", maxWorkers: 2 } });
  expect(second.did).toEqual({ kind: "agent_update", fields: ["maxWorkers"], was: {}, now: { maxWorkers: 2 } });

  // The first is under the second.
  expect((await d.actions()).map((a) => a.undo)).toEqual([true, undefined]);
  expect(await undo(d, first.id)).toMatchObject({ ok: false, code: "changed" });
  expect(await undo(d, second.id)).toEqual({ ok: true });
  expect(await undo(d, second.id)).toMatchObject({ ok: false, code: "changed" });
  expect(await undo(d, first.id)).toEqual({ ok: true });
  expect((await d.snapshot()).agents[0]).toMatchObject({ name: "Work" });
  expect((await d.snapshot()).agents[0]!.maxWorkers).toBeUndefined();
  const all = await d.actions();
  expect(all).toHaveLength(2);
  expect(all.every((a) => a.undoneAt && !a.undo)).toBe(true);

  // Saving what is already so is nothing done.
  const version = (await d.snapshot()).agents[0]!.version;
  await does(d, { kind: "agent_update", agent: "work", version, spec });
  expect(await d.actions()).toHaveLength(2);
});

test("a pause and a removal are taken back; trying again is no action; it is all there after a restart", async () => {
  let d = await open();
  await does(d, { kind: "agent_resume", agent: "work" });
  expect(await d.actions()).toEqual([]);
  const paused = await does(d, { kind: "agent_pause", agent: "work" });
  expect(await undo(d, paused.id)).toEqual({ ok: true });
  await until(async () => (await d.snapshot()).agents[0]!.state === "running", "it runs again");
  const removed = await does(d, { kind: "agent_remove", agent: "work" });
  expect(removed).toMatchObject({ agent: { name: "Work" }, did: { kind: "agent_remove" }, undo: true });

  await desk!.close();
  d = await open();
  expect((await d.actions()).map((a) => a.did.kind)).toEqual(["agent_remove", "agent_pause"]);
  expect(await undo(d, removed.id)).toEqual({ ok: true });
  expect((await d.snapshot()).agents.map((a) => a.id)).toEqual(["work"]);
});

test("settings go back one by one, to their default too; the owner's name and the start at login as well", async () => {
  const d = await open();
  await d.command({ kind: "settings_update", settings: { approvals: "deny", timeZone: "Asia/Tokyo" } });
  const [zone, mode] = await d.actions();
  expect(zone!.did).toEqual({ kind: "settings_update", setting: "timeZone", was: {}, now: { timeZone: "Asia/Tokyo" } });
  expect(mode!.did).toEqual({ kind: "settings_update", setting: "approvals", was: { approvals: "ask" }, now: { approvals: "deny" } });
  expect(await undo(d, zone!.id)).toEqual({ ok: true });
  expect((await d.snapshot()).settings).toEqual({ notify: true, approvals: "deny", keepRemoved: 7 });

  const name = await does(d, { kind: "owner_update", name: "Ann" });
  expect(name.did).toEqual({ kind: "owner_update", was: "Owner", name: "Ann" });
  await undo(d, name.id);
  expect((await d.snapshot()).owner.name).toBe("Owner");
  const login = await does(d, { kind: "service_set", on: true });
  await undo(d, login.id);
  expect((await d.snapshot()).host.service?.on).toBe(false);
});

test("a line of the notes goes back where it was, though the agent wrote around it; not over a change", async () => {
  const d = await open();
  const space = host!.agents()[0]!.hosted!.memory.space();
  const key = space.policy.layout.entry;
  const read = async () => ((await space.load()).snapshot.get(key) ?? "").split("\n").filter(Boolean);
  const write = async (text: string) => {
    const { docs } = await space.load();
    const r = await space.apply(new Map([[key, text]]), { kind: "turn", id: `t${Math.random()}`, author: "agent", at: new Date().toISOString() }, { bases: new Map([[key, docs.get(key)?.version ?? 0]]) });
    expect(r.ok).toBe(true);
  };
  await write("- one\n- two\n- three\n- four\n");
  const line = async (was: string, text: string | null): Promise<Command> => ({ kind: "memory_edit", project: "home:work", edits: [{ key, index: (await read()).indexOf(was), was, text }] });

  const both = await does(d, { kind: "memory_edit", project: "home:work", edits: [{ key, index: 1, was: "- two", text: null }, { key, index: 2, was: "- three", text: "- 3" }] });
  expect(both).toMatchObject({ did: { kind: "memory_edit", lines: [{ was: "- two", text: null }, { was: "- three", text: "- 3" }] }, undo: true });
  expect(await read()).toEqual(["- one", "- 3", "- four"]);
  await write("- zero\n- one\n- 3\n- four\n- five\n");
  expect(await undo(d, both.id)).toEqual({ ok: true });
  expect(await read()).toEqual(["- zero", "- one", "- two", "- three", "- four", "- five"]);

  const changed = await does(d, await line("- four", "- 4"));
  await does(d, await line("- 4", null));
  expect(await undo(d, changed.id)).toMatchObject({ ok: false, code: "changed" });
  expect(await read()).toEqual(["- zero", "- one", "- two", "- three", "- five"]);
});

test("an edit of the notes noted before there were projects is undone in the notes of its agent", async () => {
  const d = await open();
  const space = host!.agents()[0]!.hosted!.memory.space();
  const key = space.policy.layout.entry;
  const read = async () => (await space.load()).snapshot.get(key);
  const now = { kind: "turn", id: "t1", author: "agent", at: new Date().toISOString() } as const;
  expect((await space.apply(new Map([[key, "- one\n- 2\n"]]), now)).ok).toBe(true);
  // As the daemon before this one left it.
  const db = new Database(join(place!.dir, "host.db"));
  const lines = [{ was: "- two", text: "- 2" }];
  db.query("insert into actions (at, agent, name, kind, did, undo) values (?, 'work', 'Work', 'memory_edit', ?, ?)").run(Date.now(), JSON.stringify({ kind: "memory_edit", lines }), JSON.stringify({ kind: "lines", agent: "work", back: [{ key, index: 1, was: "- two", now: "- 2", after: "- one" }] }));
  db.close();
  const [noted] = await d.actions();
  expect(noted).toMatchObject({ agent: { id: "work" }, did: { kind: "memory_edit", lines }, undo: true });
  expect(await undo(d, noted!.id)).toEqual({ ok: true });
  expect(await read()).toBe("- one\n- two\n");
  expect((await d.actions())[0]).toMatchObject({ id: noted!.id, undoneAt: expect.any(Number) });
});

test("contacts: a new one goes, a changed one is as before, a removed one is back", async () => {
  const d = await open();
  const names = async () => (await until(async () => d.snapshot(), "")).contacts.map((c) => `${c.name}:${c.description}`);
  const save = (description: string): Command => ({ kind: "contact_save", agent: "work", contact: { name: "Bo", description, kind: "person", identities: [] } });
  const added = await does(d, save("a friend"));
  expect(added.did).toEqual({ kind: "contact_add", contact: "Bo" });
  const changed = await does(d, save("a colleague"));
  expect(changed.did.kind).toBe("contact_change");
  await undo(d, changed.id);
  expect(await names()).toEqual(["Bo:a friend"]);
  const removed = await does(d, { kind: "contact_remove", agent: "work", name: "Bo" });
  await undo(d, removed.id);
  expect(await names()).toEqual(["Bo:a friend"]);
  await undo(d, added.id);
  expect(await names()).toEqual([]);
});

test("an answer is noted once, by the label picked, wherever it was given; a message is not", async () => {
  let d = await open();
  await d.command({ kind: "text", agent: "work", text: "周六去吗？" });
  const ask = await until(async () => (await d.snapshot()).asks.find((a) => a.decision.state === "open"), "an open ask");
  const before = (await d.snapshot()).actions;
  await d.command({ kind: "answer", agent: "work", stream: ask.stream, seq: ask.seq, choice: ask.options[0]!.id });
  const [noted] = await until(async () => (await d.actions()).length && (await d.actions()), "the answer in the log");
  const did: Did = { kind: "answer", title: "周六去吗？", choice: "好" };
  expect(noted).toMatchObject({ agent: { id: "work", name: "Work" }, did });
  expect(noted!.undo).toBeUndefined();
  await until(async () => (await d.snapshot()).actions !== before, "the app hears of it");
  await desk!.close();
  d = await open();
  await d.snapshot();
  expect(await d.actions()).toHaveLength(1);
});

test("a secret in what was asked does not come out with the log", async () => {
  const d = await open();
  const key = `sk-${"aB3".repeat(8)}`;
  await d.command({ kind: "text", agent: "work", text: `用 ${key} 吗？` });
  const ask = await until(async () => (await d.snapshot()).asks.find((a) => a.decision.state === "open"), "an open ask");
  await d.command({ kind: "answer", agent: "work", stream: ask.stream, seq: ask.seq, choice: ask.options[0]!.id });
  const [noted] = await until(async () => (await d.actions()).length && (await d.actions()), "the answer in the log");
  expect(noted!.did).toMatchObject({ kind: "answer", choice: "好" });
  expect(JSON.stringify(noted)).toContain("用 ");
  expect(JSON.stringify(noted)).not.toContain(key);
});

test("served with the token; what an agent's data said goes with it", async () => {
  const d = await open();
  await does(d, { kind: "contact_save", agent: "work", contact: { name: "Bo", description: "a friend", kind: "person", identities: [] } });
  await does(d, { kind: "agent_remove", agent: "work" });
  const served = serveDesk(d, createRuntimes({ list: [] }), { port: 0, token: "t" });
  try {
    expect((await fetch(`${served.url}/actions`)).status).toBe(401);
    const got = (await (await fetch(`${served.url}/actions`, { headers: { authorization: "Bearer t" } })).json()) as { did: Did }[];
    expect(got.map((a) => a.did.kind)).toEqual(["agent_remove", "contact_add"]);
  } finally {
    served.stop();
  }
  clock = GRACE_MS + 1000;
  host!.purge();
  const left = await d.actions();
  expect(left.map((a) => [a.did.kind, a.undo])).toEqual([["agent_remove", undefined]]);
});

test("the log keeps its newest", () => {
  place = makePlace();
  const { actions } = place.store;
  place.store.tx(() => {
    for (let i = 0; i < KEEP + 5; i++) actions.add({ at: i, did: { kind: "service_set", on: i % 2 === 0 } });
  });
  const all = actions.list();
  expect(all).toHaveLength(KEEP);
  expect(all[0]!.at).toBe(KEEP + 4);
});
