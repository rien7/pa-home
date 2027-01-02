// The app this daemon came with, and putting a newer one in its place, asked
// for from any computer (`update_install`). nsh updates an app itself
// (`nsh/updater`): an app open here is asked to; else, where there is a
// desktop to start it on, it is started to (`--update`: no window, and it
// quits once the new one is staged). On a computer without one the daemon does
// what nsh does on Linux: the signed manifest, the archive checked as it comes,
// unpacked beside the app and swapped in by two renames. Either way this daemon
// is replaced after by the one that came with the new app.

import { spawn } from "node:child_process";
import { createHash, createPublicKey, verify } from "node:crypto";
import { accessSync, constants, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import type { UpdateStep, UpdateView } from "../../protocol/src/index.ts";
import { Refused } from "./refused.ts";

/** A packaged daemon: `<app>/…/nsh/assets/bin/<os>/pa-homed`, with what nsh wrote of the app's updates in `assets`. */
export interface Installed {
  os: "linux" | "macos";
  /** What an update replaces: the app's directory, or its `.app`. */
  root: string;
  /** The daemon's program, under `root`. */
  daemon: string;
  /** `nsh-updater.json`, under `root`. */
  config: string;
  id: string;
  version: string;
  /** The manifest's address (`latest.json`), and the key it is signed with. */
  url: string;
  publicKey: string;
  /** The app's program, to start it with `--update`; null: none was found. */
  program: string | null;
}

const text = (path: string) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};

/** What `config` says; null: it is not nsh's update configuration. */
function configAt(path: string): Pick<Installed, "id" | "version" | "url" | "publicKey"> | null {
  try {
    const c = JSON.parse(text(path) ?? "") as Record<string, unknown>;
    const { id, version, url, publicKey } = c;
    return typeof id === "string" && typeof version === "string" && typeof url === "string" && url && typeof publicKey === "string" && publicKey ? { id, version, url, publicKey } : null;
  } catch {
    return null;
  }
}

/** The app this daemon is in; null: it runs from its source, or the package names no update source. */
export function installedApp(execPath = process.execPath, platform = process.platform): Installed | null {
  const os = platform === "darwin" ? "macos" : platform === "linux" ? "linux" : null;
  const bin = dirname(execPath);
  const assets = dirname(dirname(bin));
  const resources = dirname(assets);
  if (!os || basename(bin) !== os || basename(dirname(bin)) !== "bin" || basename(assets) !== "assets" || basename(resources) !== "nsh") return null;
  const config = join(assets, "nsh-updater.json");
  const said = configAt(config);
  if (!said) return null;
  // macOS: `<name>.app/Contents/Resources/nsh`.
  const root = os === "macos" ? dirname(dirname(dirname(resources))) : dirname(resources);
  if (os === "macos" && !root.endsWith(".app")) return null;
  return { os, root, daemon: execPath, config, ...said, program: programOf(os, root) };
}

/** The app's own program: the one its `.desktop` file starts, or its bundle's executable. */
function programOf(os: Installed["os"], root: string): string | null {
  if (os === "macos") {
    const name = /<key>CFBundleExecutable<\/key>\s*<string>([^<]+)<\/string>/.exec(text(join(root, "Contents", "Info.plist")) ?? "")?.[1];
    return name ? join(root, "Contents", "MacOS", name) : null;
  }
  try {
    const desktop = readdirSync(root).find((f) => f.endsWith(".desktop"));
    const exec = desktop && /^Exec=(\S+)/m.exec(text(join(root, desktop)) ?? "")?.[1];
    return exec ? (exec.startsWith("/") ? exec : join(root, exec)) : null;
  } catch {
    return null;
  }
}

/** Whether `a` is a later version than `b`: numbers part by part; a prerelease (`-rc.1`) comes before its release. */
export function later(a: string, b: string): boolean {
  const parts = (v: string) => {
    const [main = "", pre = ""] = v.trim().replace(/^v/, "").split(/-(.*)/s);
    return { nums: main.split(".").map((n) => Number.parseInt(n, 10) || 0), pre };
  };
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d) return d > 0;
  }
  if (!x.pre || !y.pre) return !x.pre && !!y.pre;
  return x.pre > y.pre;
}

