// Where extensions of the app are looked for: addresses the owner gave, each
// of an `index.json` that says what there is (`docs/extensions.md`). The daemon
// fetches it, and a package once it is asked for; who made one is nobody's to
// say here. What is checked: it came whole, when the index has a hash for it,
// and it is the extension it was listed as.
//
// An index may list plugins for the daemon too (`docs/plugins.md`): each a
// directory, its files listed one by one with their hashes. They are fetched
// into a directory of their own, each checked, none outside it.

import { createHash, randomBytes } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, normalize, sep } from "node:path";
import { type OfferView, PA_HOME_APP, type PackageRefused, type PluginOffer, type SourceView } from "../../protocol/src/index.ts";
import { scrubText } from "./scrub.ts";

const MAX_INDEX = 1024 * 1024;
export const MAX_PACKAGE = 32 * 1024 * 1024;
const MAX_OFFERS = 500;
/** Of one plugin: how many files, and how much in all. */
const MAX_PLUGIN_FILES = 2_000;
export const MAX_PLUGIN = 64 * 1024 * 1024;
const INDEX_MS = 20_000;
const PACKAGE_MS = 5 * 60_000;
const REDIRECTS = 5;

export class Unread extends Error {
  constructor(
    readonly reason: PackageRefused["reason"],
    message: string,
  ) {
    super(message);
  }
}

const here = (u: URL) => ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);
/** HTTPS, or a server on this machine; one elsewhere does not lead back here. */
const allowed = (u: URL, from?: URL) => !u.username && !u.password && (here(u) ? /^https?:$/.test(u.protocol) && (!from || here(from)) : u.protocol === "https:");

/** What the owner gave, as the address of an index; null: it cannot be one. A directory means the `index.json` in it. */
export function sourceAddress(given: string): string | null {
  try {
    const u = new URL(given.trim());
    if (!allowed(u)) return null;
    u.hash = "";
    if (!/\.json$/i.test(u.pathname)) u.pathname = `${u.pathname.replace(/\/+$/, "")}/index.json`;
    return u.href;
  } catch {
    return null;
  }
}

/** What is there, following only to where it may. */
async function read(address: string, max: number, signal: AbortSignal): Promise<{ bytes: Uint8Array<ArrayBuffer>; at: URL }> {
  const first = new URL(address);
  let at = first;
  try {
    for (let n = 0; ; n++) {
      const res = await fetch(at, { redirect: "manual", signal, headers: { accept: "*/*" } });
      const to = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (to) {
        await res.body?.cancel();
        const next = new URL(to, at);
        if (n === REDIRECTS || !allowed(next, first)) throw new Unread("unreachable", `it leads to ${next.origin}`);
        at = next;
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw new Unread(res.status === 404 || res.status === 410 ? "not_found" : "unreachable", `HTTP ${res.status}`);
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (res.body)
        for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
          size += c.length;
          // Leaving the loop lets go of the rest.
          if (size > max) throw new Unread("too_large", `more than ${max >> 20} MB`);
          chunks.push(c);
        }
      return { bytes: new Uint8Array(Buffer.concat(chunks)), at };
    }
  } catch (e) {
    throw e instanceof Unread ? e : new Unread("unreachable", scrubText(e));
  }
}

type Offer = OfferView & { url: string; sha256?: string };
const text = (v: unknown, max: number): string | undefined => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").slice(0, max) : undefined);

function offerOf(v: unknown, at: URL): Offer | null {
  if (!v || typeof v !== "object") return null;
  const e = v as Record<string, unknown>;
  const [id, version, api, host] = [text(e.id, 200), text(e.version, 40), text(e.api, 20), text(e.host, 200)];
  // An id is a directory's name in the app.
  if (!id || !/^[A-Za-z0-9][\w.-]*$/.test(id) || (e.host !== undefined && !(host && /^[A-Za-z0-9][\w.-]*$/.test(host))) || !version || !/^\d+(\.\d+)*([-+][\w.+-]*)?$/.test(version) || typeof e.url !== "string") return null;
  if (e.sha256 !== undefined && !(typeof e.sha256 === "string" && /^[0-9a-f]{64}$/i.test(e.sha256))) return null;
  try {
    const url = new URL(e.url, at);
    if (!allowed(url, at)) return null;
    const description = text(e.description, 500);
    return { id, name: text(e.name, 80) ?? id, version, ...(description ? { description } : {}), ...(api ? { api } : {}), ...(host ? { host } : {}), url: url.href, ...(e.sha256 ? { sha256: (e.sha256 as string).toLowerCase() } : {}) };
  } catch {
    return null;
  }
}

