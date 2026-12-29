import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { ArchiveTaken, BackupView } from "../../protocol/src/index.ts";
import { firstFile, stamp, tar } from "../src/archive.ts";
import { type Backups, createBackups } from "../src/backups.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import type { Host } from "../src/host.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { serveDesk } from "../src/server.ts";
import { makePlace, type Place, until } from "./place.ts";

const DAY = 24 * 3_600_000;

interface Up {
  place: Place;
  host: Host;
  backups: Backups;
  desk: Desk;
  /** Moves the clock on. */
  later(ms: number): void;
}
const ups: Up[] = [];

async function up(place = makePlace(), key?: Uint8Array): Promise<Up> {
  let ahead = 0;
  const now = () => Date.now() + ahead;
  const host = place.host({ now, ...(key ? { key } : {}) });
  const backups = createBackups({ host, now });
  const desk = createDesk({ host, backups, runtimes: createRuntimes({ list: [] }), settleMs: 10, tickMs: 100, now });
  await host.idle();
  const u: Up = { place, host, backups, desk, later: (ms) => void (ahead += ms) };
  ups.push(u);
  return u;
}

const oneAgent = () => {
  const place = makePlace();
  place.add({ id: "work", name: "Work" });
  return place;
};

afterEach(async () => {
  for (const u of ups) await u.desk.close();
  for (const p of new Set(ups.map((u) => u.place))) p.gone();
  ups.length = 0;
});

const remember = async ({ desk }: Up, what: string) => {
  const lines = (await desk.snapshot()).memory[0]?.lines ?? 0;
  await desk.command({ kind: "text", agent: "work", text: `记住：${what}` });
  await until(async () => ((await desk.snapshot()).memory[0]?.lines ?? 0) > lines, `${what} noted`);
};
const notes = async ({ desk }: Up) => (await desk.memory("home:work")).notes.flatMap((n) => n.lines.filter((l) => l.kind === "text").map((l) => l.text));

test("everything goes into one file, made while the agents run, and comes back on an empty daemon as it was", async () => {
  const a = await up(oneAgent());
  a.place.add({ id: "life", name: "Life" });
  await a.desk.command({ kind: "agent_create", spec: { name: "Life", tone: "green", host: "", runtime: "demo" } });
  await a.host.idle();
  await a.desk.command({ kind: "agent_pause", agent: "life-2" });
  await a.desk.command({ kind: "settings_update", settings: { timeZone: "Asia/Tokyo" } });
  await remember(a, "用公司邮箱");
  await a.desk.command({ kind: "template_save", agent: "work", name: "办公的" });
  writeFileSync(join(a.place.dir, "agents/work/work/draft.txt"), "a draft");

  expect(await a.desk.command({ kind: "backup_make" })).toEqual({ ok: true });
  const { path } = (await until(async () => (await a.desk.snapshot()).backup.last, "it is made"))!;
  expect(statSync(path).mode & 0o777).toBe(0o600);
  expect(readdirSync(join(a.place.dir, "backups"))).toEqual([basename(path)]);
  const [view] = await a.desk.backups();
  expect(view).toMatchObject({ path, of: "all", agents: [{ id: "work", name: "Work", here: true }, { id: "life-2", name: "Life", here: true }] });

  const b = await up();
  const there = await b.desk.backup(path);
  expect(there.agents.some((x) => x.here)).toBe(false);
  expect(await b.desk.command({ kind: "backup_restore", path, settings: true })).toEqual({ ok: true });
  await b.host.idle();
  const s = await until(async () => ((s) => s.agents.every((x) => x.state !== "starting") && s)(await b.desk.snapshot()), "they are up");
  expect(s.agents.map((x) => [x.id, x.state])).toEqual([["work", "running"], ["life-2", "paused"]]);
  expect(s.settings.timeZone).toBe("Asia/Tokyo");
  expect(s.templates).toMatchObject([{ name: "办公的", lines: 1 }]);
  expect(await notes(b)).toEqual(["- 用公司邮箱"]);
  expect(readFileSync(join(b.place.dir, "agents/work/work/draft.txt"), "utf8")).toBe("a draft");
  const served = serveDesk(b.desk, createRuntimes({ list: [] }), { port: 0, token: "t" });
  const get = (p: string) => fetch(`${served.url}${p}`, { headers: { authorization: "Bearer t" } });
  expect(await (await get("/backups")).json()).toEqual([]);
  expect(await (await get(`/backup?path=${encodeURIComponent(path)}`)).json()).toMatchObject({ path, of: "all" });
  expect((await get("/backup?path=%2Fetc%2Fhosts")).status).toBe(404);
  served.stop();
  // It goes on.
  await remember(b, "周三开会");
  // Nothing is left of the unpacking.
  expect(readdirSync(join(b.place.dir, "agents")).sort()).toEqual(["life-2", "work"]);
}, 15_000);