/** Keeps a manifest's signature from being good for anything else the key signs (nsh-updater's `CONTEXT`). */
const CONTEXT = Buffer.from("nsh-updater-manifest\0");
/** What comes before an Ed25519 key's 32 bytes in DER. */
const ED25519_SPKI = Buffer.from("302a300506032b6570032100", "hex");

/** Whether `signature` (base64, as `latest.json.sig` has it) is the key's over `manifest`. */
export function signedBy(manifest: Uint8Array, signature: string, publicKey: string): boolean {
  try {
    const raw = Buffer.from(publicKey.trim(), "base64");
    if (raw.length !== 32) return false;
    const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI, raw]), format: "der", type: "spki" });
    return verify(null, Buffer.concat([CONTEXT, manifest]), key, Buffer.from(signature.trim(), "base64"));
  } catch {
    return false;
  }
}

export interface Manifest {
  id: string;
  version: string;
  notes?: string;
  platforms: Record<string, { url: string; sha256: string; size: number }>;
}

/** nsh's name for this machine's kind in a manifest. */
export const platformKey = (os: Installed["os"], arch: string = process.arch) => `${os}-${arch === "x64" ? "x86_64" : arch === "arm64" ? "aarch64" : arch}`;

/** A program started for the update; `exited`: its exit code, null when a signal ended it. */
export interface Started {
  exited: Promise<number | null>;
  kill(): void;
}

const startProgram = (program: string, args: string[], cwd: string): Started => {
  const child = spawn(program, args, { stdio: "ignore", cwd });
  return {
    exited: new Promise((done) => {
      child.on("exit", (code) => done(code));
      child.on("error", () => done(-1));
    }),
    kill: () => child.kill(),
  };
};

export interface SelfUpdateOptions {
  installed: Installed | null;
  /** The daemon's directory: the archive is got into it. */
  home: string;
  /** Whether the app is open on this computer (connected with this daemon's own token). */
  appOpen: () => boolean;
  /** Once the new app is in: this daemon ends when what is under way is over, and the new one takes its place. */
  replace: () => Promise<void>;
  /** Default: `app` on macOS and where there is a display, else `self`. */
  by?: UpdateView["by"];
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  start?: (program: string, args: string[], cwd: string) => Started;
  now?: () => number;
  log?: (line: string) => void;
  arch?: string;
  /** The first look, after the daemon came up; then every `everyMs`. */
  firstMs?: number;
  everyMs?: number;
  /** How long an app open here has to say it takes the update, and how long an app has to put one in. */
  askMs?: number;
  appMs?: number;
  /** How long the archive has to come. */
  getMs?: number;
}

export interface SelfUpdate {
  /** Undefined: this daemon takes no updates. */
  view(): UpdateView | undefined;
  on(listener: () => void): () => void;
  look(): Promise<void>;
  /** Begins it, when it can be begun; what comes of it is in `view`. What it goes from and to. */
  install(): { from: string; to: string };
  appSaid(said: "taken" | "cannot" | "failed", detail?: string): void;
  close(): void;
}

const said = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

