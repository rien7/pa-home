import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { cli } from "../src/cli.ts";
import { holdHome, joinPath, loginShell, runningDaemon, selfCommand, shellPath, writeLaunch } from "../src/instance.ts";
import { logPath, openLog } from "../src/log.ts";
import { LABEL, LABEL_BEFORE, launchdPlist, type Service, service, systemdUnit } from "../src/service.ts";
import { serveRelay } from "../../relay/src/relay.ts";
import { readLine } from "../../sealed/src/index.ts";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "pa-home-svc-"));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe("one daemon per directory", () => {
  test("a second one does not get it while the first lives, also once memory is swept", async () => {
    const release = holdHome(home);
    Bun.gc(true);
    await new Promise((r) => setTimeout(r, 20));
    Bun.gc(true);
    expect(holdHome(home)).toBe(null);
    release!();
    const again = holdHome(home);
    expect(again).not.toBe(null);
    again!();
  });

  test("started in the background it answers, is started once, and stops", async () => {
    const said: string[] = [];
    const main = resolve(import.meta.dir, "../src/main.ts");
    const run = (...words: string[]) => cli(words, { home, say: (l) => said.push(l), command: [process.execPath, main], service: null });
    writeFileSync(join(home, "host.db"), "");
    expect(await run("status")).toBe(1);
    expect(await run("start")).toBe(0);
    const on = await runningDaemon(home);
    expect(on?.pid).toBeGreaterThan(0);
    expect(await run("start")).toBe(0);
    expect((await runningDaemon(home))?.pid).toBe(on!.pid);
    // A code for another machine's app, and how to reach this one.
    expect(await run("pair")).toBe(0);
    const [code, how] = said.splice(-2);
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}, good for one device until /);
    expect(how).toContain(`-L 4320:127.0.0.1:${new URL(on!.url).port} `);
    // Through a relay the code comes in a line with where to go. Its key is asked for, not in the command.
    const key = "synthetic-relay-key-0123456789abcdef";
    const relay = serveRelay({ port: 0, hostname: "127.0.0.1", key });
    const asked: string[] = [];
    const keyed = (given: string, ...words: string[]) => cli(words, { home, say: (l) => said.push(l), service: null, ask: async (w) => (asked.push(w), given) });
    try {
      expect(await keyed("another-synthetic-key-0123456789", "relay", relay.url)).toBe(1);
      expect(said.pop()).toBe("the relay does not take that key");
      expect(await keyed(key, "relay", "ws://relay.example.com")).toBe(1);
      expect(said.pop()).toContain("not done: ");
      expect(await keyed(key, "relay", relay.url)).toBe(0);
      expect(said.pop()).toStartWith(`reachable through ${relay.url}; `);
      expect(await run("pair")).toBe(0);
      const [given, line] = said.splice(-3);
      expect(readLine(line!.split(" ").at(-1)!)).toMatchObject({ relay: relay.url, code: given!.slice(0, 9) });
      const apart = (hub: string) => cli(["relay", relay.url], { home, hub, say: (l) => said.push(l), service: null, ask: async () => "pac_synthetic-token-0123456789abcdef", waitMs: 5000 });
      expect(await apart("http://hub.example.com")).toBe(1);
      expect(said.pop()).toContain("not done: hub: ");
      // It is asked there, not at the relay's address.
      const hub = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => (new URL(req.url).pathname === "/v1/hello" ? Response.json({ contract: 0 }) : new Response("", { status: 500 })) });
      expect(await apart(`http://127.0.0.1:${hub.port}`)).toBe(1);
      expect(said.pop()).toContain("the hub is too old for this daemon");
      await hub.stop(true);
      expect(await keyed("", "relay", "off")).toBe(0);
      expect(said.pop()).toBe("no longer reachable through a relay");
      expect(asked).toEqual(Array(3).fill("the relay's key, or its hub's token: "));
    } finally {
      await relay.stop();
    }
    // One run by hand meanwhile sees it and leaves.
    const second = Bun.spawnSync([process.execPath, main, "--home", home]);
    expect([second.exitCode, second.stdout.toString()]).toEqual([0, `another daemon runs on ${home}\n`]);
    // The app can start the same program again.
    expect(JSON.parse(readFileSync(join(home, "launch.json"), "utf8"))).toEqual({ script: main });
    // The app may bring a newer program: that one takes the place of the one that runs.
    expect(await run("restart")).toBe(0);
    const other = await runningDaemon(home);
    expect(other!.pid).not.toBe(on!.pid);
    expect(await run("stop")).toBe(0);
    expect(await runningDaemon(home)).toBe(null);
    expect(await run("pair")).toBe(1);
    expect(said.pop()).toBe("it does not run");
    expect(said).toEqual(["it does not run", "not a service", `running at ${on!.url} (${on!.pid})`, `running at ${on!.url} (${on!.pid})`, `running at ${other!.url} (${other!.pid})`, "stopped"]);
    expect(await run("dance")).toBe(null);
  }, 30_000);

  test("one that does not come up is said, with where to look", async () => {
    const said: string[] = [];
    expect(await cli(["start"], { home, say: (l) => said.push(l), command: ["true"], service: null, spawn: () => {}, waitMs: 50 })).toBe(1);
    expect(said).toEqual([`it did not come up; see ${logPath(home)}`]);
  });
});