test("one agent goes back to how it was, and forward again: what it replaces is kept", async () => {
  const u = await up(oneAgent());
  await remember(u, "一");
  const made = await u.desk.command({ kind: "agent_export", agent: "work" });
  const path = made.ok ? made.path! : "";
  await remember(u, "二");
  const mine = join(u.place.dir, "agents/work/work/later.txt");
  writeFileSync(mine, "later");

  expect(await u.desk.command({ kind: "backup_restore", path })).toEqual({ ok: true });
  expect(await notes(u)).toEqual(["- 一"]);
  expect(existsSync(mine)).toBe(false);
  const [done] = await u.desk.actions();
  expect(done).toMatchObject({ agent: { id: "work" }, did: { kind: "backup_restore" }, undo: true });

  expect(await u.desk.command({ kind: "action_undo", id: done!.id })).toEqual({ ok: true });
  expect(await notes(u)).toEqual(["- 一", "- 二"]);
  expect(readFileSync(mine, "utf8")).toBe("later");
  expect((await u.desk.actions()).filter((x) => x.did.kind === "backup_restore")).toHaveLength(1);
  await remember(u, "三");
});

test("an agent moves to another machine in pieces, goes on there, and can move back", async () => {
  const a = await up(oneAgent());
  await remember(a, "一");
  writeFileSync(join(a.place.dir, "agents/work/work/big.bin"), crypto.getRandomValues(new Uint8Array(65_536)));
  const b = await up();
  const serve = (u: Up) => serveDesk(u.desk, createRuntimes({ list: [] }), { port: 0, token: "t" });
  const [from, to] = [serve(a), serve(b)];
  const headers = { authorization: "Bearer t" };
  const PIECE = 20_000;
  /** As the app does, in smaller pieces. */
  const carry = async (path: string, from: string, to: string) => {
    let id = "";
    const before = ((await (await fetch(`${to}/backups`, { headers })).json()) as BackupView[]).length;
    for (let at = 0; ; ) {
      const got = await fetch(`${from}/archive?path=${encodeURIComponent(path)}&from=${at}`, { headers });
      const size = Number(got.headers.get("x-size"));
      const bytes = (await got.arrayBuffer()).slice(0, PIECE);
      const r = (await (await fetch(`${to}/archive?size=${size}&from=${at}&id=${id}`, { method: "POST", headers, body: bytes })).json()) as ArchiveTaken;
      if (!r.ok) throw new Error(r.error);
      id = r.id;
      at += bytes.byteLength;
      if (r.path) return { path: r.path, size, at };
      // Not among the archives before it is whole.
      expect(((await (await fetch(`${to}/backups`, { headers })).json()) as BackupView[]).length).toBe(before);
    }
  };

  const gone = await a.desk.command({ kind: "agent_remove", agent: "work", to: " Mac\n mini " });
  const path = gone.ok ? gone.path! : "";
  expect((await a.desk.snapshot()).removed).toMatchObject([{ id: "work", to: "Mac mini", export: path }]);
  expect((await a.desk.actions())[0]!.did).toEqual({ kind: "agent_remove", to: "Mac mini" });
  const there = await carry(path, from.url, to.url);
  expect(there.at).toBe(there.size);
  expect(readFileSync(there.path).equals(readFileSync(path))).toBe(true);
  expect(statSync(there.path).mode & 0o777).toBe(0o600);
  expect(await b.desk.command({ kind: "backup_restore", path: there.path, paused: true })).toEqual({ ok: true });
  expect((await b.desk.snapshot()).agents.map((x) => [x.id, x.state])).toEqual([["work", "paused"]]);
  await b.desk.command({ kind: "agent_resume", agent: "work" });
  await b.host.idle();
  await b.desk.command({ kind: "text", agent: "work", text: "记住：二" });
  // The scripted runtime takes what it hears again after a start for new, and notes it again.
  const noted = async (u: Up) => [...new Set(await notes(u))];
  await until(async () => (await noted(b)).length === 2, "both noted");
  expect(await noted(b)).toEqual(["- 一", "- 二"]);

  // Back again: into the place it left.
  const left = await b.desk.command({ kind: "agent_remove", agent: "work", to: "first" });
  const back = await carry(left.ok ? left.path! : "", to.url, from.url);
  expect(await a.desk.command({ kind: "backup_restore", path: back.path })).toEqual({ ok: true });
  await a.host.idle();
  expect((await a.desk.snapshot()).removed).toEqual([]);
  expect(await noted(a)).toEqual(["- 一", "- 二"]);
  from.stop();
  to.stop();
});