export function createSelfUpdate(o: SelfUpdateOptions): SelfUpdate {
  const now = o.now ?? Date.now;
  const log = o.log ?? (() => {});
  const get = o.fetch ?? fetch;
  const env = o.env ?? process.env;
  const it = o.installed;
  const by: UpdateView["by"] = o.by ?? (it?.os === "macos" || env.DISPLAY || env.WAYLAND_DISPLAY ? "app" : "self");
  const listeners = new Set<() => void>();
  let newer: UpdateView["newer"];
  let lookedAt: number | undefined;
  let doing: UpdateView["doing"];
  let failed: UpdateView["failed"];
  /** What the app here last said, and who waits to hear it. */
  let heard: ((x: { said: "taken" | "cannot" | "failed"; detail?: string }) => void) | null = null;
  let appDetail: string | undefined;
  let closed = false;

  const changed = () => {
    for (const l of listeners) l();
  };
  const step = (s: UpdateStep, share?: number) => {
    doing = { step: s, since: doing?.step === s ? doing.since : now(), ...(share === undefined ? {} : { share }) };
    changed();
  };
  const fail = (s: UpdateStep, detail: string) => {
    doing = undefined;
    failed = { at: now(), step: s, detail };
    log(`update: ${s}: ${detail}`);
    changed();
  };

  /** The manifest, when it is signed and for this app. */
  const manifest = async (): Promise<Manifest> => {
    const at = it!.url;
    const [body, sig] = await Promise.all(
      [at, `${at}.sig`].map(async (url) => {
        const res = await get(url, { signal: AbortSignal.timeout(30_000) });
        if (!res.ok) throw new Error(`${basename(new URL(url).pathname)}: HTTP ${res.status}`);
        return new Uint8Array(await res.arrayBuffer());
      }),
    );
    if (!signedBy(body!, new TextDecoder().decode(sig!), it!.publicKey)) throw new Error("the manifest is not signed by this app's key");
    const m = JSON.parse(new TextDecoder().decode(body!)) as Manifest;
    if (m.id !== it!.id) throw new Error(`the manifest is for ${m.id}`);
    return m;
  };
  /** Asks the update source; the manifest when it has a newer one. */
  const lookNow = async (): Promise<Manifest | null> => {
    const m = await manifest();
    lookedAt = now();
    newer = later(m.version, it!.version) ? { version: m.version, ...(m.notes ? { notes: m.notes } : {}) } : undefined;
    changed();
    return newer ? m : null;
  };

  const waitFor = <T>(p: Promise<T>, ms: number): Promise<T | "late"> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([p, new Promise<"late">((r) => (timer = setTimeout(() => r("late"), ms)))]).finally(() => clearTimeout(timer));
  };

  /** Gets the archive into the daemon's directory, checked against the manifest as it comes. */
  const getArchive = async (m: Manifest): Promise<string> => {
    const entry = m.platforms[platformKey(it!.os, o.arch)];
    if (!entry) throw new Error(`the update has nothing for ${platformKey(it!.os, o.arch)}`);
    const url = new URL(entry.url, it!.url).toString();
    const dir = join(o.home, "update");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, basename(new URL(url).pathname) || "update.tar.gz");
    const res = await get(url, { signal: AbortSignal.timeout(o.getMs ?? 30 * 60_000) });
    if (!res.ok || !res.body) throw new Error(`${basename(file)}: HTTP ${res.status}`);
    const hash = createHash("sha256");
    const out = Bun.file(file).writer();
    let got = 0;
    let shown = -1;
    try {
      for await (const chunk of res.body) {
        got += chunk.length;
        if (got > entry.size) throw new Error("the download is larger than the manifest says");
        hash.update(chunk);
        out.write(chunk);
        const share = Math.floor((got / entry.size) * 100);
        if (share !== shown) step("getting", (shown = share) / 100);
      }
    } finally {
      await out.end();
    }
    if (got !== entry.size || hash.digest("hex") !== entry.sha256) {
      rmSync(file, { force: true });
      throw new Error("the download is not what the manifest says");
    }
    return file;
  };

  /** Unpacks it beside the app, checks it, and swaps it in by two renames; the old one back if the second fails. */
  const putIn = async (archive: string, version: string) => {
    const parent = dirname(it!.root);
    const name = basename(it!.root);
    const scratch = join(parent, `.${name}.update-${process.pid}`);
    rmSync(scratch, { recursive: true, force: true });
    mkdirSync(scratch);
    try {
      const tar = spawn("tar", ["-xzf", archive, "-C", scratch], { stdio: ["ignore", "ignore", "pipe"] });
      let err = "";
      tar.stderr.on("data", (d) => (err += d));
      const code = await new Promise<number | null>((done) => {
        tar.on("exit", done);
        tar.on("error", () => done(-1));
      });
      if (code !== 0) throw new Error(`it did not unpack: ${err.trim().slice(0, 200) || `tar ${code}`}`);
      const entries = readdirSync(scratch);
      if (entries.length !== 1) throw new Error("the archive does not hold one app");
      const fresh = join(scratch, entries[0]!);
      accessSync(join(fresh, relative(it!.root, it!.daemon)), constants.X_OK);
      const c = configAt(join(fresh, relative(it!.root, it!.config)));
      if (c?.id !== it!.id || c.version !== version) throw new Error(`the archive holds ${c ? `${c.id} ${c.version}` : "no app"}`);
      const old = join(parent, `.${name}.old-${process.pid}`);
      rmSync(old, { recursive: true, force: true });
      renameSync(it!.root, old);
      try {
        renameSync(fresh, it!.root);
      } catch (e) {
        renameSync(old, it!.root);
        throw e;
      }
      rmSync(old, { recursive: true, force: true });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
      rmSync(archive, { force: true });
    }
  };

  /** Tells the app open here to update itself: whether it did. Null: it cannot, or did not answer. */
  const askApp = async (): Promise<boolean | null> => {
    step("asking");
    const answer = await waitFor(new Promise<{ said: "taken" | "cannot" | "failed"; detail?: string }>((r) => (heard = r)), o.askMs ?? 10_000);
    heard = null;
    if (answer === "late" || answer.said === "cannot") return null;
    if (answer.said === "failed") return fail("app", answer.detail ?? ""), false;
    // It goes on there, and replaces this daemon when it is back: only how long it takes is for this one to see.
    step("app");
    const over = await waitFor(new Promise<{ said: "taken" | "cannot" | "failed"; detail?: string }>((r) => (heard = (x) => x.said === "failed" && r(x))), o.appMs ?? 30 * 60_000);
    heard = null;
    if (!closed) fail("app", over === "late" ? "the app did not come back with it" : (over.detail ?? ""));
    return false;
  };

  /** Starts the app to update itself, and waits for it to end: whether it is in. */
  const startApp = async (m: Manifest): Promise<boolean> => {
    if (!it!.program) return fail("app", "the app's program was not found"), false;
    step("app");
    appDetail = undefined;
    const run = (o.start ?? startProgram)(it!.program, ["--update"], dirname(it!.program));
    const code = await waitFor(run.exited, o.appMs ?? 30 * 60_000);
    if (code === "late") run.kill();
    const there = configAt(it!.config)?.version;
    if (there && !later(m.version, there)) return true;
    fail("app", appDetail ?? (code === "late" ? "the app did not finish" : `the app ended (${code}) without putting it in`));
    return false;
  };

  const install = async () => {
    try {
      step("looking");
      const m = await lookNow();
      if (!m) return ((doing = undefined), changed());
      if (o.appOpen()) {
        const done = await askApp();
        if (done !== null) return;
      }
      if (by === "app") {
        if (!(await startApp(m))) return;
      } else {
        if (it!.os !== "linux") return fail("putting", "only on Linux");
        try {
          accessSync(dirname(it!.root), constants.W_OK);
        } catch {
          return fail("putting", `${dirname(it!.root)} cannot be written`);
        }
        step("getting", 0);
        let archive: string;
        try {
          archive = await getArchive(m);
        } catch (e) {
          return fail("getting", said(e));
        }
        step("putting");
        try {
          await putIn(archive, m.version);
        } catch (e) {
          return fail("putting", said(e));
        }
      }
      log(`update: ${it!.version} → ${m.version} is in; this daemon is replaced once what is under way is over`);
      await o.replace();
    } catch (e) {
      fail(doing?.step ?? "looking", said(e));
    }
  };

  // Not asked for: what goes wrong is only logged, and it was not looked at.
  const quiet = () => void lookNow().catch((e) => log(`update: looking: ${said(e)}`));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let every: ReturnType<typeof setInterval> | undefined;
  if (it) {
    timer = setTimeout(quiet, o.firstMs ?? 60_000);
    every = setInterval(() => !doing && quiet(), o.everyMs ?? 12 * 3_600_000);
  }

  return {
    view: () => (it ? { by, ...(newer ? { newer } : {}), ...(lookedAt ? { lookedAt } : {}), ...(doing ? { doing } : {}), ...(failed ? { failed } : {}) } : undefined),
    on(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    async look() {
      if (!it) throw new Refused("unsupported", "this daemon takes no updates");
      if (doing) return;
      step("looking");
      try {
        await lookNow();
        failed = undefined;
        doing = undefined;
        changed();
      } catch (e) {
        fail("looking", said(e));
      }
    },
    install() {
      if (!it) throw new Refused("unsupported", "this daemon takes no updates");
      if (doing) throw new Refused("busy", "an update is under way");
      if (!newer) throw new Refused("not_found", "nothing newer is known");
      failed = undefined;
      const to = newer.version;
      void install();
      return { from: it.version, to };
    },
    appSaid(s, detail) {
      if (doing?.step === "app" && s === "failed") appDetail = detail;
      heard?.({ said: s, ...(detail ? { detail } : {}) });
    },
    close() {
      closed = true;
      clearTimeout(timer);
      clearInterval(every);
      heard = null;
    },
  };
}
