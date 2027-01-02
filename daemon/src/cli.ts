// What the daemon's program does besides being the daemon: start one and
// leave, stop it, say how it is, and be a service or not. Each says what came
// of it in one line, and the app reads the exit code.

import type { Command, CommandResult, RestartView, Snapshot } from "../../protocol/src/index.ts";
import { lineOf } from "../../sealed/src/index.ts";
import { apiToken } from "./home.ts";
import { pause, runApart, runningDaemon, type Running, selfCommand, spawnDaemon, stopDaemon, waitFor } from "./instance.ts";
import { logPath } from "./log.ts";
import { type Service, service } from "./service.ts";

export const USAGE = `pa-home daemon

  (nothing)            run it here
  --demo               run it here on two scripted agents
  start                start it in the background, if it does not run
  stop                 stop it
  restart              start this one in its place, once what its agents are at is over
                       (five minutes at most; what still runs goes on after)
  restart now          without waiting for it
  status               say whether it runs, and whether it is a service
  pair                 make a code that lets the app on another machine in
  relay <address>      be reachable through that relay; asks for its key,
                       or for the token a hub gave this daemon
    --hub <address>    where that hub is, if not behind the relay's address
  relay off            no longer
  service install      start it at login, now and again after a crash
  service uninstall    stop it and no longer start it at login

  --home <dir>         its directory (~/.pa-home)
  --port <n>           where it listens (4319)
  --config <file>      a pa.config.json to import the first time`;

export interface CliOptions {
  home: string;
  /** With `relay`: the hub's own address. */
  hub?: string;
  say?: (line: string) => void;
  command?: string[];
  service?: Service | null;
  spawn?: typeof spawnDaemon;
  /** Asks for a line that is not to be seen in the command itself. */
  ask?: (what: string) => Promise<string | null>;
  /** How long a daemon has to answer after it was started. */
  waitMs?: number;
  /** How long a restart waits for what is under way. */
  settleMs?: number;
  /** Hears what it waits for. */
  waiting?: (line: string) => void;
  /** Restarts in a process of its own, so that ending this one leaves nothing half done. */
  detach?: boolean;
}

const SETTLE_MS = 5 * 60_000;
/** Between two looks at what is still under way. */
const LOOK_MS = 500;

/** What a daemon is at, by its snapshot: for one from before it said so itself. */
export function underWay(s: Pick<Snapshot, "agents" | "tasks" | "runtimes" | "backup">): RestartView["waits"] {
  const works = (a: Snapshot["agents"][number]) => !!a.turn || a.calls.length > 0 || s.tasks.some((t) => t.agent === a.id && t.actions.some((x) => x.running));
  return { agents: s.agents.filter(works).map((a) => a.id), runtimes: s.runtimes.filter((r) => r.job?.state === "running").map((r) => r.id), ...(s.backup?.making ? { backup: true } : {}) };
}

const tellDaemon = async (home: string, on: Running, c: Command) => (await (await fetch(`${on.url}/command`, { method: "POST", headers: { authorization: `Bearer ${apiToken(home)}`, "content-type": "application/json" }, body: JSON.stringify(c) })).json()) as CommandResult;
const seeDaemon = async (home: string, on: Running) => (await (await fetch(`${on.url}/snapshot`, { headers: { authorization: `Bearer ${apiToken(home)}` } })).json()) as Snapshot;

/**
 * Until what the daemon `on` is at is over, or `settleMs` has gone. It begins
 * nothing new meanwhile, and says so to the app; one that does not know how to
 * is only waited for. Also what a daemon does before it puts itself out of the way.
 */
export async function settleDaemon(home: string, on: Running, o: Pick<CliOptions, "settleMs" | "waiting"> = {}): Promise<void> {
  const by = Date.now() + (o.settleMs ?? SETTLE_MS);
  let told = "";
  // Twice nothing: what was just beginning when it was asked shows by then.
  for (let quiet = 0; quiet < 2; ) {
    const s = await tellDaemon(home, on, { kind: "restart_prepare", by }).then(() => seeDaemon(home, on)).catch(() => null);
    if (!s?.agents) {
      // It ended by itself; or it did not say this once, which is no sign that it is done.
      if (Date.now() >= by || !(await runningDaemon(home))) return;
      await pause(LOOK_MS);
      continue;
    }
    const { restarting: r } = s.host;
    const w = r?.waits ?? underWay(s);
    const what = [...w.agents, ...w.runtimes, ...(w.backup ? ["a backup"] : [])];
    if (Date.now() >= (r?.by ?? by)) return;
    quiet = what.length ? 0 : quiet + 1;
    const line = what.length ? `waiting for ${what.join(", ")}` : "";
    if (line && line !== told) o.waiting?.((told = line));
    if (quiet < 2) await pause(LOOK_MS);
  }
}

const askLine = async (what: string) => prompt(what);

