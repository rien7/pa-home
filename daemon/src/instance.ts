// One daemon per directory: the one that runs holds a lock there, says where
// it listens, and can be found, started and stopped by it.

import { Database } from "bun:sqlite";
import { execFileSync, spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { Hello } from "../../protocol/src/index.ts";

/** The locks held: one nobody refers to would be closed with its database, and let go of. */
const held = new Set<Database>();

/** Holds the directory until the process ends, however it ends; null: another daemon has it. */
export function holdHome(home: string): (() => void) | null {
  const db = new Database(join(home, "lock.db"));
  try {
    db.exec("pragma busy_timeout = 0; begin exclusive");
    held.add(db);
    return () => {
      held.delete(db);
      db.close();
    };
  } catch (e) {
    db.close();
    if ((e as { code?: string }).code?.startsWith("SQLITE_BUSY")) return null;
    throw e;
  }
}

export interface Running {
  url: string;
  pid: number;
  hello: Hello;
}

/** The daemon that serves this directory now: it answers there, to this directory's token. */
export async function runningDaemon(home: string, timeoutMs = 2000): Promise<Running | null> {
  try {
    const { url, pid } = JSON.parse(readFileSync(join(home, "endpoint.json"), "utf8")) as { url: string; pid: number };
    const token = readFileSync(join(home, "token"), "utf8").trim();
    const res = await fetch(`${url}/hello`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(timeoutMs) });
    return res.ok ? { url, pid, hello: (await res.json()) as Hello } : null;
  } catch {
    return null;
  }
}

/** How this daemon is run: itself when it is one compiled file, else bun on its source. */
export function selfCommand(execPath = process.execPath, main = Bun.main): string[] {
  const compiled = main.startsWith("/$bunfs/") || main.includes("~BUN");
  return compiled ? [execPath] : [execPath, resolve(main)];
}

/** This program as the served tools' stdio bridge (`mcp-bridge`): what a runtime that takes no MCP server with a credential starts for them. */
export function bridgeCommand(command = selfCommand()): { command: string; args: string[] } {
  const [first = process.execPath, ...rest] = command;
  return { command: first, args: [...rest, "mcp-bridge"] };
}

/** Lets the app start a daemon run from its source again: which script bun is to run. */
export function writeLaunch(home: string, command = selfCommand()): void {
  if (command[1]) writeFileSync(join(home, "launch.json"), JSON.stringify({ script: command[1] }), { mode: 0o600 });
}

export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitFor<T>(get: () => Promise<T | null>, ms: number): Promise<T | null> {
  for (const end = Date.now() + ms; ; await pause(100)) {
    const v = await get();
    if (v || Date.now() > end) return v;
  }
}

/** Runs a daemon on its own: it outlives who started it, and writes to its log. */
export function spawnDaemon(home: string, command = selfCommand()): void {
  spawn(command[0]!, [...command.slice(1), "--home", home], { detached: true, stdio: "ignore", cwd: home }).unref();
}

/**
 * Runs one of the daemon's own commands on its own, and says what came of it:
 * it is seen through also when who asked for it ends, as an app that is closed
 * takes with it what it ran.
 */
export async function runApart(home: string, words: string[], command = selfCommand()): Promise<{ code: number; said: string }> {
  const path = join(home, "restart.log");
  rmSync(path, { force: true });
  const out = openSync(path, "wx", 0o600);
  try {
    const code = await new Promise<number>((done, failed) => {
      const child = spawn(command[0]!, [...command.slice(1), ...words, "--home", home], { detached: true, stdio: ["ignore", out, out], cwd: home });
      child.on("error", failed);
      child.on("exit", (c) => done(c ?? 1));
    });
    return { code, said: readFileSync(path, "utf8").trim() };
  } finally {
    closeSync(out);
    rmSync(path, { force: true });
  }
}

/** Asks the daemon of this directory to end, and waits until it has. A runtime may take ten seconds to end its session. */
export async function stopDaemon(home: string, ms = 25_000): Promise<boolean> {
  const on = await runningDaemon(home);
  if (!on) return false;
  process.kill(on.pid, "SIGTERM");
  const free = await waitFor(async () => {
    const release = holdHome(home);
    release?.();
    return release ? true : null;
  }, ms);
  if (!free) throw new Error(`the daemon (${on.pid}) did not end in ${Math.round(ms / 1000)} seconds`);
  return true;
}

/**
 * The PATH of the owner's login shell: a daemon started by an app or a service
 * manager gets a bare one, without the runtimes. Null: the shell did not say.
 */
export function shellPath(shell = process.env.SHELL || loginShell(), ms = 5000): Promise<string | null> {
  if (!shell) return Promise.resolve(null);
  return new Promise((done) => {
    let out = "";
    // `env` says it the same way whatever the shell is; what a profile prints before it is not read.
    const mark = `pa-home-path-${process.pid}-${Date.now()}`;
    // A profile finds itself by HOME, which a daemon the app started may not have either.
    const env = { ...process.env, HOME: process.env.HOME || homedir() };
    const child = spawn(shell, ["-lic", `echo ${mark}; /usr/bin/env`], { stdio: ["ignore", "pipe", "ignore"], detached: true, env });
    const read = () => {
      const after = out.indexOf(`${mark}\n`);
      return after < 0 ? null : (/^PATH=(.+)\n/m.exec(out.slice(after))?.[1] ?? null);
    };
    let settled = false;
    const end = (v: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // Something the profile left running may hold the pipe open: it is not waited for.
      child.stdout.destroy();
      child.unref();
      done(v);
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      end(read());
    }, ms);
    child.stdout.on("data", (d) => {
      out += d;
      const path = read();
      if (path) end(path);
    });
    child.on("error", () => end(null));
    child.on("exit", () => setTimeout(() => end(read()), 50));
  });
}

/**
 * The owner's shell as the system has it, for a process started without SHELL
 * (the app starts the daemon with none). Bun's `userInfo()` reads SHELL and
 * USER again, or says "unknown": passwd is read here, and on macOS, which
 * keeps its users in Directory Services, that is asked.
 */
export function loginShell(uid = process.getuid?.(), passwd = "/etc/passwd", platform = process.platform, directory = directoryShell): string | undefined {
  try {
    const line = readFileSync(passwd, "utf8").split("\n").find((l) => l.split(":")[2] === String(uid));
    const shell = line?.split(":")[6]?.trim();
    if (shell?.startsWith("/")) return shell;
  } catch {}
  if (platform !== "darwin") return undefined;
  const said = directory();
  // Its shell since 10.15.
  return said?.startsWith("/") ? said : "/bin/zsh";
}

/** `UserShell` of this user in macOS's Directory Services. */
function directoryShell(): string | undefined {
  try {
    const ask = (command: string, args: string[]) => execFileSync(command, args, { encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] });
    const name = ask("/usr/bin/id", ["-un"]).trim();
    return /^UserShell:\s*(\S+)/m.exec(ask("/usr/bin/dscl", [".", "-read", `/Users/${name}`, "UserShell"]))?.[1];
  } catch {
    return undefined;
  }
}

/** What was there first, then what the shell adds. */
export const joinPath = (here: string | undefined, more: string | null): string => [...new Set([...(here ?? "").split(":"), ...(more ?? "").split(":")])].filter(Boolean).join(":");