test("the program is itself when compiled, else bun on its source; only the latter is written down", () => {
  expect(selfCommand("/opt/pa-homed", "/$bunfs/root/pa-homed")).toEqual(["/opt/pa-homed"]);
  expect(selfCommand("/usr/bin/bun", "/src/main.ts")).toEqual(["/usr/bin/bun", "/src/main.ts"]);
  writeLaunch(home, ["/opt/pa-homed"]);
  expect(existsSync(join(home, "launch.json"))).toBe(false);
});

test("the login shell's PATH comes after what is there; a shell that says nothing is no harm", async () => {
  expect(joinPath("/usr/bin:/bin", "/home/x/.local/bin:/bin")).toBe("/usr/bin:/bin:/home/x/.local/bin");
  expect(joinPath("/bin", null)).toBe("/bin");
  expect(await shellPath("/bin/sh")).toContain("/");
  expect(await shellPath("/nowhere/sh")).toBe(null);
});

test("the login shell's PATH is taken when it is said, past what a profile prints and leaves running", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pa-shell-"));
  try {
    // A profile that says a PATH of its own, then starts something that keeps the output open.
    const shell = join(dir, "sh");
    writeFileSync(shell, `#!/bin/sh\necho PATH=/from/the/profile\nPATH=/from/the/shell:/usr/bin:/bin\nexport PATH\nsh -c "$2"\nsleep 30 &\n`, { mode: 0o755 });
    const started = Date.now();
    expect(await shellPath(shell, 10_000)).toBe("/from/the/shell:/usr/bin:/bin");
    expect(Date.now() - started).toBeLessThan(5_000);
    // One that never ends gives what it said before the time is up.
    writeFileSync(shell, `#!/bin/sh\nPATH=/slow:/usr/bin:/bin\nexport PATH\nsh -c "$2"\nexec sleep 30\n`, { mode: 0o755 });
    expect(await shellPath(shell, 1_000)).toBe("/slow:/usr/bin:/bin");
    // Without SHELL (as the app starts the daemon), the one passwd names; on a Mac, Directory Services', else zsh.
    writeFileSync(join(dir, "passwd"), "root:x:0:0::/root:/bin/sh\nowner:x:501:20::/home/owner:/usr/bin/fish\nnobody:x:65534:65534::/:\n");
    expect(loginShell(501, join(dir, "passwd"), "linux")).toBe("/usr/bin/fish");
    expect(loginShell(65534, join(dir, "passwd"), "linux")).toBe(undefined);
    expect(loginShell(501, join(dir, "nowhere"), "darwin", () => "/opt/homebrew/bin/fish")).toBe("/opt/homebrew/bin/fish");
    expect(loginShell(501, join(dir, "nowhere"), "darwin", () => undefined)).toBe("/bin/zsh");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the log is the owner's alone and does not grow without end", () => {
  const log = openLog(home, { max: 100, echo: () => {}, now: () => new Date(0) });
  for (let i = 0; i < 8; i++) log(`line ${i}`);
  expect(statSync(logPath(home)).mode & 0o777).toBe(0o600);
  expect(readFileSync(`${logPath(home)}.1`, "utf8")).toContain("1970-01-01T00:00:00.000Z line 0\n");
  expect(readFileSync(logPath(home), "utf8").length + readFileSync(`${logPath(home)}.1`, "utf8").length).toBeLessThan(300);
});

