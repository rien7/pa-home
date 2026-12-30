// Plugins from directories: a synthetic one is installed, given to an agent,
// looked at, signed in to and asked things, over the daemon's own API.

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scriptedRuntime } from "@botiverse/oar/testing";
import type { Command, FetchAsk, PackageUse, PartState, PartView, Snapshot, TrustView } from "../../protocol/src/index.ts";
import type { HostedAgent } from "../src/agent.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { sealingKey } from "../src/home.ts";
import type { Host } from "../src/host.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { serveDesk, SIGNED_IN } from "../src/server.ts";
import { commandServer, fakeMcp } from "./mcp.ts";
import { makePlace, type Place, until } from "./place.ts";

let place: Place;
let host: Host;
let desk: Desk;
let mcp: ReturnType<typeof fakeMcp>;
let served: ReturnType<typeof serveDesk>;
let given: string[][] = [];
const TOKEN = "t".repeat(32);

const start = () => {
  host = place.host({
    runtime: () => ({ runtime: scriptedRuntime({ id: "demo", model: "quiet", turn: (t) => t.say("ok") }) }),
    serve: async ({ tools }) => {
      given.push(tools.map((t) => t.name));
      return { server: { name: "agent", type: "http", url: "http://127.0.0.1:1/mcp" }, setTools: (t) => void given.push(t.map((x) => x.name)), close: async () => {} };
    },
    key: sealingKey(place.dir),
    tryMs: 700,
  });
  const runtimes = createRuntimes({ list: [] });
  desk = createDesk({ host, runtimes, settleMs: 5, tickMs: 50, callback: () => `${served.url}${SIGNED_IN}` });
  served = serveDesk(desk, runtimes, { port: 0, token: TOKEN });
};
const stop = async () => {
  served.stop();
  await desk.close();
};
const send = (c: Command) => desk.command(c);
const see = <T>(f: (s: Snapshot) => T | false | null | undefined, what: string) => until(async () => f(await desk.snapshot()), what);
const part = (s: Snapshot, id: string, agent = "work"): PartView | undefined => s.parts.find((p) => p.agent === agent && p.id === id);
const is = (id: string, state: PartState) => see((s) => s.agents[0]?.state === "running" && part(s, id)?.state === state && part(s, id), `${id} is ${state}`);
const use = async (agent = "work"): Promise<PackageUse | undefined> => (await desk.snapshot()).uses.find((u) => u.agent === agent);
const set = (more: Partial<Extract<Command, { kind: "package_set" }>> = {}) => send({ kind: "package_set", agent: "work", package: "field-notes", ...more });
const hosted = () => host.agents()[0]!.hosted as HostedAgent;

/** A plugin directory with a bit of everything. */
const plugin = (over: Record<string, unknown> = {}, servers: Record<string, unknown> | null = {}, name = "a plugin"): string => {
  const dir = join(place.dir, name);
  mkdirSync(join(dir, "skills", "sorting"), { recursive: true });
  writeFileSync(join(dir, "plugin.json"), JSON.stringify({ name: "field-notes", version: "1.2.0", description: "Notes from the field", ...over }));
  writeFileSync(join(dir, "skills", "sorting", "SKILL.md"), "---\nname: sorting\ndescription: Sort the notes by place\n---\nSort them.\n");
  writeFileSync(join(dir, "INSTRUCTIONS.md"), "Notes are lines.");
  if (servers) writeFileSync(join(dir, "mcp.json"), JSON.stringify({ mcpServers: servers }));
  return dir;
};
const web = () => ({ type: "http", url: mcp.url, headers: { "X-Key": "${FIELD_KEY}" } });
const local = (dir: string, how: string[] = []) => {
  mkdirSync(dir, { recursive: true });
  commandServer(dir);
  return { command: process.execPath, args: ["${PLUGIN_ROOT}/server with space.ts", ...how], env: { KEY: "${LEDGER_KEY:-none}", STORE: "${PLUGIN_DATA}" } };
};
const install = async (dir: string) => {
  expect(await send({ kind: "package_install", path: dir })).toEqual({ ok: true, package: "field-notes" });
};

