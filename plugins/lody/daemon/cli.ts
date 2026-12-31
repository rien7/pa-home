// The Lody CLI, as this plugin runs it: the one the owner named (`LODY_CLI`),
// or `lody` on the daemon's PATH, or where Lody's installer puts it (it does
// not always put it on PATH: `--no-modify-path`, `lody upgrade`); with the
// daemon's HOME and PATH and nothing else of its environment (no session of
// Lody's: what is started here is a conversation of its own), always with the
// workspace the owner chose. Its JSON is the only interface of Lody's that is
// kept stable (`--json`, `observe --jsonl` version 1); what it writes besides
// on stdout (lines about its transport) is passed over.

import { spawn } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, join } from "node:path";

export class LodyError extends Error {
  constructor(
    message: string,
    /** It exited with this; null: it could not be run, or was stopped. */
    readonly code: number | null,
  ) {
    super(message);
  }
}

export interface Lody {
  /** One command whose answer is JSON. `input`: what it reads on stdin (`--prompt-file -`). */
  json(args: string[], o?: { input?: string; signal?: AbortSignal }): Promise<Record<string, unknown>>;
  /** A command that goes on writing JSON lines, until it ends or `signal` stops it; resolves with how it ended. */
  lines(args: string[], line: (v: Record<string, unknown>) => void, signal: AbortSignal): Promise<{ code: number | null; error?: string }>;
}

/**
 * The JSON in what it wrote: the whole of it, or from a line that begins one
 * to the last line that can end it (lines about its transport come before and
 * after).
 */
export function jsonIn(out: string): Record<string, unknown> | null {
  const all = out.split("\n");
  const ends = all.flatMap((l, k) => (l.trimEnd().endsWith("}") ? [k] : [])).reverse().slice(0, 4);
  const tries = [out, ...all.flatMap((l, i) => (l.trimStart().startsWith("{") ? ends.filter((k) => k >= i).map((k) => all.slice(i, k + 1).join("\n")) : []))];
  for (const t of tries) {
    try {
      const v = JSON.parse(t) as unknown;
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      // The next.
    }
  }
  return null;
}

const MAX_OUT = 16 * 1024 * 1024;

const runnable = (file: string) => {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/** Why it could not be run. Bun says "Executable not found in $PATH" where node says ENOENT. */
const unrunnable = (bin: string, e: Error) => ((e as NodeJS.ErrnoException).code === "ENOENT" || /ENOENT|not found/i.test(e.message) ? `${bin} is not found on this computer` : e.message);

/**
 * What it said it does not have, with why: the `lody` inside Lody's desktop app
 * is another CLI, without the commands this plugin runs (`session observe`,
 * `workspace list`, `machine list`, `agent-config list`).
 */
const lacking = (text: string) =>
  /unrecognized subcommand|unknown command|unexpected argument/i.test(text) ? `${text}\nThis lody does not have what the plugin runs: it needs the lody CLI that Lody's installer puts on a computer, not the one inside Lody's desktop app.` : text;

/** Where Lody's installer puts its command when it is not on PATH: its shim, and the service the shim runs. */
export function lodyPlaces(env: Record<string, string | undefined>): string[] {
  const home = env.HOME;
  const data = env.LODY_DATA_DIR || (home ? join(home, ".lody") : undefined);
  return [env.XDG_BIN_HOME && join(env.XDG_BIN_HOME, "lody"), home && join(home, ".local", "bin", "lody"), data && join(data, "daemon-managed", "service")].filter((p): p is string => !!p);
}

/** The `lody` to run: on PATH, or where the installer puts it. Null: none. */
export function findLody(env: Record<string, string | undefined>): string | null {
  for (const dir of (env.PATH ?? "").split(delimiter)) if (dir && runnable(join(dir, "lody"))) return join(dir, "lody");
  return lodyPlaces(env).find(runnable) ?? null;
}

export function lodyCli(o: { bin?: string; env?: Record<string, string | undefined> } = {}): Lody {
  const base = o.env ?? process.env;
  const env = Object.fromEntries(Object.entries({ HOME: base.HOME, PATH: base.PATH }).filter((e): e is [string, string] => typeof e[1] === "string"));
  // Looked for at each run: it may be installed after the daemon started.
  const which = () => {
    const bin = o.bin ?? findLody(base);
    if (!bin) throw new LodyError(`Lody's CLI is not found on this computer: lody is not on the daemon's PATH, nor at ${lodyPlaces(base).join(", ") || "the places Lody installs it"}. Install it, or set its path in the plugin's settings (LODY_CLI).`, null);
    return bin;
  };
  const run = (args: string[], signal?: AbortSignal) => {
    const bin = which();
    try {
      return { bin, p: spawn(bin, args, { env, stdio: ["pipe", "pipe", "pipe"], ...(signal ? { signal } : {}) }) };
    } catch (e) {
      throw new LodyError(unrunnable(bin, e as Error), null);
    }
  };
  return {
    json: (args, { input, signal } = {}) =>
      new Promise((resolve, reject) => {
        const { bin, p } = run(args, signal);
        let out = "";
        let err = "";
        p.stdout.on("data", (b: Buffer) => void (out.length < MAX_OUT && (out += b.toString())));
        p.stderr.on("data", (b: Buffer) => void (err.length < 64 * 1024 && (err += b.toString())));
        p.on("error", (e) => reject(new LodyError(unrunnable(bin, e), null)));
        p.on("close", (code) => {
          const v = jsonIn(out);
          if (code === 0 && v && v.ok !== false) return resolve(v);
          const said = typeof v?.error === "string" ? v.error : (err.split("\n").filter((l) => l.trim() && !/DeprecationWarning|ExperimentalWarning|--trace-deprecation/.test(l)).slice(-3).join("\n") || `${bin} exited with ${code}`);
          reject(new LodyError(lacking(said), code));
        });
        p.stdin.end(input ?? "");
      }),
    lines: (args, line, signal) =>
      new Promise((resolve) => {
        let started: ReturnType<typeof run>;
        try {
          started = run(args, signal);
        } catch (e) {
          return resolve({ code: null, error: (e as Error).message });
        }
        const p = started.p;
        let rest = "";
        let err = "";
        p.stdout.on("data", (b: Buffer) => {
          rest += b.toString();
          const parts = rest.split("\n");
          rest = parts.pop() ?? "";
          for (const l of parts) {
            if (!l.trimStart().startsWith("{")) continue;
            try {
              line(JSON.parse(l) as Record<string, unknown>);
            } catch {
              // Not a line of it.
            }
          }
        });
        p.stderr.on("data", (b: Buffer) => void (err.length < 64 * 1024 && (err += b.toString())));
        p.on("error", (e) => resolve({ code: null, error: unrunnable(started.bin, e) }));
        p.on("close", (code) => resolve({ code, ...(code ? { error: lacking(err.trim().split("\n").slice(-3).join("\n")) } : {}) }));
        p.stdin.end();
      }),
  };
}
