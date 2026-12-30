import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { AuthStatus, InstallationSnapshot, Runtime } from "@botiverse/oar";
import type { RuntimeView } from "../../protocol/src/index.ts";
import { demoRuntime, demoTools } from "../src/demo.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import type { Host } from "../src/host.ts";
import { createRuntimes, type Runtimes, versionOf } from "../src/runtimes.ts";
import { serveDesk } from "../src/server.ts";
import { makePlace, type Place, until } from "./place.ts";

/** A runtime that runs like the demo's, whose program and account the test moves. */
function fake(over: Partial<Runtime> = {}) {
  const at = { found: { kind: "not_found" } as InstallationSnapshot, auth: { kind: "logged_out", source: "test" } as AuthStatus, probes: 0 };
  const runtime = {
    ...demoRuntime(() => null, 30),
    id: "tool",
    brand: { name: "Tool" },
    installation: async () => {
      at.probes++;
      return at.found;
    },
    authStatus: async () => at.auth,
    ...over,
  } as unknown as Runtime;
  return { at, runtime };
}
const program = (version = "tool 1.2.0"): InstallationSnapshot => ({ kind: "available", via: "executable", command: "/bin/tool", version });

let place: Place;
let host: Host;
let desk: Desk;
let runtimes: Runtimes;

const start = (runtime: Runtime) => {
  host = place.host({ runtime: () => ({ runtime, extra: demoTools() }) });
  runtimes = createRuntimes({ list: [runtime], onFixed: (id) => void host.retry(id) });
  desk = createDesk({ host, runtimes, settleMs: 5, tickMs: 100 });
};
const view = async (): Promise<RuntimeView> => (await desk.snapshot()).runtimes[0]!;
const when = (f: (v: RuntimeView) => unknown, what: string) => until(async () => ((v) => (f(v) ? v : null))(await view()), what);

beforeEach(() => {
  place = makePlace();
});
afterEach(async () => {
  await desk?.close();
  place.gone();
});

test("a version is read out of what a program says", () => {
  expect(versionOf("2.1.296 (Claude Code)")).toBe("2.1.296");
  expect(versionOf("codex-cli 0.162.1")).toBe("0.162.1");
  expect(versionOf("nightly")).toBe("nightly");
});

describe("what is there", () => {
  test("installed, signed in as whom, newer, and what can be done", async () => {
    const { at, runtime } = fake({
      login: async () => ({ kind: "cancelled" }),
      logout: async () => ({ kind: "logged_out" }),
      upgrade: async () => ({ kind: "current", version: "1.2.0" }) as never,
      checkUpdate: async () => ({ kind: "ok", installed: "1.2.0", latest: "1.3.0", updateAvailable: true, source: "test" }),
    });
    start(runtime);
    expect(await view()).toMatchObject({ id: "tool", name: "Tool", install: null, can: { install: false, login: false, logout: false, upgrade: false } });
    at.found = program();
    at.auth = { kind: "logged_in", source: "test", account: { email: "someone@example.com", plan: "max" } };
    expect(await desk.command({ kind: "runtime_check" })).toEqual({ ok: true });
    expect(await when((v) => v.update, "an update")).toMatchObject({
      install: { state: "available", version: "1.2.0" },
      auth: { state: "logged_in", email: "someone@example.com", plan: "max" },
      can: { install: false, login: true, logout: true, upgrade: true },
      update: { installed: "1.2.0", latest: "1.3.0" },
    });
  });

  test("a version too old to run says why, and can only be upgraded", async () => {
    const { at, runtime } = fake({
      login: async () => ({ kind: "cancelled" }),
      upgrade: async () => {
        at.found = program("tool 2.0.0");
        return { kind: "upgraded", from: "1.0.0", to: "tool 2.0.0" } as never;
      },
    });
    at.found = { kind: "unsupported", code: "version_unsupported", via: "executable", command: "/bin/tool", reason: "needs 2", installedVersion: "1.0.0", requiredVersion: "2.0.0" };
    start(runtime);
    await runtimes.check();
    const old = await when((v) => v.install, "looked at");
    expect(old.install).toEqual({ state: "unsupported", reason: "needs 2", installed: "1.0.0", required: "2.0.0" });
    expect(old.can).toEqual({ install: false, login: false, logout: false, upgrade: true });
    expect(await desk.command({ kind: "runtime_login", runtime: "tool" })).toMatchObject({ ok: false, code: "unsupported" });
    expect(await desk.command({ kind: "runtime_upgrade", runtime: "tool" })).toEqual({ ok: true });
    expect(await when((v) => v.job?.state === "done", "upgraded")).toMatchObject({ install: { state: "available", version: "2.0.0" }, job: { kind: "upgrade", version: "2.0.0" } });
  });

  test("a probe that throws is a runtime that cannot be used, not a daemon that stops", async () => {
    const { runtime } = fake({
      installation: async () => {
        throw new Error("boom");
      },
    });
    start(runtime);
    await runtimes.check();
    expect((await when((v) => v.install, "looked at")).install).toEqual({ state: "unsupported", reason: "boom" });
  });

  test("a runtime nobody knows is refused", async () => {
    start(fake().runtime);
    expect(await desk.command({ kind: "runtime_install", runtime: "nope" })).toMatchObject({ ok: false, code: "not_found" });
  });
});

