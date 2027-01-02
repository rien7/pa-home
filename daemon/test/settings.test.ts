import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Approve } from "@rien7/agent/kit";
import type { Settings } from "../../protocol/src/index.ts";
import pkg from "../package.json";
import { createDesk, type Desk } from "../src/desk.ts";
import { thisMachine } from "../src/machine.ts";
import { byMode } from "../src/own-tools.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { changed, DEFAULTS, ownerNote, quietUntil } from "../src/settings.ts";
import { openStore } from "../src/store.ts";
import { makePlace, type Place } from "./place.ts";

let desk: Desk | null = null;
let place: Place | null = null;
afterEach(async () => {
  await desk?.close();
  desk = null;
  place?.gone();
  place = null;
});

const utc = (h: number, m = 0, day = 29) => Date.UTC(2026, 11, day, h, m);
const night: Settings = { ...DEFAULTS, timeZone: "Asia/Shanghai", quiet: { from: 23 * 60, to: 8 * 60 } };

describe("quiet hours", () => {
  test("run over midnight in the owner's zone, and end at one moment", () => {
    // 22:59, 23:00, 03:20:41 and 08:00 in Shanghai.
    expect(quietUntil(night, utc(14, 59))).toBeUndefined();
    expect(quietUntil(night, utc(15, 0))).toBe(utc(0, 0, 30));
    expect(quietUntil(night, utc(19, 20) + 41_000)).toBe(utc(0, 0, 30));
    expect(quietUntil(night, utc(0, 0, 30))).toBeUndefined();
  });
  test("within a day, in the machine's zone when none is set, and none at all", () => {
    const noon = { ...DEFAULTS, quiet: { from: 12 * 60, to: 13 * 60 + 30 } };
    expect(quietUntil(noon, utc(12, 10), "UTC")).toBe(utc(13, 30));
    expect(quietUntil(noon, utc(11, 59), "UTC")).toBeUndefined();
    expect(quietUntil(DEFAULTS, utc(3), "UTC")).toBeUndefined();
  });
  test("end at the time on the clock on the night the clocks change", () => {
    // Berlin, 28 to 29 March 2026: 02:00 becomes 03:00.
    const berlin = { ...night, timeZone: "Europe/Berlin" };
    expect(quietUntil(berlin, Date.UTC(2026, 2, 28, 23, 0))).toBe(Date.UTC(2026, 2, 29, 6, 0));
  });
});

test("what cannot be is refused by its name; null goes back to the default", () => {
  const all = changed(DEFAULTS, { timeZone: " asia/shanghai ", language: "zh-cn", notify: false, approvals: "allow", quiet: { from: 0, to: 60 }, backup: { every: "week", keep: 4 }, keepRemoved: 30, keepMessages: 365 });
  expect(all).toEqual({ backup: { every: "week", keep: 4 }, keepRemoved: 30, keepMessages: 365, timeZone: "Asia/Shanghai", language: "zh-CN", notify: false, approvals: "allow", quiet: { from: 0, to: 60 } });
  expect(changed(all, { timeZone: null, language: null, approvals: null, quiet: null, backup: null, keepRemoved: null, keepMessages: null })).toEqual({ notify: false, approvals: "ask", keepRemoved: 7 });
  for (const [field, by] of [["timeZone", { timeZone: "Mars/Base" }], ["language", { language: "not a language" }], ["quiet", { quiet: { from: 60, to: 60 } }], ["quiet", { quiet: { from: -1, to: 60 } }], ["approvals", { approvals: "whatever" }], ["backup", { backup: { every: "hour", keep: 1 } }], ["backup", { backup: { every: "day", keep: 0 } }], ["keepMessages", { keepMessages: 0 }], ["keepRemoved", { keepRemoved: 1.5 }]] as const)
    expect(() => changed(DEFAULTS, by as never)).toThrow(expect.objectContaining({ code: "invalid", field }));
});

test("an agent is told the owner's zone, and their language when they set one", () => {
  expect(ownerNote(DEFAULTS, "Asia/Tokyo")).toStartWith("The owner's time zone is Asia/Tokyo.");
  expect(ownerNote(DEFAULTS, "Asia/Tokyo")).not.toContain("Write to the owner in");
  expect(ownerNote({ ...DEFAULTS, language: "zh-CN" })).toContain("Write to the owner in Chinese (China)");
});