const ask = async (a: FetchAsk, { part = "server:web", agent = "work", token = TOKEN } = {}) => {
  const res = await fetch(`${served.url}/plugins/${agent}/field-notes/${encodeURIComponent(part)}/fetch`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(a) });
  const status = res.headers.get("x-plugin-status");
  return { ok: res.status, status: status && Number(status), headers: JSON.parse(decodeURIComponent(res.headers.get("x-plugin-headers") ?? "{}")) as Record<string, string>, body: (await res.json().catch(() => null)) as any };
};
const trust = async (name: string): Promise<TrustView> => (await fetch(`${served.url}/trust?agent=work&package=field-notes&name=${name}`, { headers: { authorization: `Bearer ${TOKEN}` } })).json() as Promise<TrustView>;

beforeEach(async () => {
  given = [];
  place = makePlace();
  mcp = fakeMcp();
  place.add({ id: "work", name: "Work" });
  start();
  await see((s) => s.agents[0]?.state === "running", "it runs");
});
afterEach(async () => {
  await stop();
  mcp.close();
  place.gone();
});

describe("installing", () => {
  test("copies the directory, and says what is in it before any agent has it", async () => {
    const dir = plugin({ hooks: {} }, { web: web(), odd: { type: "sse", url: "http://localhost/x" } });
    symlinkSync(join(dir, "INSTRUCTIONS.md"), join(dir, "skills", "README.md"));
    await install(dir);
    const [p] = (await desk.snapshot()).packages;
    expect(p).toMatchObject({
      name: "field-notes",
      version: "1.2.0",
      description: "Notes from the field",
      from: dir,
      servers: [{ name: "web", kind: "url", at: mcp.url }],
      skills: ["sorting"],
      instructions: true,
      needs: ["FIELD_KEY"],
    });
    expect(p!.problems.map((x) => [x.id, x.state, x.reason])).toEqual([["server:odd", "failed", "transport_unsupported"], ["hooks", "unsupported", "unsupported"]]);
    expect(JSON.stringify(p!.problems)).not.toContain(".new");
    // A copy: what becomes of the directory is nothing to it.
    writeFileSync(join(dir, "INSTRUCTIONS.md"), "Other");
    expect(readFileSync(join(place.dir, "plugins", "field-notes", "INSTRUCTIONS.md"), "utf8")).toBe("Notes are lines.");
    expect(readFileSync(join(place.dir, "plugins", "field-notes", "skills", "README.md"), "utf8")).toBe("Notes are lines.");
    expect((await desk.snapshot()).uses).toEqual([]);
  });

  test("refuses what is no plugin, leads outside, or is called as a part of the daemon's own", async () => {
    const no = async (dir: string) => ((await send({ kind: "package_install", path: dir })) as { code?: string }).code;
    expect(await no(join(place.dir, "nowhere"))).toBe("not_found");
    expect(await no("")).toBe("not_found");
    mkdirSync(join(place.dir, "empty"));
    expect(await no(join(place.dir, "empty"))).toBe("no_manifest");
    expect(await no(plugin({ name: "Field Notes" }, null, "b"))).toBe("bad_name");
    expect(await no(plugin({ name: "memory" }, null, "c"))).toBe("reserved");
    const out = plugin({}, null, "d");
    symlinkSync("/etc", join(out, "etc"));
    expect(await no(out)).toBe("leads_outside");
    expect((await desk.snapshot()).packages).toEqual([]);
    expect(existsSync(join(place.dir, "plugins", "field-notes"))).toBe(false);
  });

  test("again replaces it, and the agents that have it start with the new one", async () => {
    await install(plugin({}, null));
    await set();
    await is("skill:sorting", "ready");
    plugin({ version: "1.3.0" }, { web: { type: "http", url: mcp.url } });
    await install(join(place.dir, "a plugin"));
    expect(await is("server:web", "ready")).toMatchObject({ tools: 2, fetchable: true });
    expect((await desk.actions()).map((a) => a.did)).toMatchObject([{ kind: "package_install", package: "field-notes", version: "1.3.0", was: "1.2.0" }, { kind: "package_set", on: true }, { kind: "package_install", version: "1.2.0" }]);
  });
});

