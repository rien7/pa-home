// The relay by itself. How it is set up: docs/relay.md.
//   RELAY_KEY      what a daemon must carry to open a channel; 32 characters or more
//   PORT           8787 unless given
//   HOST           every address unless given
//   BEHIND_PROXY   1: `X-Forwarded-For` says who calls. Only with a proxy in front that sets it

import { MIN_KEY, serveRelay } from "./relay.ts";

const { RELAY_KEY = "", PORT, HOST, BEHIND_PROXY } = process.env;
if (RELAY_KEY.trim().length < MIN_KEY) {
  console.error(`RELAY_KEY is missing or shorter than ${MIN_KEY} characters. One to use: ${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url")}`);
  process.exit(2);
}
const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);
const relay = serveRelay({ port: Number(PORT || 8787), ...(HOST ? { hostname: HOST } : {}), key: RELAY_KEY.trim(), proxied: BEHIND_PROXY === "1", log });
log(`pa-home relay on port ${new URL(relay.url).port}`);
const stop = () => void relay.stop().then(() => process.exit(0));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