type Listed = PluginOffer & { files: { path: string; sha256: string; exec?: true }[] };

/** A path inside a plugin's directory, as `/` joins it; null: it leads out, or is none. */
const pathIn = (p: unknown): string | null => {
  if (typeof p !== "string" || !p || p.length > 300 || p.includes("\\") || p.startsWith("/")) return null;
  const n = normalize(p).split(sep).join("/");
  return n.startsWith("..") || n.split("/").some((x) => x === ".." || x === "." || x === "" || x === ".git") ? null : n;
};

function pluginOf(v: unknown, at: URL): Listed | null {
  if (!v || typeof v !== "object") return null;
  const e = v as Record<string, unknown>;
  const [name, version] = [text(e.name, 100), text(e.version, 40)];
  if (!name || !/^[A-Za-z0-9][\w.-]*$/.test(name) || !version || !/^\d+(\.\d+)*([-+][\w.+-]*)?$/.test(version) || typeof e.url !== "string" || !Array.isArray(e.files)) return null;
  const files: Listed["files"] = [];
  for (const f of e.files.slice(0, MAX_PLUGIN_FILES + 1)) {
    const { path, sha256, exec } = (f ?? {}) as Record<string, unknown>;
    const p = pathIn(path);
    if (!p || typeof sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(sha256) || files.some((x) => x.path === p)) return null;
    files.push({ path: p, sha256: sha256.toLowerCase(), ...(exec === true ? { exec: true as const } : {}) });
  }
  if (!files.length || files.length > MAX_PLUGIN_FILES || !files.some((f) => f.path === "plugin.json")) return null;
  try {
    const url = new URL(e.url.endsWith("/") ? e.url : `${e.url}/`, at);
    if (!allowed(url, at)) return null;
    const description = text(e.description, 500);
    return { name, version, ...(description ? { description } : {}), url: url.href, files };
  } catch {
    return null;
  }
}

async function index(source: string, signal?: AbortSignal): Promise<{ name?: string; offers: Offer[]; plugins: Listed[]; skipped: number }> {
  const until = AbortSignal.timeout(INDEX_MS);
  const { bytes, at } = await read(source, MAX_INDEX, signal ? AbortSignal.any([signal, until]) : until);
  type Said = { name?: unknown; extensions?: unknown; plugins?: unknown } | null;
  const said = ((): Said => {
    try {
      return JSON.parse(new TextDecoder().decode(bytes)) as Said;
    } catch {
      // A page, or nothing at all.
      return null;
    }
  })();
  const [extensions, listed] = [said?.extensions, said?.plugins];
  if (!said || (!Array.isArray(extensions) && !Array.isArray(listed)) || (extensions !== undefined && !Array.isArray(extensions)) || (listed !== undefined && !Array.isArray(listed))) throw new Unread("invalid", "not an index.json with `extensions` or `plugins`");
  const offers = new Map<string, Offer>();
  for (const x of (extensions ?? []).slice(0, MAX_OFFERS)) {
    const o = offerOf(x, at);
    // Once for each app it is for.
    const key = `${o?.host ?? PA_HOME_APP} ${o?.id}`;
    if (o && !offers.has(key)) offers.set(key, o);
  }
  const plugins = new Map<string, Listed>();
  for (const x of (listed ?? []).slice(0, MAX_OFFERS)) {
    const o = pluginOf(x, at);
    if (o && !plugins.has(o.name)) plugins.set(o.name, o);
  }
  const name = text(said.name, 80);
  return { ...(name ? { name } : {}), offers: [...offers.values()], plugins: [...plugins.values()], skipped: (extensions?.length ?? 0) - offers.size + ((listed?.length ?? 0) - plugins.size) };
}