/** Runs one of these; the exit code, or null when the words name none of them. */
export async function cli(words: string[], o: CliOptions): Promise<number | null> {
  const say = o.say ?? console.log;
  const { home } = o;
  const command = [...(o.command ?? selfCommand())];
  const manager = o.service === undefined ? service() : o.service;
  const asService = [...command, "--home", home];
  const up = () => waitFor(() => runningDaemon(home), o.waitMs ?? 15_000);
  const upOrSay = (on: Running | null) => {
    say(on ? `running at ${on.url} (${on.pid})` : `it did not come up; see ${logPath(home)}`);
    return on ? 0 : 1;
  };

  const tell = (on: Running, c: Command) => tellDaemon(home, on, c);
  const see = (on: Running) => seeDaemon(home, on);

  const settle = (on: Running) => settleDaemon(home, on, o);

  if (words[0] === "relay" && words.length === 2) {
    const on = await runningDaemon(home);
    if (!on) return say("it does not run"), 1;
    const off = words[1] === "off";
    const key = off ? "" : ((await (o.ask ?? askLine)("the relay's key, or its hub's token: ")) ?? "").trim();
    const r = await tell(on, off ? { kind: "relay_off" } : { kind: "relay_set", url: words[1]!, key, ...(o.hub === undefined ? {} : { hub: o.hub }) });
    if (!r.ok) return say(`not done: ${r.error}`), 1;
    if (off) return say("no longer reachable through a relay"), 0;
    const got = await waitFor(async () => {
      const { relay } = await see(on);
      return relay && relay.state !== "connecting" ? relay : null;
    }, o.waitMs ?? 15_000);
    const not: Partial<Record<NonNullable<typeof got>["state"], string>> = {
      key: got?.by === "hub" ? "the hub does not take that token" : "the relay does not take that key",
      taken: "this daemon's channel is another token's at the hub; let go of it there (docs/hub.md)",
      hub_old: "the hub is too old for this daemon: update the hub",
      hub_new: "this daemon is too old for the hub: update pa-home",
    };
    say(got?.state === "open" ? `reachable through ${got.url}; \`pair\` lets a device in` : (got && not[got.state]) ?? `the relay is not reached yet (${got?.state ?? "no answer"}); it goes on trying`);
    return got?.state === "open" ? 0 : 1;
  }

  switch (words.join(" ")) {
    case "start": {
      const on = await runningDaemon(home);
      if (on) return upOrSay(on);
      // By the service where there is one, so it is not run twice; written again when the program has moved.
      const byService = manager?.installed() ? (manager.current(asService) ? manager.start() : manager.install(asService)).then(() => true, (e) => (say(`the service did not start it: ${e.message}`), false)) : false;
      if (!(await byService)) (o.spawn ?? spawnDaemon)(home, command);
      return upOrSay(await up());
    }
    case "restart": {
      const on = await runningDaemon(home);
      if (on) await settle(on);
      if (!o.detach) return cli(["restart", "now"], o);
      const { code, said } = await runApart(home, ["restart", "now"], command);
      if (said) say(said);
      return code;
    }
    case "restart now":
      try {
        await stopDaemon(home);
      } catch (e) {
        say((e as Error).message);
        return 1;
      }
      return cli(["start"], o);
    case "stop":
      say((await stopDaemon(home)) ? "stopped" : "it does not run");
      return 0;
    case "status": {
      const on = await runningDaemon(home);
      say(on ? `running at ${on.url} (${on.pid}), protocol ${on.hello.protocol}` : "it does not run");
      say(manager?.installed() ? `a ${manager.kind} service: ${manager.path}` : "not a service");
      return on ? 0 : 1;
    }
    case "pair": {
      const on = await runningDaemon(home);
      if (!on) {
        say("it does not run");
        return 1;
      }
      await tell(on, { kind: "pair_begin" });
      const { pairing, relay } = await see(on);
      if (!pairing) {
        say("it gave no code");
        return 1;
      }
      say(`${pairing.code}, good for one device until ${new Date(pairing.expiresAt).toLocaleTimeString()}`);
      if (relay?.state === "open") say(`through the relay, give the app all of this line: ${lineOf(relay.url, relay.key, pairing.code)}`);
      say(`it listens on this machine only; from the other one, reach it with: ssh -N -L 4320:127.0.0.1:${new URL(on.url).port} <this machine>`);
      return 0;
    }
    case "service install":
      if (!manager) {
        say("no service manager here (launchd or systemd)");
        return 1;
      }
      await stopDaemon(home);
      try {
        await manager.install(asService);
      } catch (e) {
        say(`not installed: ${(e as Error).message}`);
        return 1;
      }
      say(`a ${manager.kind} service now: ${manager.path}`);
      return upOrSay(await up());
    case "service uninstall":
      say((await manager?.uninstall()) ? "no longer a service, and stopped" : "it was not a service");
      return 0;
    case "help":
      say(USAGE);
      return 0;
    default:
      return null;
  }
}
