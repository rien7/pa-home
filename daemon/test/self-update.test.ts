// The app a daemon came with, updated when asked from any computer: by the app
// open there, by the app started to, or by the daemon on a computer without a
// desktop. Keys, packages and the update source are made up here.
import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSelfUpdate, installedApp, type Installed, later, platformKey, type SelfUpdate, type SelfUpdateOptions, signedBy, type Started } from "../src/self-update.ts";
import { createDesk, type Desk } from "../src/desk.ts";
import { createRuntimes } from "../src/runtimes.ts";
import { managedBy } from "../src/service.ts";
import { makePlace, type Place, until } from "./place.ts";

const ID = "com.example.pahome";
const keys = () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pub = (publicKey.export({ format: "der", type: "spki" }) as Buffer).subarray(12).toString("base64");
  const signed = (body: string) => sign(null, Buffer.concat([Buffer.from("nsh-updater-manifest\0"), Buffer.from(body)]), privateKey).toString("base64");
  return { pub, signed };
};

/** An app as `nsh package` lays it out on Linux, at `version`. */
function linuxApp(dir: string, version: string, url: string, pub: string): string {
  const root = join(dir, "pa-home");
  const bin = join(root, "nsh", "assets", "bin", "linux");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "pa-homed"), "#!/bin/sh\n");
  chmodSync(join(bin, "pa-homed"), 0o755);
  writeFileSync(join(root, "nsh", "assets", "nsh-updater.json"), JSON.stringify({ id: ID, version, name: "pa-home", url, publicKey: pub, build: 1 }));
  writeFileSync(join(root, "pahome"), "#!/bin/sh\n");
  chmodSync(join(root, "pahome"), 0o755);
  writeFileSync(join(root, `${ID}.desktop`), "[Desktop Entry]\nType=Application\nName=pa-home\nExec=pahome\n");
  return root;
}

describe("the app a daemon is in", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("is found from where the daemon runs, on Linux and on macOS; one from source, or without an update source, is none", () => {
    dir = mkdtempSync(join(tmpdir(), "pa-update-"));
    const root = linuxApp(dir, "1.0.0", "https://updates.example.com/latest.json", "a2V5");
    const daemon = join(root, "nsh", "assets", "bin", "linux", "pa-homed");
    expect(installedApp(daemon, "linux")).toEqual({ os: "linux", root, daemon, config: join(root, "nsh", "assets", "nsh-updater.json"), id: ID, version: "1.0.0", url: "https://updates.example.com/latest.json", publicKey: "a2V5", program: join(root, "pahome") });

    const app = join(dir, "pa-home.app");
    const assets = join(app, "Contents", "Resources", "nsh", "assets");
    mkdirSync(join(assets, "bin", "macos"), { recursive: true });
    writeFileSync(join(assets, "nsh-updater.json"), JSON.stringify({ id: ID, version: "1.0.0", url: "https://u.example.com/latest.json", publicKey: "a2V5" }));
    writeFileSync(join(app, "Contents", "Info.plist"), "<plist><dict><key>CFBundleExecutable</key>\n  <string>pahome</string></dict></plist>");
    expect(installedApp(join(assets, "bin", "macos", "pa-homed"), "darwin")).toMatchObject({ os: "macos", root: app, program: join(app, "Contents", "MacOS", "pahome") });

    expect(installedApp("/usr/local/bin/bun", "linux")).toBeNull();
    rmSync(join(root, "nsh", "assets", "nsh-updater.json"));
    expect(installedApp(daemon, "linux")).toBeNull();
  });

  test("versions are compared part by part, a prerelease before its release", () => {
    expect(later("1.10.0", "1.9.3")).toBe(true);
    expect(later("1.9.3", "1.10.0")).toBe(false);
    expect(later("1.2.0", "1.2.0")).toBe(false);
    expect(later("1.2.0", "1.2.0-rc.1")).toBe(true);
    expect(later("1.2.0-rc.2", "1.2.0-rc.1")).toBe(true);
    expect(later("2", "1.99.99")).toBe(true);
  });

  test("a manifest is taken only with the key's signature over it, as nsh makes it", () => {
    const k = keys();
    const body = JSON.stringify({ id: ID, version: "1.1.0", platforms: {} });
    expect(signedBy(Buffer.from(body), k.signed(body), k.pub)).toBe(true);
    expect(signedBy(Buffer.from(body.replace("1.1.0", "9.9.9")), k.signed(body), k.pub)).toBe(false);
    expect(signedBy(Buffer.from(body), keys().signed(body), k.pub)).toBe(false);
    expect(signedBy(Buffer.from(body), "not base64 at all", k.pub)).toBe(false);
  });

  test("the service manager is told by what it sets in the environment", () => {
    expect(managedBy({ INVOCATION_ID: "abc" })).toBe("systemd");
    expect(managedBy({ XPC_SERVICE_NAME: "com.rien7.pahome.daemon" })).toBe("launchd");
    expect(managedBy({ XPC_SERVICE_NAME: "0" })).toBeNull();
    expect(managedBy({})).toBeNull();
  });
});