test("the mode answers the runtime's own requests, never what the kit holds, and is read each time", async () => {
  let mode: Settings["approvals"] = "ask";
  const asked: string[] = [];
  const approve = byMode(Object.assign(async (r: Parameters<Approve>[0]) => (asked.push(r.kind), "allow" as const), { applies: () => () => {} }), () => mode);
  const runtime = { kind: "runtime" } as Parameters<Approve>[0];
  await approve(runtime);
  mode = "deny";
  expect(await approve(runtime)).toBe("deny");
  mode = "allow";
  expect(await approve(runtime)).toBe("allow");
  await approve({ kind: "tool" } as Parameters<Approve>[0]);
  expect(asked).toEqual(["runtime", "tool"]);
  // In a conversation with others than the owner too: they chose it for all.
  expect(await approve({ kind: "runtime", turn: { run: "c:Ann" } } as Parameters<Approve>[0])).toBe("allow");
  expect(asked.length).toBe(2);
  // Calls held to run on their answer still are.
  expect(approve.applies).toBeFunction();
});

test("the app sees the settings, changes them, and they outlive the daemon", async () => {
  place = makePlace();
  place.add({ id: "work", name: "Work" });
  const did: (string[] | null)[] = [];
  let on = false;
  const service = { kind: "systemd" as const, path: "/unit", installed: () => on, current: () => true, install: async () => {}, start: async () => {}, uninstall: async () => true, atLogin: async (c: string[] | null) => ((on = !!c), void did.push(c)) };
  const host = place.host();
  desk = createDesk({ host, runtimes: createRuntimes({ list: [] }), machine: thisMachine({ home: "/h", service, command: ["pa-homed"] }), settleMs: 10, tickMs: 200, now: () => utc(16) });
  await host.idle();
  expect(await desk.snapshot()).toMatchObject({ settings: DEFAULTS, host: { home: "/h", versions: { daemon: pkg.version, kit: pkg.dependencies["@rien7/agent"] }, service: { kind: "systemd", on: false } } });

  expect(await desk.command({ kind: "settings_update", settings: { timeZone: "Asia/Shanghai", quiet: { from: 1380, to: 480 } } })).toEqual({ ok: true });
  expect(await desk.command({ kind: "settings_update", settings: { timeZone: "Mars/Base" } })).toMatchObject({ ok: false, code: "invalid", field: "timeZone" });
  expect(await desk.snapshot()).toMatchObject({ settings: night, quietUntil: utc(0, 0, 30) });
  expect(place.store.settings()).toEqual(night);

  expect(await desk.command({ kind: "service_set", on: true })).toEqual({ ok: true });
  expect((await desk.snapshot()).host.service?.on).toBe(true);
  await desk.command({ kind: "service_set", on: false });
  expect(did).toEqual([["pa-homed", "--home", "/h"], null]);
});

