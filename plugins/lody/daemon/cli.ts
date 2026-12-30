// The Lody CLI, as this plugin runs it: `lody` on the daemon's PATH, with the
// daemon's HOME and PATH and nothing else of its environment (no session of
// Lody's: what is started here is a conversation of its own), always with the
// workspace the owner chose. Its JSON is the only interface of Lody's that is
// kept stable (`--json`, `observe --jsonl` version 1); what it writes besides
// on stdout (lines about its transport) is passed over.

import { spawn } from "node:child_process";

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

export function lodyCli(o: { bin?: string; env?: Record<string, string | undefined> } = {}): Lody {
  const bin = o.bin ?? "lody";
  const base = o.env ?? process.env;
  const env = Object.fromEntries(Object.entries({ HOME: base.HOME, PATH: base.PATH }).filter((e): e is [string, string] => typeof e[1] === "string"));
  const run = (args: string[], signal?: AbortSignal) => spawn(bin, args, { env, stdio: ["pipe", "pipe", "pipe"], ...(signal ? { signal } : {}) });
  return {
    json: (args, { input, signal } = {}) =>
      new Promise((resolve, reject) => {
        const p = run(args, signal);
        let out = "";
        let err = "";
        p.stdout.on("data", (b: Buffer) => void (out.length < MAX_OUT && (out += b.toString())));
        p.stderr.on("data", (b: Buffer) => void (err.length < 64 * 1024 && (err += b.toString())));
        p.on("error", (e) => reject(new LodyError(e.message.includes("ENOENT") ? `${bin} is not found on this computer` : e.message, null)));
        p.on("close", (code) => {
          const v = jsonIn(out);
          if (code === 0 && v && v.ok !== false) return resolve(v);
          const said = typeof v?.error === "string" ? v.error : (err.split("\n").filter((l) => l.trim() && !/DeprecationWarning|ExperimentalWarning|--trace-deprecation/.test(l)).slice(-3).join("\n") || `${bin} exited with ${code}`);
          reject(new LodyError(said, code));
        });
        p.stdin.end(input ?? "");
      }),
    lines: (args, line, signal) =>
      new Promise((resolve) => {
        const p = run(args, signal);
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
        p.on("error", (e) => resolve({ code: null, error: e.message }));
        p.on("close", (code) => resolve({ code, ...(code ? { error: err.trim().split("\n").slice(-3).join("\n") } : {}) }));
        p.stdin.end();
      }),
  };
}