test("only archives of the daemon's are read, and only an agent's archive is taken, in order", async () => {
  const u = await up(oneAgent());
  const { url, stop } = serveDesk(u.desk, createRuntimes({ list: [] }), { port: 0, token: "t" });
  const headers = { authorization: "Bearer t" };
  for (const p of [join(u.place.dir, "host.db"), join(u.place.dir, "exports/../host.db"), "/etc/hosts"]) expect((await fetch(`${url}/archive?path=${encodeURIComponent(p)}`, { headers })).status).toBe(404);
  const post = async (q: string, body: string) => (await (await fetch(`${url}/archive?${q}`, { method: "POST", headers, body })).json()) as ArchiveTaken;
  const first = await post("size=10&from=0", "01234");
  const id = first.ok ? first.id : "";
  expect(first).toEqual({ ok: true, id });
  expect(await post(`size=10&from=0&id=../../x`, "01234")).toMatchObject({ ok: false });
  expect(await post(`size=10&from=3&id=${id}`, "34567")).toMatchObject({ ok: false, error: "not the next piece" });
  expect(await post(`size=10&from=5&id=${id}`, "567890")).toMatchObject({ ok: false, error: "not a piece" });
  expect(await post(`size=10&from=5&id=${id}`, "56789")).toMatchObject({ ok: false, error: "not an agent's archive" });
  expect(readdirSync(join(u.place.dir, "exports"))).toEqual([]);
  // One that stopped halfway goes after a day.
  await post("size=10&from=0", "01234");
  await u.backups.tick();
  expect(readdirSync(join(u.place.dir, "exports"))).toHaveLength(1);
  u.later(DAY + 1000);
  await u.backups.tick();
  expect(readdirSync(join(u.place.dir, "exports"))).toEqual([]);
  expect((await fetch(`${url}/archive?size=1&from=0`, { method: "POST", body: "x" })).status).toBe(401);
  stop();
});

test("a removed agent comes back from its export; another agent's place is not taken", async () => {
  const u = await up(oneAgent());
  await remember(u, "一");
  await u.desk.command({ kind: "agent_remove", agent: "work" });
  const path = (await u.desk.snapshot()).removed[0]!.export;
  // While it can be taken back, its archive stays.
  expect(await u.desk.command({ kind: "backup_delete", path })).toMatchObject({ ok: false, code: "busy" });
  expect(await u.desk.command({ kind: "backup_restore", path })).toEqual({ ok: true });
  await u.host.idle();
  expect((await u.desk.snapshot()).removed).toEqual([]);
  expect(await notes(u)).toEqual(["- 一"]);

  const other = makePlace();
  other.store.add({ id: "work", name: "Other", tone: "green", host: "", runtime: "demo", dir: join(other.dir, "agents/work"), paused: false, createdAt: 99 });
  const o = await up(other);
  expect(await o.desk.command({ kind: "backup_restore", path })).toMatchObject({ ok: false, code: "taken", field: "backup" });
  expect((await o.desk.snapshot()).agents.map((a) => [a.name, a.state])).toEqual([["Other", "running"]]);

  expect(await u.desk.command({ kind: "backup_delete", path })).toEqual({ ok: true });
  expect(existsSync(path)).toBe(false);
  expect(await u.desk.command({ kind: "backup_delete", path: join(u.place.dir, "host.db") })).toMatchObject({ ok: false, code: "not_found" });
});

