// Where a daemon is met, and the line that says so to another device:
//   wss://relay.example.com/#<the daemon's public key>.<a code, good once>
// What is after the # is for the app; no server is ever sent it.

import { type Bytes, CHANNEL } from "../../relay/src/frames.ts";
import { bytesOf, KEY, textOf } from "./noise.ts";

/** A relay's address as it is kept (`wss://…`, no slash at the end), or null: it is none. In the clear only on this machine. */
export function relayAddress(said: string): string | null {
  const m = /^\s*(?:(wss?|https?):\/\/)?([a-z0-9.-]+|\[[0-9a-f:]+\])(:\d{1,5})?((?:\/[\w.~-]+)*)\/?\s*$/i.exec(said);
  if (!m) return null;
  const host = m[2]!.toLowerCase();
  if (Number(m[3]?.slice(1) ?? 1) > 65_535 || !Number(m[3]?.slice(1) ?? 1)) return null;
  const here = host === "127.0.0.1" || host === "localhost";
  const clear = /^(ws|http)$/i.test(m[1] ?? "");
  if (clear && !here) return null;
  if (!here && !m[1] && !host.includes(".")) return null;
  return `${clear ? "ws" : "wss"}://${host === "localhost" ? "127.0.0.1" : host}${m[3] ?? ""}${m[4] ?? ""}`;
}

export const lineOf = (relay: string, key: string, code: string): string => `${relay}/#${key}.${code}`;

export function readLine(said: string): { relay: string; key: string; code: string } | null {
  const m = /^\s*(\S+?)#([A-Za-z0-9_-]{43})\.([A-Za-z0-9-]{6,20})\s*$/.exec(said);
  const relay = m && relayAddress(m[1]!);
  return relay && bytesOf(m[2]!)?.length === KEY ? { relay, key: m[2]!, code: m[3]! } : null;
}

/** The number of a daemon's channel: from its key, so there is nothing more to keep or to tell. */
export async function channelOf(pub: Bytes): Promise<string> {
  const name = new TextEncoder().encode("pa-home channel");
  const both = new Uint8Array(name.length + pub.length);
  both.set(name);
  both.set(pub, name.length);
  const channel = textOf(new Uint8Array(await crypto.subtle.digest("SHA-256", both)).slice(0, 16));
  if (!CHANNEL.test(channel)) throw new Error("no channel");
  return channel;
}
