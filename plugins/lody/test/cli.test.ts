import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findLody, jsonIn, LodyError, lodyCli } from "../daemon/cli.ts";

// A `lody` of its own: a script that answers as the CLI does.
const dir = mkdtempSync(join(tmpdir(), "lody-cli-"));
const bin = join(dir, "lody");
writeFileSync(
  bin,
  `#!/bin/sh
case "$1" in
  ok) echo "[ws] Remote Streams transport attached"; printf '{"ok":true,"said":"%s","session":"%s"}\\n' "$(cat)" "$LODY_SESSION_ID" ;;
  refused) echo '{"ok":false,"error":"Session not found"}'; exit 1 ;;
  crash) echo "(node:1) DeprecationWarning: old" >&2; echo "boom happened" >&2; exit 3 ;;
  follow) echo '{"type":"ready","version":1}'; echo 'noise'; echo '{"type":"turn.finished","outcome":"completed"}'; echo 'gone' >&2; exit 2 ;;
  forever) echo '{"type":"ready"}'; exec sleep 30 ;;
  observe) echo "error: unrecognized subcommand 'observe'" >&2; exit 2 ;;
esac
`,
);
chmodSync(bin, 0o755);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("lody's CLI", () => {
  const lody = lodyCli({ bin, env: { HOME: dir, PATH: process.env.PATH, LODY_SESSION_ID: "theirs" } });

  test("its JSON, past what else it writes, with stdin given and none of Lody's session", async () => {
    expect(await lody.json(["ok"], { input: "the task" })).toEqual({ ok: true, said: "the task", session: "" });
  });

  test("its errors: its own, or the end of what it wrote on stderr", async () => {
    await expect(lody.json(["refused"])).rejects.toThrow("Session not found");
    const e = await lody.json(["crash"]).catch((x) => x);
    expect(e).toBeInstanceOf(LodyError);
    expect(e.message).toBe("boom happened");
    expect(e.code).toBe(3);
  });

  test("no lody here", async () => {
    const none = lodyCli({ bin: join(dir, "missing"), env: {} });
    const e = await none.json(["ok"]).catch((x) => x);
    expect(e.message).toContain("is not found on this computer");
    expect(e.code).toBe(null);
  });

  test("lines, until it ends", async () => {
    const got: unknown[] = [];
    const r = await lody.lines(["follow"], (v) => got.push(v.type), new AbortController().signal);
    expect(got).toEqual(["ready", "turn.finished"]);
    expect(r).toEqual({ code: 2, error: "gone" });
  });

  test("lines, until it is stopped", async () => {
    const stop = new AbortController();
    const got: unknown[] = [];
    const ended = lody.lines(["forever"], (v) => got.push(v.type), stop.signal);
    while (!got.length) await Bun.sleep(5);
    stop.abort();
    const r = await ended;
    expect(r.code === null || r.code !== 0).toBe(true);
  });

  test("JSON after other lines", () => {
    expect(jsonIn('[ws] attached\n{"ok":true,\n"a":1}\n')).toEqual({ ok: true, a: 1 });
    expect(jsonIn('[w1] Remote Streams transport attached\n{"ok":true,"items":[]}\n[w1] Remote Streams transport detached\n')).toEqual({ ok: true, items: [] });
    expect(jsonIn("nothing")).toBe(null);
  });

  test("another lody, without the commands it runs (the desktop app's): said so", async () => {
    const e = await lody.json(["observe"]).catch((x) => x);
    expect(e.message).toContain("error: unrecognized subcommand 'observe'");
    expect(e.message).toContain("not the one inside Lody's desktop app");
    expect((await lody.lines(["observe"], () => {}, new AbortController().signal)).error).toContain("not the one inside Lody's desktop app");
  });

  test("one named that is not on PATH: said so, not thrown", async () => {
    const none = lodyCli({ bin: "lody-not-here", env: { PATH: dir } });
    const e = await none.json(["ok"]).catch((x) => x);
    expect(e).toBeInstanceOf(LodyError);
    expect(e.message).toBe("lody-not-here is not found on this computer");
    expect(await none.lines(["follow"], () => {}, new AbortController().signal)).toEqual({ code: null, error: "lody-not-here is not found on this computer" });
  });
});

describe("where lody is", () => {
  const place = (file: string) => {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, `#!/bin/sh\necho '{"ok":true,"from":"${file}"}'\n`);
    chmodSync(file, 0o755);
    return file;
  };

  test("on PATH first, then the installer's shim, then the service it runs", () => {
    const home = mkdtempSync(join(tmpdir(), "lody-home-"));
    try {
      const env = { HOME: home, PATH: join(home, "bin") };
      expect(findLody(env)).toBe(null);
      const service = place(join(home, ".lody", "daemon-managed", "service"));
      expect(findLody(env)).toBe(service);
      expect(findLody({ ...env, LODY_DATA_DIR: join(home, "other") })).toBe(null);
      const shim = place(join(home, ".local", "bin", "lody"));
      expect(findLody(env)).toBe(shim);
      const onPath = place(join(home, "bin", "lody"));
      expect(findLody(env)).toBe(onPath);
      // Not one it can run.
      chmodSync(onPath, 0o644);
      expect(findLody(env)).toBe(shim);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test("not on the daemon's PATH: run from where the installer put it", async () => {
    const home = mkdtempSync(join(tmpdir(), "lody-home-"));
    try {
      const lody = lodyCli({ env: { HOME: home, PATH: "/nowhere" } });
      const e = await lody.json(["x"]).catch((x) => x);
      expect(e).toBeInstanceOf(LodyError);
      expect(e.message).toContain("Lody's CLI is not found on this computer");
      expect(e.message).toContain(join(home, ".local", "bin", "lody"));
      expect(e.message).toContain("LODY_CLI");
      // Installed after: found then.
      const shim = place(join(home, ".local", "bin", "lody"));
      expect(await lody.json(["x"])).toEqual({ ok: true, from: shim });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