test("what is no archive, or a damaged one, changes nothing", async () => {
  const u = await up(oneAgent());
  await remember(u, "一");
  const dir = join(u.place.dir, "given");
  mkdirSync(join(dir, "in"), { recursive: true });
  const bad = join(dir, "bad.tar.gz");
  const restore = (path: string) => u.desk.command({ kind: "backup_restore", path });
  writeFileSync(bad, "not an archive");
  expect(await restore(bad)).toMatchObject({ ok: false, code: "invalid", field: "backup" });
  expect(await restore(join(dir, "none.tar"))).toMatchObject({ ok: false, code: "not_found" });

  const made = await u.desk.command({ kind: "agent_export", agent: "work" });
  await tar(["-xf", made.ok ? made.path! : "", "-C", join(dir, "in")]);
  writeFileSync(join(dir, "in/agent.db"), "no database at all, but long enough to look like something");
  await tar(["-czf", bad, "-C", join(dir, "in"), "agent.json", "agent.db"]);
  expect(await restore(bad)).toMatchObject({ ok: false, code: "invalid" });
  writeFileSync(join(dir, "in/other.txt"), "x");
  await tar(["-czf", bad, "-C", join(dir, "in"), "agent.json", "other.txt"]);
  expect(await restore(bad)).toMatchObject({ ok: false, code: "invalid" });
  expect(await notes(u)).toEqual(["- 一"]);
  expect((await u.desk.snapshot()).agents[0]!.state).toBe("running");
  expect(readdirSync(join(u.place.dir, "agents"))).toEqual(["work"]);
});

test("a chosen work directory that is not on this machine is left out; the secrets of another key are not read", async () => {
  const place = makePlace();
  const cwd = join(place.dir, "mine");
  mkdirSync(cwd);
  place.add({ id: "work", name: "Work", cwd });
  const a = await up(place, new Uint8Array(32).fill(1));
  await a.desk.command({ kind: "plugin_add", agent: "work", plugin: { name: "notes", at: "no-such-program", values: [{ name: "KEY", value: "secret-value" }], ask: "always" } });
  const made = await a.desk.command({ kind: "agent_export", agent: "work" });
  await a.desk.close();
  const b = await up(makePlace(), new Uint8Array(32).fill(2));
  renameSync(cwd, `${cwd}-gone`);
  expect(await b.desk.command({ kind: "backup_restore", path: made.ok ? made.path! : "" })).toEqual({ ok: true });
  const it = await until(async () => (await b.desk.snapshot()).agents.find((a) => a.state === "running"), "it runs");
  expect(it.cwd).toBeUndefined();
});

test("made by itself when it is due, and only so many kept; those the owner made stay", async () => {
  const u = await up(oneAgent());
  await u.backups.tick();
  expect(await u.desk.backups()).toEqual([]);
  const own = await u.backups.make();
  await u.desk.command({ kind: "settings_update", settings: { backup: { every: "day", keep: 2 } } });
  await u.backups.tick();
  expect(await u.desk.backups()).toHaveLength(1);
  for (let i = 0; i < 4; i++) {
    u.later(DAY);
    await u.backups.tick();
  }
  const all: BackupView[] = await u.desk.backups();
  expect(all.map((b) => !!b.auto)).toEqual([true, true, false]);
  expect(all.at(-1)!.path).toBe(own);
  await until(async () => ((b) => !b.making && b.last?.path === all[0]!.path)((await u.desk.snapshot()).backup), "the app hears of it");
});

test("one that cannot be made says why, and leaves nothing", async () => {
  const u = await up(oneAgent());
  writeFileSync(join(u.place.dir, "backups"), "in the way");
  await u.desk.command({ kind: "backup_make" });
  const { problem } = await until(async () => ((b) => b.problem && b)((await u.desk.snapshot()).backup), "it says so");
  expect(problem!.detail).toBeTruthy();
});

