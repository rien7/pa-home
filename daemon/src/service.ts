// The daemon as a service of the owner's own login: launchd on macOS, systemd
// --user on Linux. It starts at login and again after a crash; one told to
// stop stays stopped. What is written is one file, and removing it is all
// there is to undo.

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { dirname, join } from "node:path";

export const LABEL = "com.rien7.pahome.daemon";
/** What it was called while the app had a placeholder for an id. */
export const LABEL_BEFORE = "com.example.pahome.daemon";
const UNIT = "pa-home.service";

type Ran = { ok: boolean; output: string };
export interface ServiceOptions {
  platform?: NodeJS.Platform;
  userHome?: string;
  uid?: number;
  env?: Record<string, string | undefined>;
  run?: (command: string, args: string[], env?: Record<string, string>) => Promise<Ran>;
}

export interface Service {
  kind: "launchd" | "systemd";
  /** The file that makes it a service. */
  path: string;
  installed(): boolean;
  /** It is installed, and runs this command. */
  current(command: string[]): boolean;
  /** Writes the file and starts the daemon by it; again: replaces what was there. */
  install(command: string[]): Promise<void>;
  start(): Promise<void>;
  /** From the next login on it is started, or not; a daemon that runs is left alone. */
  atLogin(command: string[] | null): Promise<void>;
  /** Stops it and takes the file away; false: there was none. */
  uninstall(): Promise<boolean>;
}

/** systemd's own quoting: `%` and `$` mean something to it, also inside quotes. */
const unitArg = (a: string) => `"${a.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/%/g, "%%").replace(/\$/g, "$$$$")}"`;

export const systemdUnit = (command: string[]) => `[Unit]
Description=pa-home daemon

[Service]
ExecStart=${command.map(unitArg).join(" ")}
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
`;

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const launchdPlist = (command: string[]) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${command.map((a) => `    <string>${xml(a)}</string>`).join("\n")}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ProcessType</key>
  <string>Background</string>
</dict>
</plist>
`;

const runCommand = (command: string, args: string[], env?: Record<string, string>): Promise<Ran> =>
  new Promise((done) => {
    execFile(command, args, { timeout: 20_000, env: { ...process.env, ...env } }, (e, stdout, stderr) => done({ ok: !e, output: `${stdout}${stderr}`.trim() || (e?.message ?? "") }));
  });

/** The service manager of this machine; null: neither of the two. */
export function service(o: ServiceOptions = {}): Service | null {
  const platform = o.platform ?? process.platform;
  const home = o.userHome ?? homedir();
  const uid = o.uid ?? userInfo().uid;
  const env = o.env ?? process.env;
  const run = o.run ?? runCommand;
  const must = async (command: string, args: string[], more?: Record<string, string>) => {
    const r = await run(command, args, more);
    if (!r.ok) throw new Error(`${command} ${args.join(" ")}: ${r.output}`);
  };
  const write = (path: string, text: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, { mode: 0o644 });
  };
  const same = (path: string, text: string) => existsSync(path) && readFileSync(path, "utf8") === text;

  if (platform === "darwin") {
    const path = join(home, "Library", "LaunchAgents", `${LABEL}.plist`);
    const before = join(dirname(path), `${LABEL_BEFORE}.plist`);
    const domain = `gui/${uid}`;
    // Under the old name it is not `current`, so the next start puts it under the new one.
    const drop = async () => {
      if (!existsSync(before)) return;
      await run("launchctl", ["bootout", `${domain}/${LABEL_BEFORE}`]);
      rmSync(before);
    };
    return {
      kind: "launchd",
      path,
      installed: () => existsSync(path) || existsSync(before),
      current: (command) => same(path, launchdPlist(command)),
      async install(command) {
        await drop();
        // Loaded from before: launchd takes no second one under the same name.
        await run("launchctl", ["bootout", `${domain}/${LABEL}`]);
        write(path, launchdPlist(command));
        await must("launchctl", ["bootstrap", domain, path]);
      },
      start: () => must("launchctl", ["kickstart", `${domain}/${LABEL}`]),
      // launchd reads the directory at login. One that runs by the old name may be this very process: only its file goes.
      async atLogin(command) {
        rmSync(before, { force: true });
        if (command) write(path, launchdPlist(command));
        else rmSync(path, { force: true });
      },
      async uninstall() {
        if (!existsSync(path) && !existsSync(before)) return false;
        await drop();
        await run("launchctl", ["bootout", `${domain}/${LABEL}`]);
        rmSync(path, { force: true });
        return true;
      },
    };
  }
  if (platform === "linux") {
    const path = join(env.XDG_CONFIG_HOME || join(home, ".config"), "systemd", "user", UNIT);
    // An app's child may not be told where the user's bus is.
    const bus = { XDG_RUNTIME_DIR: env.XDG_RUNTIME_DIR || `/run/user/${uid}` };
    const ctl = (...args: string[]) => must("systemctl", ["--user", ...args], bus);
    return {
      kind: "systemd",
      path,
      installed: () => existsSync(path),
      current: (command) => same(path, systemdUnit(command)),
      async install(command) {
        // Asked before anything is written: without a user bus there is no service.
        await ctl("show-environment");
        write(path, systemdUnit(command));
        await ctl("daemon-reload");
        await ctl("enable", UNIT);
        await ctl("restart", UNIT);
      },
      start: () => ctl("start", UNIT),
      async atLogin(command) {
        if (command) {
          await ctl("show-environment");
          write(path, systemdUnit(command));
          await ctl("daemon-reload");
          return ctl("enable", UNIT);
        }
        if (!existsSync(path)) return;
        // Without `--now`: the one it runs may be this very process.
        await ctl("disable", UNIT);
        rmSync(path);
        await ctl("daemon-reload");
      },
      async uninstall() {
        if (!existsSync(path)) return false;
        await run("systemctl", ["--user", "disable", "--now", UNIT], bus);
        rmSync(path);
        await run("systemctl", ["--user", "daemon-reload"], bus);
        return true;
      },
    };
  }
  return null;
}

/** Whether this process is the service: systemd names each run of a unit, launchd the job it runs. It is then started again when it ends with an error. */
export function managedBy(env: Record<string, string | undefined> = process.env): "launchd" | "systemd" | null {
  if (env.XPC_SERVICE_NAME === LABEL || env.XPC_SERVICE_NAME === LABEL_BEFORE) return "launchd";
  return env.INVOCATION_ID ? "systemd" : null;
}