describe("an update asked for", () => {
  let dir: string;
  let server: ReturnType<typeof Bun.serve>;
  let u: SelfUpdate;
  let replaced: number;
  /** What the update source holds; `tamper`: the archive is not what the manifest says. */
  let feed: Record<string, string | Uint8Array<ArrayBuffer>>;
  const k = keys();

  /** An update source with `version` in it, and the app at 1.0.0 here. */
  const begin = (version = "1.1.0", o: { tamper?: true; id?: string } = {}) => {
    dir = mkdtempSync(join(tmpdir(), "pa-update-"));
    feed = {};
    server = Bun.serve({
      port: 0,
      fetch(req) {
        const it = feed[new URL(req.url).pathname.slice(1)];
        return it === undefined ? new Response("no", { status: 404 }) : new Response(it as BodyInit);
      },
    });
    const url = `http://127.0.0.1:${server.port}/latest.json`;
    const next = mkdtempSync(join(tmpdir(), "pa-update-next-"));
    linuxApp(next, version, url, k.pub);
    writeFileSync(join(next, "pa-home", "new"), version);
    const file = `pa-home-${version}-linux-x86_64.tar.gz`;
    spawnSync("tar", ["-czf", join(next, file), "-C", next, "pa-home"]);
    const archive = new Uint8Array(readFileSync(join(next, file)));
    rmSync(next, { recursive: true, force: true });
    feed[file] = o.tamper ? archive.slice(0, -1) : archive;
    const body = JSON.stringify({ id: o.id ?? ID, version, notes: "提醒可以按周重复了", platforms: { [platformKey("linux", "x64")]: { url: file, sha256: createHash("sha256").update(archive).digest("hex"), size: archive.length } } });
    feed["latest.json"] = body;
    feed["latest.json.sig"] = k.signed(body);
    const root = linuxApp(join(dir, "apps"), "1.0.0", url, k.pub);
    return installedApp(join(root, "nsh", "assets", "bin", "linux", "pa-homed"), "linux")!;
  };
  const make = (installed: Installed | null, o: Partial<SelfUpdateOptions> = {}) => {
    replaced = 0;
    u = createSelfUpdate({ installed, home: dir, appOpen: () => false, replace: async () => void replaced++, env: {}, arch: "x64", firstMs: 1e9, askMs: 200, appMs: 2000, ...o });
    return u;
  };
  const view = () => u.view()!;
  afterEach(() => {
    u?.close();
    server?.stop(true);
    rmSync(dir, { recursive: true, force: true });
  });

  test("nothing newer known, nothing to put in: it is refused, and without an update source it is not there at all", async () => {
    const installed = begin("1.0.0");
    make(installed);
    expect(view()).toEqual({ by: "self" });
    await u.look();
    expect(view().newer).toBeUndefined();
    expect(view().lookedAt).toBeNumber();
    expect(() => u.install()).toThrow("nothing newer");
    u.close();
    make(null);
    expect(u.view()).toBeUndefined();
    await expect(u.look()).rejects.toThrow("takes no updates");
  });

  test("on a computer without a desktop the daemon gets it, checks it, swaps it in and is replaced", async () => {
    const installed = begin();
    make(installed);
    await u.look();
    expect(view().newer).toEqual({ version: "1.1.0", notes: "提醒可以按周重复了" });
    expect(u.install()).toEqual({ from: "1.0.0", to: "1.1.0" });
    expect(() => u.install()).toThrow("under way");
    await until(async () => replaced === 1, "it is replaced");
    expect(readFileSync(join(installed.root, "new"), "utf8")).toBe("1.1.0");
    expect(JSON.parse(readFileSync(installed.config, "utf8")).version).toBe("1.1.0");
    // Nothing is left beside it, nor in the daemon's directory.
    expect(readdirSync(join(dir, "apps"))).toEqual(["pa-home"]);
    expect(readdirSync(join(dir, "update"))).toEqual([]);
    expect(view().failed).toBeUndefined();
  });

  test("a download that is not what the manifest says, or a manifest not signed by the app's key, leaves the app as it is", async () => {
    let installed = begin("1.1.0", { tamper: true });
    make(installed);
    await u.look();
    u.install();
    await until(async () => !!view().failed, "it did not work");
    expect(view().failed).toMatchObject({ step: "getting", detail: "the download is not what the manifest says" });
    expect(view().doing).toBeUndefined();
    expect(existsSync(join(installed.root, "new"))).toBe(false);
    expect(replaced).toBe(0);
    u.close();
    server.stop(true);
    rmSync(dir, { recursive: true, force: true });

    installed = begin();
    feed["latest.json.sig"] = keys().signed(feed["latest.json"] as string);
    make(installed);
    await u.look();
    expect(view()).toMatchObject({ failed: { step: "looking", detail: "the manifest is not signed by this app's key" } });
    expect(view().newer).toBeUndefined();
  });

  test("a manifest of another app is not taken", async () => {
    make(begin("1.1.0", { id: "com.example.other" }));
    await u.look();
    expect(view().failed?.detail).toBe("the manifest is for com.example.other");
  });

  test("where there is a desktop, the app is started to update itself, and the daemon is replaced once it is in", async () => {
    const installed = begin();
    const started: string[][] = [];
    const start = (program: string, args: string[]): Started => {
      started.push([program, ...args]);
      // As nsh does: the new one is in when it has quit.
      const c = JSON.parse(readFileSync(installed.config, "utf8"));
      writeFileSync(installed.config, JSON.stringify({ ...c, version: "1.1.0" }));
      return { exited: Promise.resolve(0), kill() {} };
    };
    make(installed, { env: { DISPLAY: ":0" }, start });
    expect(view().by).toBe("app");
    await u.look();
    u.install();
    await until(async () => replaced === 1, "it is replaced");
    expect(started).toEqual([[installed.program!, "--update"]]);
  });

  test("an app that ends without putting it in says why, and nothing is replaced", async () => {
    const installed = begin();
    let end!: (code: number) => void;
    make(installed, { by: "app", start: () => ({ exited: new Promise((r) => (end = r)), kill() {} }) });
    await u.look();
    u.install();
    await until(async () => view().doing?.step === "app", "the app is at it");
    u.appSaid("failed", "could not reach the update source");
    end(0);
    await until(async () => !!view().failed, "it did not work");
    expect(view().failed).toMatchObject({ step: "app", detail: "could not reach the update source" });
    expect(replaced).toBe(0);
  });

  test("an app open here is asked first: one that takes it does it, one that cannot leaves it to the daemon", async () => {
    let installed = begin();
    make(installed, { appOpen: () => true });
    await u.look();
    u.install();
    await until(async () => view().doing?.step === "asking", "the app is asked");
    u.appSaid("taken");
    await until(async () => view().doing?.step === "app", "the app does it");
    // It replaces the daemon itself when it is back; until then nothing is put in here.
    expect(existsSync(join(installed.root, "new"))).toBe(false);
    u.appSaid("failed", "the directory is locked");
    await until(async () => !!view().failed, "it did not work");
    expect(view().failed).toMatchObject({ step: "app", detail: "the directory is locked" });
    expect(replaced).toBe(0);
    u.close();
    server.stop(true);
    rmSync(dir, { recursive: true, force: true });

    installed = begin();
    make(installed, { appOpen: () => true });
    await u.look();
    u.install();
    await until(async () => view().doing?.step === "asking", "the app is asked");
    u.appSaid("cannot");
    await until(async () => replaced === 1, "the daemon does it");
    expect(readFileSync(join(installed.root, "new"), "utf8")).toBe("1.1.0");
  });

  test("an app open here that does not answer is not waited for", async () => {
    const installed = begin();
    make(installed, { appOpen: () => true, askMs: 50 });
    await u.look();
    u.install();
    await until(async () => replaced === 1, "the daemon does it");
    expect(readFileSync(join(installed.root, "new"), "utf8")).toBe("1.1.0");
  });

  test("it is looked for by itself after the daemon came up", async () => {
    make(begin(), { firstMs: 10 });
    await until(async () => !!view().newer, "it is found");
    expect(view().newer?.version).toBe("1.1.0");
  });
});