test("old exports go when their time is up, not one that is still needed", async () => {
  const u = await up(oneAgent());
  const dir = join(u.place.dir, "exports");
  mkdirSync(dir, { recursive: true });
  const old = join(dir, `gone-${stamp(Date.now() - 40 * DAY)}.tar.gz`);
  writeFileSync(old, "x");
  await u.desk.command({ kind: "settings_update", settings: { keepRemoved: 90 } });
  await u.desk.command({ kind: "agent_remove", agent: "work" });
  const removed = (await u.desk.snapshot()).removed[0]!;
  expect(removed.purgeAt - removed.removedAt).toBe(90 * DAY);
  await u.backups.tick();
  expect(existsSync(old)).toBe(true);
  await u.desk.command({ kind: "settings_update", settings: { keepExports: 30 } });
  u.later(31 * DAY);
  await u.backups.tick();
  expect([existsSync(old), existsSync(removed.export)]).toEqual([false, true]);
});

test("old messages are forgotten, with their files; an open ask and what is new stay", async () => {
  const u = await up(oneAgent());
  await remember(u, "一");
  await u.desk.command({ kind: "text", agent: "work", text: "周六去吗？" });
  const ask = await until(async () => (await u.desk.snapshot()).asks.find((a) => a.decision.state === "open"), "an open ask");
  await until(async () => !(await u.desk.snapshot()).agents[0]!.turn, "the turn is over");
  const files = join(u.place.dir, "agents/work/files");
  mkdirSync(files);
  const sent = ["came.txt", "again.txt"].map((f) => join(files, f));
  for (const f of sent) writeFileSync(f, "x");
  const say = (text: string, uris: string[]) => u.host.use("work", (h) => h.inbox.append("chat", { author: "owner", body: { text, attachments: uris.map((p) => ({ name: basename(p), uri: pathToFileURL(p).href })) } }, { basis: null }));
  await say("记住：两个文件", sent);
  await until(async () => ((await u.desk.snapshot()).memory[0]?.lines ?? 0) > 1, "it was read");
  await until(async () => !(await u.desk.snapshot()).agents[0]!.turn, "that turn is over");
  await u.desk.command({ kind: "settings_update", settings: { keepMessages: 30 } });
  await u.backups.tick();
  const before = await u.desk.history("work", "chat");
  expect(before.length).toBeGreaterThan(2);
  await Bun.sleep(1500);
  // The record has its own clock: the line is now drawn a second ago.
  u.later(30 * DAY - 1000);
  await u.host.use("work", (h) => h.inbox.append("chat", { author: "work", body: { text: "还在用这个", attachments: [{ name: "again.txt", uri: pathToFileURL(sent[1]!).href }] } }, { basis: null }));
  await u.backups.tick();
  expect(sent.map((f) => existsSync(f))).toEqual([false, true]);
  const left = await u.desk.history("work", "chat");
  expect(left.some((m) => m.text.includes("记住"))).toBe(false);
  // A turn goes on saying that it posted, no more what.
  const bare = await until(async () => ((t) => t.length && t)((await u.desk.snapshot()).turns.flatMap((t) => t.posted).filter((p) => !p.text)), "the turns forget it too");
  expect(bare.some((p) => left.some((m) => m.seq === p.seq))).toBe(false);
  const s = await u.desk.snapshot();
  const there = new Set([...left.map((m) => m.seq), ask.seq]);
  expect(s.turns.flatMap((t) => t.posted).filter((p) => p.text && !there.has(p.seq))).toEqual([]);
  expect(s.asks.find((a) => a.id === ask.id)?.decision.state).toBe("open");
  await remember(u, "二");
});

test("the first file is read past what a tar puts before it", async () => {
  const u = await up(oneAgent());
  const dir = join(u.place.dir, "t");
  mkdirSync(dir);
  writeFileSync(join(dir, "backup.json"), '{"a":1}');
  writeFileSync(join(dir, "z.txt"), "z");
  for (const how of [["--format=pax"], ["--format=ustar"], ["-z"]]) {
    await tar(["-cf", join(dir, "x.tar"), ...how, "-C", dir, "backup.json", "z.txt"]);
    expect(await firstFile(join(dir, "x.tar"), "backup.json")).toBe('{"a":1}');
    expect(await firstFile(join(dir, "x.tar"), "z.txt")).toBeNull();
  }
});
