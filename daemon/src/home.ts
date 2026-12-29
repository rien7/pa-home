// The daemon's own directory (`~/.pa-home`, or PA_HOME_DIR), and what
// is in it for others: `token`, the secret every call to the local API needs,
// and `endpoint.json`, where the daemon listens now, for the app; `key`, which
// seals the agents' secrets.

import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const expand = (p: string) => (p === "~" ? homedir() : p.startsWith("~/") ? join(homedir(), p.slice(2)) : resolve(p));

export function homeDir(given?: string): string {
  const dir = expand(given || process.env.PA_HOME_DIR || "~/.pa-home");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

const TOKEN = /^[A-Za-z0-9_-]{32,}$/;

/** The secret of the local API: read, or made once. The file is the owner's alone (0600), also when it was not. */
export function apiToken(home: string): string {
  const path = join(home, "token");
  try {
    const kept = readFileSync(path, "utf8").trim();
    if (TOKEN.test(kept)) {
      chmodSync(path, 0o600);
      return kept;
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const token = randomBytes(32).toString("base64url");
  // Removed first: writing over a file keeps the permissions it had.
  rmSync(path, { force: true });
  writeFileSync(path, `${token}\n`, { mode: 0o600, flag: "wx" });
  return token;
}

/** The key that seals the agents' secrets (messengers' tokens) in their databases: 32 bytes, made once, the owner's alone. */
export function sealingKey(home: string): Uint8Array {
  const path = join(home, "key");
  try {
    const kept = Buffer.from(readFileSync(path, "utf8").trim(), "base64url");
    // Never written over: with another key nothing kept opens any more.
    if (kept.length !== 32) throw new Error(`${path} is not a key; put the right one back, or remove it and connect the messengers again`);
    chmodSync(path, 0o600);
    return new Uint8Array(kept);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const key = randomBytes(32);
  writeFileSync(path, `${key.toString("base64url")}\n`, { mode: 0o600, flag: "wx" });
  return new Uint8Array(key);
}

/** Says where the daemon listens, for an app that starts later. Returns what takes it back. */
export function writeEndpoint(home: string, url: string): () => void {
  const path = join(home, "endpoint.json");
  const text = JSON.stringify({ url, pid: process.pid });
  writeFileSync(path, text, { mode: 0o600 });
  return () => {
    try {
      // Another daemon may have written its own meanwhile.
      if (readFileSync(path, "utf8") === text) rmSync(path);
    } catch {
      // Already gone.
    }
  };
}