describe("installing", () => {
  test("shows its steps, one thing at a time, and starts the agent that waited", async () => {
    let finish = () => {};
    const { at, runtime } = fake({
      install: async (o) => {
        o?.onProgress?.({ stageIndex: 0, totalStages: 2, phase: "progress", completed: 30, total: 100, unit: "percent", step: { command: ["get"], display: "get tool", label: "Download" } });
        await new Promise<void>((r) => (finish = r));
        at.found = program();
        at.auth = { kind: "logged_in", source: "test" };
        return { kind: "installed", installation: at.found as never, output: "" };
      },
    });
    place.add({ id: "work", name: "Work", runtime: "tool" });
    start(runtime);
    await until(async () => (await desk.snapshot()).agents[0]?.problem?.kind === "runtime_missing", "it cannot run");
    expect(host.waitingFor()).toEqual(["tool"]);
    await runtimes.check();
    expect((await when((v) => v.install, "looked at")).can.install).toBe(true);

    expect(await desk.command({ kind: "runtime_install", runtime: "tool" })).toEqual({ ok: true });
    expect((await when((v) => v.job?.step, "a step")).job).toMatchObject({ kind: "install", state: "running", step: { index: 0, of: 2, label: "Download", done: 30, total: 100 } });
    expect(await desk.command({ kind: "runtime_install", runtime: "tool" })).toMatchObject({ ok: false, code: "busy" });
    finish();
    expect(await when((v) => v.job?.state === "done", "installed")).toMatchObject({ install: { state: "available", version: "1.2.0" } });
    await until(async () => (await desk.snapshot()).agents[0]?.state === "running", "the agent runs");
    expect(host.waitingFor()).toEqual([]);
  });

  test("one that failed keeps the reason and the last lines, without colours", async () => {
    const { runtime } = fake({ install: async () => ({ kind: "failed", reason: "download_failed", exitCode: 1, output: "a\nb\nc\nd\n\u001b[31mno network\u001b[0m\n" }) });
    start(runtime);
    await desk.command({ kind: "runtime_install", runtime: "tool" });
    expect((await when((v) => v.job?.state === "failed", "failed")).job).toMatchObject({ reason: "download_failed", detail: "b\nc\nd\nno network" });
  });

  test("the plan is shown before anything runs, and why there is none", async () => {
    const { runtime } = fake({
      installLines: [{ line: "v1", description: "One" }],
      installPlan: async (o) =>
        o?.line ? { kind: "plan", network: true, privileges: false, source: "https://example.com", steps: [{ command: ["sh"], display: "curl … | sh" }] } : { kind: "unsupported", reason: "line_required" },
    });
    start(runtime);
    const served = serveDesk(desk, runtimes, { port: 0, token: "t" });
    const get = async (path: string) => (await fetch(`${served.url}${path}`, { headers: { authorization: "Bearer t" } })).json();
    try {
      expect(await get("/install-plan?runtime=tool")).toEqual({ ok: false, reason: "line_required" });
      expect(await get("/install-plan?runtime=tool&line=v1")).toEqual({ ok: true, steps: ["curl … | sh"], source: "https://example.com" });
      expect((await fetch(`${served.url}/install-plan?runtime=nope`, { headers: { authorization: "Bearer t" } })).status).toBe(404);
      expect((await view()).lines).toEqual([{ line: "v1", description: "One" }]);
    } finally {
      served.stop();
    }
  });
});