describe("updates on the desk", () => {
  let place: Place;
  let desk: Desk;
  afterEach(async () => {
    await desk.close();
    place.gone();
  });

  test("are in the snapshot, asked for from any device, noted in the owner's log; only the app here says what it did", async () => {
    place = makePlace();
    const host = place.host();
    const heard: string[] = [];
    let newer = false;
    const updates: SelfUpdate = {
      view: () => ({ by: "self", ...(newer ? { newer: { version: "1.1.0" } } : {}) }),
      on: () => () => {},
      look: async () => void (newer = true),
      install: () => ({ from: "1.0.0", to: "1.1.0" }),
      appSaid: (said, detail) => void heard.push(`${said}${detail ? ` ${detail}` : ""}`),
      close() {},
    };
    desk = createDesk({ host, updates, runtimes: createRuntimes({ list: [] }), settleMs: 5, tickMs: 50 });
    expect((await desk.snapshot()).host.update).toEqual({ by: "self" });
    expect(await desk.command({ kind: "update_look" }, 3)).toEqual({ ok: true });
    await until(async () => (await desk.snapshot()).host.update?.newer?.version === "1.1.0", "it is shown");
    expect(await desk.command({ kind: "update_install" }, 3)).toEqual({ ok: true });
    expect((await desk.actions())[0]?.did).toEqual({ kind: "update_install", from: "1.0.0", to: "1.1.0" });
    expect(await desk.command({ kind: "update_app", said: "taken" }, 3)).toMatchObject({ ok: false, code: "invalid" });
    expect(await desk.command({ kind: "update_app", said: "failed", detail: "the directory is locked" })).toEqual({ ok: true });
    expect(heard).toEqual(["failed the directory is locked"]);
  });

  test("a daemon that takes none refuses them", async () => {
    place = makePlace();
    desk = createDesk({ host: place.host(), runtimes: createRuntimes({ list: [] }), settleMs: 5, tickMs: 50 });
    expect((await desk.snapshot()).host.update).toBeUndefined();
    expect(await desk.command({ kind: "update_install" })).toMatchObject({ ok: false, code: "unsupported" });
  });
});
