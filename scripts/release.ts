// What a release needs besides `nsh package` (docs/releases.md):
//   configure          the update source, from UPDATE_URL and UPDATE_PUBLIC_KEY, into app/nsh.json
//   check <tag>        the tag, the app and the daemon say one version
//   publish <dir>      signs the manifest of the archives in <dir> and puts all of it into the bucket
// The bucket is any that speaks S3.
import { createPrivateKey, createPublicKey } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

export class Wrong extends Error {}

/** The directory updates are in, as an address; the app asks for its `latest.json`. */
export function feedOf(url: string): string {
  const u = URL.canParse(url.trim()) ? new URL(url.trim()) : null;
  const here = u?.hostname === "127.0.0.1";
  if (!u || (u.protocol !== "https:" && !(here && u.protocol === "http:")) || u.search || u.hash) throw new Wrong(`UPDATE_URL is not an https address of a directory: ${url}`);
  return u.href.replace(/\/*(latest\.json)?$/, "");
}

const key = (text: string, name: string): Buffer => {
  const raw = Buffer.from(text.trim(), "base64");
  if (raw.length !== 32) throw new Wrong(`${name} is not a key as \`nsh keygen\` writes it`);
  return raw;
};

/** The public half of a key of `nsh keygen`: Ed25519, both halves as base64. */
export function publicOf(secret: string): string {
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), key(secret, "UPDATE_SIGNING_KEY")]);
  const jwk = createPublicKey(createPrivateKey({ key: der, format: "der", type: "pkcs8" })).export({ format: "jwk" });
  return Buffer.from(jwk.x!, "base64url").toString("base64");
}

/** nsh.json with its update source. */
export function configured(manifest: string, url: string, publicKey: string): string {
  const { updater: _, ...rest } = JSON.parse(manifest) as Record<string, unknown>;
  return `${JSON.stringify({ ...rest, updater: { url: `${feedOf(url)}/latest.json`, publicKey: key(publicKey, "UPDATE_PUBLIC_KEY").toString("base64") } }, null, 2)}\n`;
}

export function check(tag: string, app: string, daemon: string): string {
  const version = tag.replace(/^refs\/tags\//, "").replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) throw new Wrong(`${tag} is no version: v1.2.3`);
  for (const [what, has] of [["app/nsh.json", app], ["daemon/package.json", daemon]]) if (has !== version) throw new Wrong(`${what} says ${has}, the tag ${version}`);
  return version;
}

export interface Bucket {
  exists(name: string): Promise<boolean>;
  put(name: string, file: string, o: { type: string; cache: string }): Promise<void>;
}

const FOREVER = "public, max-age=31536000, immutable";
const typeOf = (f: string) => (f.endsWith(".json") ? "application/json" : f.endsWith(".zip") ? "application/zip" : f.endsWith(".gz") ? "application/gzip" : "application/octet-stream");

/** The archives first, what names them last: an app never reads of one that is not there. A version is put there once. */
export async function upload(dir: string, bucket: Bucket, say: (line: string) => void = () => {}): Promise<void> {
  const files = readdirSync(dir).sort();
  const manifest = ["latest.json.sig", "latest.json"];
  for (const f of manifest) if (!files.includes(f)) throw new Wrong(`no ${f} in ${dir}`);
  const archives = files.filter((f) => !manifest.includes(f));
  if (!archives.length) throw new Wrong(`no archives in ${dir}`);
  for (const f of archives) if (await bucket.exists(f)) throw new Wrong(`${f} is there already: raise the version`);
  for (const f of [...archives, ...manifest]) {
    await bucket.put(f, join(dir, f), { type: typeOf(f), cache: manifest.includes(f) ? "no-cache" : FOREVER });
    say(f);
  }
}

const env = (name: string): string => {
  const v = process.env[name]?.trim();
  if (!v) throw new Wrong(`${name} is not set (docs/releases.md)`);
  return v;
};

export function s3Bucket(): Bucket {
  const prefix = (process.env.S3_PREFIX ?? "").trim().replace(/^\/+|\/+$/g, "");
  const at = (name: string) => (prefix ? `${prefix}/${name}` : name);
  const s3 = new Bun.S3Client({ endpoint: env("S3_ENDPOINT"), bucket: env("S3_BUCKET"), accessKeyId: env("S3_ACCESS_KEY_ID"), secretAccessKey: env("S3_SECRET_ACCESS_KEY"), region: process.env.S3_REGION?.trim() || "auto" });
  return {
    exists: (name) => s3.exists(at(name)),
    async put(name, file, { type, cache }) {
      // A signed address rather than the client's own write, which has no option for Cache-Control.
      const url = s3.presign(at(name), { method: "PUT", expiresIn: 3600 });
      const res = await fetch(url, { method: "PUT", body: Bun.file(file), headers: { "content-type": type, "cache-control": cache } });
      if (!res.ok) throw new Error(`${name}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    },
  };
}

/** Signs what is in `dir`: latest.json and its signature come beside the archives. */
export function sign(dir: string, secret: string, notes?: string): void {
  const own = mkdtempSync(join(tmpdir(), "pa-home-release-"));
  try {
    writeFileSync(join(own, "key.secret"), `${secret.trim()}\n`, { mode: 0o600 });
    if (notes?.trim()) writeFileSync(join(own, "notes.md"), notes.trim());
    const archives = readdirSync(dir).filter((f) => /\.(tar\.gz|zip)$/.test(f)).map((f) => join(dir, f));
    if (!archives.length) throw new Wrong(`no archives in ${dir}`);
    const { exitCode } = Bun.spawnSync(["nsh", "update-manifest", ...archives, "--entry", join(root, "app"), "--key", join(own, "key.secret"), ...(notes?.trim() ? ["--notes", join(own, "notes.md")] : []), "-o", dir], { stdio: ["ignore", "inherit", "inherit"] });
    if (exitCode !== 0) throw new Error("nsh update-manifest failed");
  } finally {
    rmSync(own, { recursive: true, force: true });
  }
}

async function main([what, arg]: string[]): Promise<void> {
  const file = join(root, "app", "nsh.json");
  switch (what) {
    case "configure":
      writeFileSync(file, configured(readFileSync(file, "utf8"), env("UPDATE_URL"), env("UPDATE_PUBLIC_KEY")));
      return console.log(`updates come from ${feedOf(env("UPDATE_URL"))}/latest.json`);
    case "check": {
      const version = (f: string) => (JSON.parse(readFileSync(join(root, f), "utf8")) as { version: string }).version;
      return console.log(check(arg ?? "", version("app/nsh.json"), version("daemon/package.json")));
    }
    case "publish": {
      if (!arg || !existsSync(arg)) throw new Wrong("publish <directory of the archives>");
      const secret = env("UPDATE_SIGNING_KEY");
      if (publicOf(secret) !== key(env("UPDATE_PUBLIC_KEY"), "UPDATE_PUBLIC_KEY").toString("base64")) throw new Wrong("UPDATE_SIGNING_KEY is not the secret half of UPDATE_PUBLIC_KEY: installed apps would refuse the update");
      sign(arg, secret, process.env.RELEASE_NOTES);
      return upload(arg, s3Bucket(), (f) => console.log(`put ${f}`));
    }
    default:
      throw new Wrong("configure | check <tag> | publish <dir>");
  }
}

if (import.meta.main)
  await main(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Wrong ? e.message : e);
    process.exit(1);
  });
