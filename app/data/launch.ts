// Starts the daemon when there is none to reach: the one the app ships (a
// packaged app), else the one that ran here from its source and said where it
// is (`launch.json`). It goes on after the app is closed.
import { readFile } from "fs/promises";
import process from "process";

import { homeDir } from "./home";

/** `missing`: there is no daemon here to start. */
export type NotStarted = { ok: false; why: "missing" | "failed"; detail?: string };
export type Started = { ok: true } | NotStarted;

/** The daemon answers within 15 seconds or says it could not. */
const TIMEOUT_MS = 30_000;

export async function startDaemon(): Promise<Started> {
  const shipped = await run(`asset:/bin/${process.platform}/pa-homed`, ["start"]);
  if (shipped) return shipped;
  try {
    const { script } = JSON.parse(await readFile(`${homeDir()}/launch.json`, "utf8")) as { script?: unknown };
    if (typeof script === "string") return (await run("bun", [script, "start"])) ?? { ok: false, why: "missing" };
  } catch {
    // It never ran here.
  }
  return { ok: false, why: "missing" };
}

/** Null: there is no such program. */
async function run(command: string, args: string[]): Promise<Started | null> {
  try {
    const { code, stdout, stderr } = await process.run(command, args, { timeoutMs: TIMEOUT_MS });
    return code === 0 ? { ok: true } : { ok: false, why: "failed", detail: `${stdout}\n${stderr}`.trim().split("\n").slice(-3).join("\n") };
  } catch (e) {
    const { code, message } = e as { code?: string; message?: string };
    // A test's stand-in can say it only in the message.
    if ([code, message].some((x) => x === "ENOENT" || x === "ERR_ACCESS_DENIED")) return null;
    return { ok: false, why: "failed", detail: message ?? String(e) };
  }
}
