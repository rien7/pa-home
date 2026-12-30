import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { jsonIn, LodyError, lodyCli } from "../daemon/cli.ts";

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
});