describe("an agent that is given one", () => {
  test("has its skills, instructions and tools once it has the values; the daemon's own environment is no value", async () => {
    process.env.FIELD_KEY = "from-the-daemon";
    try {
      await install(plugin({}, { web: web() }));
      await set();
      expect(await is("server:web", "needs_setup")).toMatchObject({ plugin: "field-notes", missing: ["FIELD_KEY"] });
    } finally {
      delete process.env.FIELD_KEY;
    }
    expect(await set({ values: [{ name: "FIELD_KEY", value: "synthetic-secret" }] })).toEqual({ ok: true });
    await is("server:web", "ready");
    await is("instructions", "ready");
    await until(() => given.some((t) => t.includes("domain_open")), "its tools");
    // Found by the plugin's name, with what it says of itself; no session carries them.
    expect(given.flat().filter((t) => t.startsWith("field-notes-"))).toEqual([]);
    expect(hosted().kit.domains().filter((d) => d.name !== "todo" && d.name !== "rules" && d.name !== "attention")).toEqual([{ name: "field-notes", about: "Notes from the field", tools: 2, mounts: ["home"] }]);
    expect(JSON.stringify(await desk.snapshot())).not.toContain("synthetic-secret");
    expect(readFileSync(join(place.dir, "agents", "work", "agent.db")).includes("synthetic-secret")).toBe(false);
    expect(await use()).toEqual({ agent: "work", package: "field-notes", on: true, ask: "writes", mounts: [{ project: "home:work", private: false }], values: ["FIELD_KEY"] });
    // Its workers have it as well.
    await hosted().kit.call("task_start", { title: "a", brief: "b" }).catch(() => undefined);
    // Off, it keeps what it was given.
    await set({ on: false });
    await see((s) => s.agents[0]?.state === "running" && !s.parts.length, "without it");
    await set({ on: true });
    await is("server:web", "idle");
    const [last] = await desk.actions();
    expect(last).toMatchObject({ did: { kind: "package_set", on: true }, undo: true });
    expect(await send({ kind: "action_undo", id: last!.id })).toEqual({ ok: true });
    expect(await use()).toMatchObject({ on: false });
  });

  test("runs nothing on this machine before the owner looked at it, and nothing else after", async () => {
    const dir = join(place.dir, "a plugin");
    await install(plugin({}, { ledger: local(dir) }));
    await set({ values: [{ name: "LEDGER_KEY", value: "synthetic-key" }] });
    expect(await is("server:ledger", "needs_approval")).toMatchObject({ trustable: true });
    const seen = await trust("ledger");
    expect(seen).toMatchObject({ command: process.execPath, cwd: join(place.dir, "plugins", "field-notes"), env: ["KEY", "STORE"], files: ["server with space.ts"] });
    expect(JSON.stringify(seen)).not.toContain("synthetic-key");
    expect(await send({ kind: "package_trust", agent: "work", package: "field-notes", name: "ledger", hash: "another" })).toMatchObject({ ok: false, code: "changed" });
    expect(await send({ kind: "package_trust", agent: "work", package: "field-notes", name: "ledger", hash: seen.hash })).toEqual({ ok: true });
    expect(await is("server:ledger", "ready")).toMatchObject({ tools: 2 });
    expect(existsSync(join(place.dir, "agents", "work", "packages", "field-notes"))).toBe(true);
    // Kept over a restart; not over another version of what is run.
    await stop();
    start();
    await is("server:ledger", "idle");
    writeFileSync(join(dir, "server with space.ts"), `${readFileSync(join(dir, "server with space.ts"), "utf8")}\n// changed`);
    await install(dir);
    await is("server:ledger", "needs_approval");
    await send({ kind: "package_trust", agent: "work", package: "field-notes", name: "ledger", hash: (await trust("ledger")).hash });
    await is("server:ledger", "idle");
    await send({ kind: "package_untrust", agent: "work", package: "field-notes", name: "ledger" });
    await is("server:ledger", "needs_approval");
  });

  test("one that does not answer does not hold the agent up, and is had once it does", async () => {
    let answers = false;
    const slow = Bun.serve({ port: 0, fetch: async (req) => (await until(() => answers, "let go", 5000), fetch(mcp.url, { method: req.method, headers: { "content-type": "application/json" }, body: await req.text() })) });
    await install(plugin({}, { web: { type: "http", url: `http://localhost:${slow.port}/mcp` } }));
    await set();
    await see((s) => s.agents[0]?.state === "running" && part(s, "server:web")?.state === "starting", "it runs without");
    answers = true;
    await is("server:web", "idle");
    await until(() => hosted().kit.domains().find((d) => d.name === "field-notes")?.tools === 2, "its tools");
    slow.stop(true);
  });

  test("is not given one whose tools would be called as those it has", async () => {
    await install(plugin({}, null));
    await send({ kind: "plugin_add", agent: "work", plugin: { name: "field", at: mcp.url, values: [], ask: "never" } });
    expect(await set()).toMatchObject({ ok: false, code: "taken" });
    await send({ kind: "plugin_remove", agent: "work", name: "field" });
    await until(async () => (await set()).ok, "it is given");
    await is("skill:sorting", "ready");
    expect(await send({ kind: "plugin_add", agent: "work", plugin: { name: "field", at: mcp.url, values: [], ask: "never" } })).toMatchObject({ ok: false, code: "taken", field: "name" });
  });

  test("goes without it when it is removed, and nothing it was given stays", async () => {
    await install(plugin({}, { web: web() }));
    await set({ values: [{ name: "FIELD_KEY", value: "synthetic-secret" }] });
    await is("server:web", "ready");
    expect(await send({ kind: "package_remove", package: "field-notes" })).toEqual({ ok: true });
    const s = await see((s) => s.agents[0]?.state === "running" && !s.uses.length && s, "it is gone");
    expect(s).toMatchObject({ packages: [], parts: [] });
    expect(existsSync(join(place.dir, "plugins", "field-notes"))).toBe(false);
    expect(existsSync(join(place.dir, "agents", "work", "packages", "field-notes"))).toBe(true);
    await install(join(place.dir, "a plugin"));
    await set();
    await is("server:web", "needs_setup");
  });

  test("what it keeps for the agent goes with the agent, and back", async () => {
    await install(plugin({}, null));
    await set();
    await is("skill:sorting", "ready");
    const kept = join(place.dir, "agents", "work", "packages", "field-notes", "store.txt");
    writeFileSync(kept, "one");
    const { path } = (await send({ kind: "agent_export", agent: "work" })) as { path: string };
    writeFileSync(kept, "two");
    expect(await send({ kind: "backup_restore", path })).toEqual({ ok: true });
    expect(readFileSync(kept, "utf8")).toBe("one");
  });

  test("hands it to a copy, without its values", async () => {
    await install(plugin({}, { web: web() }));
    await set({ ask: "always", values: [{ name: "FIELD_KEY", value: "synthetic-secret" }] });
    await is("server:web", "ready");
    const made = await send({ kind: "agent_create", spec: { name: "Copy", tone: "blue", host: "", runtime: "demo" }, from: { agent: "work", plugins: true } });
    const id = (made as { agent: string }).agent;
    await see((s) => part(s, "server:web", id)?.state === "needs_setup", "it wants its own");
    expect(await use(id)).toMatchObject({ on: true, ask: "always", values: [] });
  });
});

