// A request of the app's (or of an extension in it) to the server of a plugin's
// part. The kit sends it, with the server's own headers and the owner's sign-in,
// and to that server only; neither is ever seen here or told to the app.

import { ServerFetchError, type ServerFetch } from "@rien7/agent/kit";
import type { FetchAsk, FetchRefused } from "../../protocol/src/index.ts";
import { scrubText } from "./scrub.ts";

/** Most of an answer that is passed on. */
const MAX_BYTES = 32 * 1024 * 1024;
export const FETCH_MS = 60_000;

export type Fetched = { status: number; headers: Record<string, string>; body: Uint8Array<ArrayBuffer> };

/** What is the connection's, or lets someone in: neither is asked for nor told. */
const NOT_ASKED = /^(authorization|proxy-.*|cookie|host|origin|referer|connection|keep-alive|te|trailer|transfer-encoding|upgrade|content-length|expect|accept-encoding)$/i;
const NOT_TOLD = /^(set-cookie2?|www-authenticate|proxy-.*|connection|keep-alive|trailer|transfer-encoding|upgrade|content-length|content-encoding|authorization)$/i;

export const refusedFetch = (reason: FetchRefused["reason"], error: string): FetchRefused => ({ reason, error });

const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]);

export async function pluginFetch(send: ServerFetch, ask: FetchAsk, signal: AbortSignal): Promise<Fetched | FetchRefused> {
  const method = (ask?.method ?? "GET").toUpperCase();
  if (typeof ask?.url !== "string" || !ask.url || !METHODS.has(method) || (ask.body !== undefined && (typeof ask.body !== "string" || method === "GET" || method === "HEAD"))) return refusedFetch("invalid", "not a request");
  const headers = new Headers();
  try {
    for (const [k, v] of Object.entries(ask.headers ?? {})) if (!NOT_ASKED.test(k)) headers.set(k, String(v));
  } catch {
    return refusedFetch("invalid", "not a header");
  }
  const until = AbortSignal.any([signal, AbortSignal.timeout(FETCH_MS)]);
  try {
    const res = await send(ask.url, { method, headers, ...(ask.body === undefined ? {} : { body: ask.body }), signal: until });
    const chunks: Uint8Array[] = [];
    let n = 0;
    if (res.body)
      for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
        n += c.length;
        // Leaving the loop lets go of the rest.
        if (n > MAX_BYTES) return refusedFetch("too_large", `more than ${MAX_BYTES >> 20} MB`);
        chunks.push(c);
      }
    return { status: res.status, headers: Object.fromEntries([...res.headers].filter(([k]) => !NOT_TOLD.test(k))), body: new Uint8Array(Buffer.concat(chunks)) };
  } catch (e) {
    if (e instanceof ServerFetchError) return refusedFetch(e.reason === "host_only" ? "not_found" : e.reason, scrubText(e));
    return refusedFetch("unreachable", scrubText(e));
  }
}
