// The relay by itself. How it is set up: docs/relay.md.
//   RELAY_KEY      what a daemon must carry to open a channel; 32 characters or more
//   CENTER_URL     in place of the key: the center that says which daemon may open which channel
//   CENTER_TOKEN   what the relay carries there: a principal's token with `relay:check`
//   PORT           8787 unless given
//   HOST           every address unless given
//   BEHIND_PROXY   1: `X-Forwarded-For` says who calls. Only with a proxy in front that sets it

import { byCenter } from "./center.ts";
import { MIN_KEY, serveRelay } from "./relay.ts";

const { RELAY_KEY = "", CENTER_URL = "", CENTER_TOKEN = "", PORT, HOST, BEHIND_PROXY } = process.env;
const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);
const wrong = (line: string): never => {
  console.error(line);
  process.exit(2);
};
const byKey = () => {
  if (RELAY_KEY.trim().length < MIN_KEY) wrong(`RELAY_KEY is missing or shorter than ${MIN_KEY} characters. One to use: ${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url")}`);
  return { key: RELAY_KEY.trim() };
};
const [url, token] = [CENTER_URL.trim(), CENTER_TOKEN.trim()];
// One alone is a mistake: not the key instead, which would let others in.
if (!url !== !token) wrong(`${url ? "CENTER_TOKEN" : "CENTER_URL"} is missing: a center takes both`);
if (url && !/^https?:$/.test(URL.parse(url)?.protocol ?? "")) wrong("CENTER_URL is not an http(s) address");
const relay = serveRelay({ port: Number(PORT || 8787), ...(HOST ? { hostname: HOST } : {}), ...(url ? byCenter({ url, token, log }) : byKey()), proxied: BEHIND_PROXY === "1", log });
log(`pa-home relay on port ${new URL(relay.url).port}${url ? `, by the center at ${new URL(url).host}` : ""}`);
const stop = () => void relay.stop().then(() => process.exit(0));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
