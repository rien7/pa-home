// Starts the daemon when there is none to reach, or puts another in the place
// of the one that runs: the one the app ships (a
// packaged app), else the one that ran here from its source and said where it
// is (`launch.json`). It goes on after the app is closed.
import { readFile } from "fs/promises";
import process from "process";

import { homeDir } from "./home";

/** `missing`: there is no daemon here to start. */
export type NotStarted = { ok: false; why: "missing" | "failed"; detail?: string };
export type Started = { ok: true } | NotStarted;

/** The daemon answers within 15 seconds or says it could not; one that runs has 25 to end. */
const TIMEOUT_MS = 45_000;

/** `restart`: the one that runs ends first. What its agents were at goes on after. */
export async function startDaemon(how: "start" | "restart" = "start"): Promise<Started> {
  const shipped = await run(`asset:/bin/${process.platform}/pa-homed`, [how]);
  if (shipped) return shipped;
  try {
    const { script } = JSON.parse(await readFile(`${homeDir()}/launch.json`, "utf8")) as { script?: unknown };
    if (typeof script === "string") return (await run("bun", [script, how])) ?? { ok: false, why: "missing" };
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