test("the owner's own settings say when they were set; a copy from another computer is taken over older ones only, and not logged", async () => {
  place = makePlace();
  const host = place.host();
  desk = createDesk({ host, runtimes: createRuntimes({ list: [] }), machine: thisMachine({ home: "/h", command: ["pa-homed"] }), settleMs: 10, tickMs: 200 });
  await host.idle();
  expect((await desk.snapshot()).setAt).toEqual({});
  const before = Date.now();
  await desk.command({ kind: "settings_update", settings: { timeZone: "Asia/Shanghai", approvals: "allow" } });
  await desk.command({ kind: "owner_update", name: "Ann" });
  const { setAt } = await desk.snapshot();
  // What is one computer's own is not stamped.
  expect(Object.keys(setAt!).sort()).toEqual(["name", "timeZone"]);
  expect(setAt!.timeZone).toBeGreaterThanOrEqual(before);
  const logged = (await desk.actions()).length;

  // Set before what is here: left.
  expect(await desk.command({ kind: "settings_update", settings: { timeZone: "Asia/Tokyo", language: "en" }, at: before - 1 })).toEqual({ ok: true });
  expect(await desk.command({ kind: "owner_update", name: "Bo", at: before - 1 })).toEqual({ ok: true });
  let s = await desk.snapshot();
  expect([s.settings.timeZone, s.settings.language, s.owner.name]).toEqual(["Asia/Shanghai", "en", "Ann"]);
  expect(s.setAt!.language).toBe(before - 1);

  // Set later: taken, at the time it was set there.
  const later = setAt!.timeZone! + 1000;
  await desk.command({ kind: "settings_update", settings: { timeZone: null }, at: later });
  await desk.command({ kind: "owner_update", name: "Bo", at: later });
  s = await desk.snapshot();
  expect([s.settings.timeZone, s.owner.name, s.setAt!.timeZone, s.setAt!.name]).toEqual([undefined, "Bo", later, later]);
  // At the same time, the one whose JSON sorts after wins, wherever it is said first.
  await desk.command({ kind: "settings_update", settings: { language: "de" }, at: before - 1 });
  expect((await desk.snapshot()).settings.language).toBe("en");
  await desk.command({ kind: "settings_update", settings: { language: "fr" }, at: before - 1 });
  expect((await desk.snapshot()).settings.language).toBe("fr");

  expect((await desk.actions()).length).toBe(logged);
  // Only the owner's own come as copies.
  expect(await desk.command({ kind: "settings_update", settings: { approvals: "deny" }, at: later })).toMatchObject({ ok: false, code: "invalid", field: "approvals" });
  expect(await desk.command({ kind: "settings_update", settings: { language: "en" }, at: Number.NaN })).toMatchObject({ ok: false, code: "invalid", field: "at" });
  expect(place.store.setAt().name).toBe(later);
});

test("one agent can have a mode of its own, changed without starting it again", async () => {
  place = makePlace();
  place.add({ id: "work", name: "Work" });
  const host = place.host();
  desk = createDesk({ host, runtimes: createRuntimes({ list: [] }), settleMs: 10, tickMs: 200 });
  await host.idle();
  const was = host.agents()[0]!.hosted;
  const spec = { name: "Work", tone: "blue" as const, runtime: "demo" };
  expect(await desk.command({ kind: "agent_update", agent: "work", version: 1, spec: { ...spec, approvals: "deny" } })).toEqual({ ok: true });
  await host.idle();
  expect((await desk.snapshot()).agents[0]).toMatchObject({ approvals: "deny", version: 2, state: "running" });
  expect(host.agents()[0]!.hosted).toBe(was);
  expect(await desk.command({ kind: "agent_update", agent: "work", version: 2, spec: { ...spec, approvals: "never" as never } })).toMatchObject({ code: "invalid", field: "approvals" });
  expect(await desk.command({ kind: "service_set", on: true })).toMatchObject({ ok: false, code: "unsupported" });
});

test("the daemon and the app are one version", () => {
  expect(JSON.parse(readFileSync(join(import.meta.dir, "../../app/nsh.json"), "utf8")).version).toBe(pkg.version);
});

test("a store from before the settings is taken over with its agents", () => {
  const dir = mkdtempSync(join(tmpdir(), "pa-home-test-"));
  const path = join(dir, "host.db");
  const spec = { name: "Work", tone: "blue" as const, runtime: "demo" };
  const before = openStore(path);
  before.add({ ...spec, id: "work", dir, paused: false, createdAt: 1 });
  before.close();
  const db = new Database(path);
  db.run("alter table agents drop column approvals");
  db.run("alter table agents drop column moved_to");
  db.run("alter table agents drop column effort");
  db.run("alter table agents drop column service_tier");
  db.run("alter table agents drop column look");
  db.run("drop table actions");
  db.run("drop table devices");
  db.run("drop table templates");
  db.run("drop table packages");
  db.run("drop table trust");
  db.run("drop table projects");
  db.run("drop table project_agents");
  db.run("drop table project_open");
  db.run("drop table project_turns");
  db.run("drop table project_spaces");
  db.run("drop table spaces_over");
  db.run("drop table project_mounts");
  db.run("drop table private_mounts");
  db.run("drop table mount_values");
  db.run("drop table held_calls");
  db.run("drop table todos");
  db.run("drop table push_targets");
  db.run("pragma user_version = 1");
  db.close();
  const store = openStore(path);
  expect(store.update("work", 1, { ...spec, approvals: "allow" })).toBe(true);
  expect([store.agents()[0]?.approvals, store.settings()]).toEqual(["allow", DEFAULTS]);
  store.close();
  rmSync(dir, { recursive: true });
});
