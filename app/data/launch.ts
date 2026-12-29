// Starts the daemon when there is none to reach, or puts another in the place
// of the one that runs: the one the app ships (a
// packaged app), else the one that ran here from its source and said where it
// is (`launch.json`). It goes on after the app is closed.
import { readFile } from "fs/promises";
import process from "process";

import { homeDir } from "./home";

/** `missing`: there is no daemon here to start. `same`: it was done, and the one that runs is as old as before. */
export type NotStarted = { ok: false; why: "missing" | "failed" | "same"; detail?: string };
export type Started = { ok: true } | NotStarted;

/** The daemon answers within 15 seconds or says it could not. One that is replaced has five minutes to come to the end of what it is at, and 25 seconds to end; a service manager may take a while too. */
const TIMEOUT_MS = { start: 45_000, restart: 7 * 60_000 };

/** `restart`: the one that runs comes to the end of what it is at first, or is cut off after a while; that goes on after. */
export async function startDaemon(how: "start" | "restart" = "start"): Promise<Started> {
  const shipped = await run(`asset:/bin/${process.platform}/pa-homed`, [how], how);
  if (shipped) return shipped;
  try {
    const { script } = JSON.parse(await readFile(`${homeDir()}/launch.json`, "utf8")) as { script?: unknown };
    if (typeof script === "string") return (await run("bun", [script, how], how)) ?? { ok: false, why: "missing" };
  } catch {
    // It never ran here.
  }
  return { ok: false, why: "missing" };
}

/** Null: there is no such program. */
async function run(command: string, args: string[], how: "start" | "restart"): Promise<Started | null> {
  try {
    const { code, stdout, stderr } = await process.run(command, args, { timeoutMs: TIMEOUT_MS[how] });
    return code === 0 ? { ok: true } : { ok: false, why: "failed", detail: `${stdout}\n${stderr}`.trim().split("\n").slice(-3).join("\n") };
  } catch (e) {
    const { code, message } = e as { code?: string; message?: string };
    // A test's stand-in can say it only in the message.
    if ([code, message].some((x) => x === "ENOENT" || x === "ERR_ACCESS_DENIED")) return null;
    return { ok: false, why: "failed", detail: message ?? String(e) };
  }
}
