// Where extensions of the app are looked for: addresses the owner gave, each
// of an `index.json` that says what there is (`docs/extensions.md`). The daemon
// fetches it, and a package once it is asked for; who made one is nobody's to
// say here. What is checked: it came whole, when the index has a hash for it,
// and it is the extension it was listed as.

import { createHash } from "node:crypto";
import type { OfferView, PackageRefused, SourceView } from "../../protocol/src/index.ts";
import { scrubText } from "./scrub.ts";

const MAX_INDEX = 1024 * 1024;
export const MAX_PACKAGE = 32 * 1024 * 1024;
const MAX_OFFERS = 500;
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
  const [id, version, api] = [text(e.id, 200), text(e.version, 40), text(e.api, 20)];
  // An id is a directory's name in the app.
  if (!id || !/^[A-Za-z0-9][\w.-]*$/.test(id) || !version || !/^\d+(\.\d+)*([-+][\w.+-]*)?$/.test(version) || typeof e.url !== "string") return null;
  if (e.sha256 !== undefined && !(typeof e.sha256 === "string" && /^[0-9a-f]{64}$/i.test(e.sha256))) return null;
  try {
    const url = new URL(e.url, at);
    if (!allowed(url, at)) return null;
    const description = text(e.description, 500);
    return { id, name: text(e.name, 80) ?? id, version, ...(description ? { description } : {}), ...(api ? { api } : {}), url: url.href, ...(e.sha256 ? { sha256: (e.sha256 as string).toLowerCase() } : {}) };
  } catch {
    return null;
  }
}

async function index(source: string, signal?: AbortSignal): Promise<{ name?: string; offers: Offer[]; skipped: number }> {
  const until = AbortSignal.timeout(INDEX_MS);
  const { bytes, at } = await read(source, MAX_INDEX, signal ? AbortSignal.any([signal, until]) : until);
  type Said = { name?: unknown; extensions?: unknown } | null;
  const said = ((): Said => {
    try {
      return JSON.parse(new TextDecoder().decode(bytes)) as Said;
    } catch {
      // A page, or nothing at all.
      return null;
    }
  })();
  if (!said || !Array.isArray(said.extensions)) throw new Unread("invalid", "not an index.json with `extensions`");
  const offers = new Map<string, Offer>();
  for (const x of said.extensions.slice(0, MAX_OFFERS)) {
    const o = offerOf(x, at);
    if (o && !offers.has(o.id)) offers.set(o.id, o);
  }
  const name = text(said.name, 80);
  return { ...(name ? { name } : {}), offers: [...offers.values()], skipped: said.extensions.length - offers.size };
}

/** What each of them has; one that cannot be read says why. */
export const catalog = (sources: string[], signal?: AbortSignal): Promise<SourceView[]> =>
  Promise.all(
    sources.map((source) =>
      index(source, signal).then(
        ({ name, offers, skipped }): SourceView => ({ source, ...(name ? { name } : {}), offers: offers.map(({ sha256: _, ...o }) => o), ...(skipped ? { skipped } : {}) }),
        (e): SourceView => ({ source, offers: [], problem: { reason: e instanceof Unread ? e.reason : "unreachable", detail: scrubText(e) } }),
      ),
    ),
  );

/** The id a package says it has: its header is JSON after a few bytes. Null: another format, which is nsh's to judge. */
function idIn(bytes: Uint8Array<ArrayBuffer>): string | null {
  try {
    if (new TextDecoder().decode(bytes.subarray(0, 4)) !== "NSHP") return null;
    const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(8, true);
    const { app } = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + length))) as { app?: { id?: unknown } };
    return typeof app?.id === "string" ? app.id : null;
  } catch {
    return null;
  }
}

/** One of them, as the index has it now. */
export async function packageFrom(source: string, id: string, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const offer = (await index(source, signal)).offers.find((x) => x.id === id);
  if (!offer) throw new Unread("not_found", `no ${id} there any more`);
  const { bytes } = await read(offer.url, MAX_PACKAGE, AbortSignal.any([signal, AbortSignal.timeout(PACKAGE_MS)]));
  if (offer.sha256 && createHash("sha256").update(bytes).digest("hex") !== offer.sha256) throw new Unread("damaged", "it is not what the index has a hash of");
  const is = idIn(bytes);
  if (is && is !== id) throw new Unread("other", `it is ${is}`);
  return bytes;
}
