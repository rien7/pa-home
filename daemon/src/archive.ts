// What a backup is made of: tar files that name what is in them first, so a
// list of them need not read them through.

import { chmodSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

/** 20261229-140500, in UTC: names in order are times in order. */
export const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-");

/** Runs tar; its last words when it fails. */
export async function tar(args: string[], live = false): Promise<string> {
  // macOS's would add a file of its own beside each.
  const run = Bun.spawn(["tar", ...args], { stdout: "pipe", stderr: "pipe", env: { ...process.env, COPYFILE_DISABLE: "1", LC_ALL: "C" } });
  const [out, said] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text()]);
  const code = await run.exited;
  // Work goes on while it is copied: a file that changed or went meanwhile is no failure.
  const moved = live && code === 1 && said.trim().split("\n").every((l) => /changed as we read it|removed before we read it|socket ignored|as we read it|Exiting with/.test(l));
  if (code !== 0 && !moved) throw new Error(said.trim().split("\n").at(-1) || "tar failed");
  return out;
}

/** Makes a file in `dir` from a place of its own: whole or not there. `fill` returns what is to be renamed. */
export async function whole(dir: string, name: string, end: string, fill: (staging: string) => Promise<string>): Promise<string> {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const staging = mkdtempSync(join(dir, ".making-"));
  try {
    const made = await fill(staging);
    chmodSync(made, 0o600);
    let path = join(dir, `${name}${end}`);
    for (let n = 2; existsSync(path); n++) path = join(dir, `${name}-${n}${end}`);
    renameSync(made, path);
    return path;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

const BLOCK = 512;
/** Entries that say more about the next one. */
const EXTRA = new Set(["x", "g", "L", "K"]);

/** The first file of an archive, when it is `name`; null: it is another, or this is no archive. */
export async function firstFile(path: string, name: string, max = 1 << 20): Promise<string | null> {
  const file = Bun.file(path);
  const magic = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const raw = file.stream();
  const reader = (magic[0] === 0x1f && magic[1] === 0x8b ? raw.pipeThrough(new DecompressionStream("gzip")) : raw).getReader();
  let got = Buffer.alloc(0);
  /** Reads until there are that many bytes. */
  const upTo = async (n: number) => {
    while (got.length < n) {
      const { value, done } = await reader.read();
      if (done) return false;
      got = Buffer.concat([got, value]);
    }
    return true;
  };
  const text = (from: number, n: number) => got.subarray(from, from + n).toString("utf8").replace(/\0.*$/s, "").trim();
  try {
    for (let at = 0; at < max; ) {
      if (!(await upTo(at + BLOCK))) return null;
      const size = Number.parseInt(text(at + 124, 12) || "0", 8);
      if (!Number.isFinite(size) || size > max) return null;
      const body = at + BLOCK;
      if (!EXTRA.has(String.fromCharCode(got[at + 156]!))) {
        if (text(at, 100).replace(/^\.\//, "") !== name || !(await upTo(body + size))) return null;
        return got.subarray(body, body + size).toString("utf8");
      }
      at = body + Math.ceil(size / BLOCK) * BLOCK;
    }
    return null;
  } catch {
    return null;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