describe("the app asks its server things", () => {
  test("with the headers and sign-in of the owner, which are not told", async () => {
    mcp.state.wantsLogin = true;
    await install(plugin({}, { web: web() }));
    await set({ values: [{ name: "FIELD_KEY", value: "synthetic-secret" }] });
    expect(await is("server:web", "needs_login")).toMatchObject({ login: "none", fetchable: true });
    expect(await ask({ url: "/api/lines" })).toMatchObject({ ok: 409, status: null, body: { reason: "needs_login" } });

    const begun = (await send({ kind: "plugin_login", agent: "work", package: "field-notes", name: "web", say: { done: "done", failed: "failed" } })) as { ok: true; open: string };
    const at = new URL(begun.open);
    expect(at.searchParams.get("redirect_uri")).toBe(`${served.url}${SIGNED_IN}`);
    await see((s) => part(s, "server:web")?.signIn?.url === begun.open, "it is under way");
    const back = await fetch(`${served.url}${SIGNED_IN}?state=${at.searchParams.get("state")}&code=good&iss=${encodeURIComponent(new URL(mcp.url).origin)}`);
    expect([back.status, (await back.text()).includes("done")]).toEqual([200, true]);
    expect(await is("server:web", "ready")).toMatchObject({ login: "done", tools: 2 });

    const r = await ask({ url: "/api/lines?at=here", method: "POST", headers: { "content-type": "text/plain", cookie: "a=b", authorization: "Bearer mine" }, body: "one more" });
    expect(r).toEqual({ ok: 200, status: 200, headers: expect.objectContaining({ etag: "v1" }), body: { lines: ["a"] } });
    expect(mcp.state.asked.at(-1)).toEqual({ path: "/api/lines?at=here", method: "POST", key: "synthetic-secret", cookie: null, signedIn: true, body: "one more" });
    expect(Object.keys(r.headers)).not.toContain("set-cookie");
    // Its own failures and redirects are its answers.
    expect(await ask({ url: "/api/missing" })).toMatchObject({ ok: 200, status: 404 });
    expect(await ask({ url: "/api/away" })).toMatchObject({ ok: 200, status: 302, headers: { location: "https://example.com/" } });
    expect(await ask({ url: "https://example.com/" })).toMatchObject({ ok: 403, body: { reason: "elsewhere" } });

    await send({ kind: "plugin_logout", agent: "work", package: "field-notes", name: "web" });
    expect(await is("server:web", "needs_login")).toMatchObject({ login: "none" });
    expect((await desk.actions()).map((a) => a.did.kind)).toEqual(["plugin_logout", "plugin_login", "package_set", "package_install"]);
  });

  test("and only what there is, with the token", async () => {
    await install(plugin({}, { web: { type: "http", url: mcp.url } }));
    await set();
    await is("server:web", "ready");
    expect((await ask({ url: "/api/lines" }, { token: "x".repeat(32) })).ok).toBe(401);
    expect(await ask({ url: "/api/lines" }, { part: "server:other" })).toMatchObject({ ok: 404, body: { reason: "not_found" } });
    expect(await ask({ url: "/api/lines" }, { agent: "nobody" })).toMatchObject({ ok: 404 });
    expect(await ask({ url: "/api/lines", method: "CONNECT" })).toMatchObject({ ok: 400, body: { reason: "invalid" } });
    await send({ kind: "agent_pause", agent: "work" });
    expect(await ask({ url: "/api/lines" })).toMatchObject({ ok: 409, body: { reason: "not_running" } });
    expect(mcp.state.asked).toEqual([]);
  });

  test("the options of a setting are asked for on the local API, with what was picked", async () => {
    await install(plugin({ settings: [{ name: "MODE", kind: "choice", options: [{ value: "a", label: "A" }] }] }, null));
    await set();
    await see((s) => s.agents[0]?.state === "running" && !!host.agents()[0]?.hosted?.packages.has("field-notes"), "it has it");
    const options = async (query: string) => (await fetch(`${served.url}/options?agent=work&package=field-notes&${query}`, { headers: { authorization: `Bearer ${TOKEN}` } })).json();
    // Its options are its plugin.json's, not its code's.
    expect(await options(`setting=MODE&values=${encodeURIComponent(JSON.stringify({ MODE: "a" }))}`)).toMatchObject({ problem: "not_found" });
    expect(await options("setting=MODE&values=not-json")).toMatchObject({ problem: "not_found" });
    expect((await fetch(`${served.url}/options?agent=work&package=field-notes&setting=MODE`)).status).toBe(401);
  });
});