/** What each of them has; one that cannot be read says why. */
export const catalog = (sources: string[], signal?: AbortSignal): Promise<SourceView[]> =>
  Promise.all(
    sources.map((source) =>
      index(source, signal).then(
        ({ name, offers, plugins, skipped }): SourceView => ({ source, ...(name ? { name } : {}), offers: offers.map(({ sha256: _, ...o }) => o), ...(plugins.length ? { plugins: plugins.map(({ files: _, ...p }) => p) } : {}), ...(skipped ? { skipped } : {}) }),
        (e): SourceView => ({ source, offers: [], problem: { reason: e instanceof Unread ? e.reason : "unreachable", detail: scrubText(e) } }),
      ),
    ),
  );

/** The id a package says it has, and the app it is for: its header is JSON after a few bytes. Null: another format, which is nsh's to judge. */
function idIn(bytes: Uint8Array<ArrayBuffer>): { id: string; host?: string } | null {
  try {
    if (new TextDecoder().decode(bytes.subarray(0, 4)) !== "NSHP") return null;
    const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(8, true);
    const { app, extension } = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + length))) as { app?: { id?: unknown }; extension?: { host?: unknown } };
    return typeof app?.id === "string" ? { id: app.id, ...(typeof extension?.host === "string" ? { host: extension.host } : {}) } : null;
  } catch {
    return null;
  }
}

/** One of them, for the app `host` (absent: pa-home), as the index has it now. */
export async function packageFrom(source: string, id: string, signal: AbortSignal, host = PA_HOME_APP): Promise<Uint8Array<ArrayBuffer>> {
  const offer = (await index(source, signal)).offers.find((x) => x.id === id && (x.host ?? PA_HOME_APP) === host);
  if (!offer) throw new Unread("not_found", `no ${id} for ${host} there any more`);
  const { bytes } = await read(offer.url, MAX_PACKAGE, AbortSignal.any([signal, AbortSignal.timeout(PACKAGE_MS)]));
  if (offer.sha256 && createHash("sha256").update(bytes).digest("hex") !== offer.sha256) throw new Unread("damaged", "it is not what the index has a hash of");
  const is = idIn(bytes);
  if (is && is.id !== id) throw new Unread("other", `it is ${is.id}`);
  if (is?.host && is.host !== host) throw new Unread("other", `it is for ${is.host}`);
  return bytes;
}

/**
 * A plugin of it, as the index has it now: its files, each checked, in a new
 * directory under `into`. The caller installs it from there and takes it away.
 */
export async function pluginFrom(source: string, name: string, into: string, signal: AbortSignal): Promise<string> {
  const listed = (await index(source, signal)).plugins.find((x) => x.name === name);
  if (!listed) throw new Unread("not_found", `no ${name} there any more`);
  const dir = join(into, `${name}-${randomBytes(4).toString("hex")}`);
  const until = AbortSignal.any([signal, AbortSignal.timeout(PACKAGE_MS)]);
  let total = 0;
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    for (const f of listed.files) {
      const url = new URL(f.path.split("/").map(encodeURIComponent).join("/"), listed.url);
      if (!allowed(url, new URL(listed.url)) || !url.href.startsWith(listed.url)) throw new Unread("invalid", `${f.path} is not under ${listed.url}`);
      const { bytes } = await read(url.href, MAX_PLUGIN - total, until);
      total += bytes.length;
      if (createHash("sha256").update(bytes).digest("hex") !== f.sha256) throw new Unread("damaged", `${f.path} is not what the index has a hash of`);
      await mkdir(dirname(join(dir, f.path)), { recursive: true, mode: 0o700 });
      await writeFile(join(dir, f.path), bytes, { mode: f.exec ? 0o700 : 0o600 });
    }
    return dir;
  } catch (e) {
    await rm(dir, { recursive: true, force: true });
    throw e;
  }
}