describe("signing in", () => {
  test("gives the page and the code, asks for what it needs, and keeps none of it", async () => {
    let got = "";
    const { at, runtime } = fake({
      login: async (_i, on, o) => {
        expect(o?.openBrowser).toBe(false);
        on.onEvent({ kind: "device_code", userCode: "ABCD-1234", verificationUri: "https://example.com/device" } as never);
        got = await on.prompt({ kind: "secret", message: "Paste the key" } as never);
        at.auth = { kind: "logged_in", source: "test" };
        return { kind: "logged_in" };
      },
    });
    at.found = program();
    start(runtime);
    await runtimes.check();
    expect(await desk.command({ kind: "runtime_login", runtime: "tool" })).toEqual({ ok: true });
    const { job } = await when((v) => v.job?.ask, "it asks");
    expect(job).toMatchObject({ url: "https://example.com/device", code: "ABCD-1234", ask: { kind: "secret", message: "Paste the key" } });
    expect(await desk.command({ kind: "runtime_reply", runtime: "tool", ask: job!.ask!.id + 1, text: "x" })).toMatchObject({ ok: false, code: "settled" });
    expect(await desk.command({ kind: "runtime_reply", runtime: "tool", ask: job!.ask!.id, text: " s3cret \n" })).toEqual({ ok: true });
    const done = await when((v) => v.job?.state === "done", "signed in");
    expect(got).toBe("s3cret");
    expect(done.auth).toEqual({ state: "logged_in" });
    expect(JSON.stringify(await desk.snapshot())).not.toContain("s3cret");
    // The page and the code are of no use once it is over.
    expect(done.job).not.toHaveProperty("url");
  });

  test("can be stopped while it waits", async () => {
    const { at, runtime } = fake({
      login: async (_i, on) => {
        await on.prompt({ kind: "text", message: "Name" } as never).catch(() => undefined);
        return on.signal?.aborted ? { kind: "cancelled" } : { kind: "failed", reason: "rejected" };
      },
    });
    at.found = program();
    start(runtime);
    await runtimes.check();
    expect(await desk.command({ kind: "runtime_cancel", runtime: "tool" })).toMatchObject({ ok: false, code: "settled" });
    await desk.command({ kind: "runtime_login", runtime: "tool" });
    await when((v) => v.job?.ask, "it asks");
    expect(await desk.command({ kind: "runtime_cancel", runtime: "tool" })).toEqual({ ok: true });
    expect((await when((v) => v.job?.state !== "running", "over")).job).toMatchObject({ state: "cancelled" });
  });
});

test("one that cannot say whether it is signed in is asked for its models", async () => {
  let got: unknown = { kind: "unauthenticated", detail: "no key" };
  const { runtime } = fake({ authStatus: undefined, installation: undefined, listModels: async () => got as never });
  place.add({ id: "work", name: "Work", runtime: "tool" });
  start(runtime);
  await runtimes.check();
  expect(await when((v) => v.auth, "asked")).toMatchObject({ install: { state: "available", bundled: true }, auth: { state: "logged_out", detail: "no key" } });
  await until(async () => (await desk.snapshot()).agents[0]?.problem?.kind === "not_logged_in", "its agent cannot run");
  got = { kind: "ok", models: [{ id: "big" }] };
  await runtimes.check();
  await when((v) => !v.auth, "nothing to say");
  await host.retry("tool");
  await until(async () => (await desk.snapshot()).agents[0]?.state === "running", "it runs");
});

test("a model says the levels of thinking and the service tiers it takes, and which it uses by itself", async () => {
  const { at, runtime } = fake({
    listModels: async () =>
      ({
        kind: "ok",
        models: [
          { id: "big", effortLevels: ["low", "medium", "high"], effortDetails: [{ id: "low", displayName: "Low", description: "quick" }], defaultEffort: "medium", serviceTiers: ["default", "priority"], serviceTierDetails: [{ id: "priority", displayName: "Fast" }], defaultServiceTier: "default" },
          { id: "small", effortLevels: [], serviceTiers: [] },
        ],
      }) as never,
  });
  start(runtime);
  at.found = program();
  expect(await runtimes.models("tool")).toEqual({
    ok: true,
    models: [{ id: "big", efforts: [{ id: "low", name: "Low" }, { id: "medium" }, { id: "high" }], effort: "medium", tiers: [{ id: "priority", name: "Fast" }] }, { id: "small" }],
  });
});

test("models are asked once for a while; a failure is asked again", async () => {
  let asked = 0;
  const { at, runtime } = fake({
    listModels: async () => {
      asked++;
      return asked === 1
        ? { kind: "unauthenticated" }
        : ({ kind: "ok", models: [{ id: "big", displayName: "Big", default: true }, { id: "old", disabled: { reason: "retired" } }] } as never);
    },
  });
  start(runtime);
  expect(await runtimes.models("tool")).toEqual({ ok: false, reason: "unavailable" });
  at.found = program();
  expect(await runtimes.models("tool")).toEqual({ ok: false, reason: "logged_out" });
  expect(await runtimes.models("tool")).toEqual({ ok: true, models: [{ id: "big", name: "Big", default: true }, { id: "old", disabled: "retired" }] });
  await runtimes.models("tool");
  expect(asked).toBe(2);
});
