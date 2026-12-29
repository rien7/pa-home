// Where the daemon is and the token it takes, read from its directory
// (`~/.pa-home`), the same place it writes them. nsh.json grants the app that
// directory and 127.0.0.1; elsewhere only WebSockets over TLS, for relays. A daemon run on another port or directory
// is named by PA_DESK_URL and PA_DESK_TOKEN.
import { readFile } from "fs/promises";
import { homedir } from "os";

import type { DiagnosticsView, LogLine } from "../../protocol/src/index.ts";

/** `named`: the owner said which daemon, so it is not the app's to start. */
export type Where = { url: string; token: string | null; named?: true };

const DEFAULT_URL = "http://127.0.0.1:4319";

export const homeDir = () => `${homedir()}/.pa-home`;

const read = (path: string) => readFile(path, "utf8").catch(() => null);

export async function whereDaemon(): Promise<Where> {
  const home = homeDir();
  const token = (await read(`${home}/token`))?.trim() || null;
  if (process.env.PA_DESK_URL) return { url: process.env.PA_DESK_URL, token: process.env.PA_DESK_TOKEN || token, named: true };
  const said = await read(`${home}/endpoint.json`);
  if (said)
    try {
      const { url } = JSON.parse(said) as { url?: unknown };
      if (typeof url === "string") return { url, token };
    } catch {
      // Half written: the next try reads it whole.
    }
  return { url: DEFAULT_URL, token };
}

/** The end of the daemon's log from its file, for when there is no daemon to ask; null: none was ever written here. */
export async function logHere(max = 60): Promise<DiagnosticsView | null> {
  const path = `${homeDir()}/daemon.log`;
  const text = await read(path);
  if (text === null) return null;
  const log: LogLine[] = [];
  for (const raw of text.split("\n").slice(-4 * max)) {
    const m = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) (?:\[([\w-]+)\] )?(.*)$/.exec(raw);
    if (m) log.push({ at: Date.parse(m[1]!), text: m[3]!, ...(m[2] ? { agent: m[2] } : {}) });
    else if (raw.trim() && log.length) log[log.length - 1]!.text += `\n${raw}`;
  }
  return { path, log: log.slice(-max), report: "" };
}