describe("as a service", () => {
  const command = ["/opt/my apps/pa-homed", "--home", "/home/x/50%/$dir"];
  const record = (fails: RegExp = /^$/) => {
    const ran: string[] = [];
    const run = async (c: string, args: string[], env?: Record<string, string>) => {
      const line = [c, ...args].join(" ");
      ran.push(line);
      if (c === "systemctl") expect(env?.XDG_RUNTIME_DIR).toBe("/run/user/501");
      return fails.test(line) ? { ok: false, output: "no bus" } : { ok: true, output: "" };
    };
    return { ran, run };
  };

  test("systemd: written, enabled and started; taken away again", async () => {
    const { ran, run } = record();
    const s = service({ platform: "linux", userHome: home, uid: 501, env: {}, run })!;
    expect([s.installed(), await s.uninstall()]).toEqual([false, false]);
    await s.install(command);
    expect(s.path).toBe(join(home, ".config/systemd/user/pa-home.service"));
    expect(readFileSync(s.path, "utf8")).toContain('ExecStart="/opt/my apps/pa-homed" "--home" "/home/x/50%%/$$dir"\n');
    expect([s.installed(), s.current(command), s.current(["other"])]).toEqual([true, true, false]);
    expect(ran).toEqual(["show-environment", "daemon-reload", "enable pa-home.service", "restart pa-home.service"].map((x) => `systemctl --user ${x}`));
    expect(await s.uninstall()).toBe(true);
    expect(s.installed()).toBe(false);
    expect(ran.slice(4)).toEqual(["systemctl --user disable --now pa-home.service", "systemctl --user daemon-reload"]);
  });

  test("systemd without a user bus: nothing is written", async () => {
    const s = service({ platform: "linux", userHome: home, uid: 501, env: {}, run: record(/show-environment/).run })!;
    expect(s.install(command)).rejects.toThrow("no bus");
    expect(s.installed()).toBe(false);
  });

  test("launchd: the agent's file, loaded into the owner's session", async () => {
    // Nothing loaded yet: taking it out fails, and that is no failure.
    const { ran, run } = record(/bootout/);
    const s = service({ platform: "darwin", userHome: home, uid: 501, run })!;
    await s.install(["/opt/a&b/pa-homed", "--home", "/x"]);
    expect(s.path).toBe(join(home, `Library/LaunchAgents/${LABEL}.plist`));
    expect(readFileSync(s.path, "utf8")).toContain("<string>/opt/a&amp;b/pa-homed</string>\n    <string>--home</string>");
    expect(ran).toEqual([`launchctl bootout gui/501/${LABEL}`, `launchctl bootstrap gui/501 ${s.path}`]);
    await s.start();
    expect(ran.at(-1)).toBe(`launchctl kickstart gui/501/${LABEL}`);
    expect(await s.uninstall()).toBe(true);
    expect(s.installed()).toBe(false);
  });

  test("from the next login on, without touching the one that runs", async () => {
    const linux = record();
    const s = service({ platform: "linux", userHome: home, uid: 501, env: {}, run: linux.run })!;
    await s.atLogin(null);
    await s.atLogin(command);
    expect([s.installed(), s.current(command)]).toEqual([true, true]);
    await s.atLogin(null);
    expect(s.installed()).toBe(false);
    expect(linux.ran).toEqual(["show-environment", "daemon-reload", "enable pa-home.service", "disable pa-home.service", "daemon-reload"].map((x) => `systemctl --user ${x}`));
    const mac = record();
    const l = service({ platform: "darwin", userHome: home, uid: 501, run: mac.run })!;
    await l.atLogin(command);
    expect(l.current(command)).toBe(true);
    await l.atLogin(null);
    expect([l.installed(), mac.ran]).toEqual([false, []]);
    const none = service({ platform: "linux", userHome: home, uid: 501, env: {}, run: record(/show-environment/).run })!;
    await expect(none.atLogin(command)).rejects.toThrow("no bus");
    expect(none.installed()).toBe(false);
  });

  test("launchd: one from before the app's id is still a service, and gets the new name", async () => {
    const dir = join(home, "Library/LaunchAgents");
    const old = join(dir, `${LABEL_BEFORE}.plist`);
    const begin = () => (mkdirSync(dir, { recursive: true }), writeFileSync(old, "x"));
    const { ran, run } = record();
    const s = service({ platform: "darwin", userHome: home, uid: 501, run })!;
    begin();
    expect([s.installed(), s.current(command)]).toEqual([true, false]);
    await s.install(command);
    expect([s.current(command), existsSync(old)]).toEqual([true, false]);
    expect(ran).toEqual([`launchctl bootout gui/501/${LABEL_BEFORE}`, `launchctl bootout gui/501/${LABEL}`, `launchctl bootstrap gui/501 ${s.path}`]);
    begin();
    await s.atLogin(null);
    expect(s.installed()).toBe(false);
    expect(ran.length).toBe(3);
    begin();
    expect(await s.uninstall()).toBe(true);
    expect(existsSync(old)).toBe(false);
  });

  test("elsewhere there is none", () => expect(service({ platform: "win32", userHome: home, uid: 0 })).toBe(null));

  test("start goes by the service where there is one, and writes it again when the program moved", async () => {
    const did: string[] = [];
    const fake = (current: boolean, ok = true): Service => ({
      kind: "systemd",
      path: "/unit",
      installed: () => true,
      current: () => current,
      atLogin: async () => {},
      start: async () => void (ok ? did.push("start") : (() => { throw new Error("masked"); })()),
      install: async (c) => void did.push(`install ${c.join(" ")}`),
      uninstall: async () => true,
    });
    const start = (s: Service) => cli(["start"], { home, say: (l) => did.push(l), command: ["pa-homed"], service: s, spawn: () => void did.push("spawn"), waitMs: 1 });
    await start(fake(true));
    await start(fake(false));
    await start(fake(true, false));
    const lost = `it did not come up; see ${logPath(home)}`;
    expect(did).toEqual(["start", lost, `install pa-homed --home ${home}`, lost, "the service did not start it: masked", "spawn", lost]);
  });

  test("both files say what they should", () => {
    expect(systemdUnit(["/a"])).toContain("Restart=on-failure");
    expect(launchdPlist(["/a"])).toContain("<key>SuccessfulExit</key>\n    <false/>");
  });
});
