import { expect, test } from "bun:test";
import { channelOf, lineOf, newKey, openKey, readLine, relayAddress } from "../src/index.ts";

test("a relay's address, however it is written", () => {
  for (const said of ["relay.example.com", "wss://relay.example.com/", " https://Relay.example.com "]) expect(relayAddress(said)).toBe("wss://relay.example.com");
  expect(relayAddress("https://example.com:8443/pa/relay/")).toBe("wss://example.com:8443/pa/relay");
  // In the clear on this machine only.
  expect(relayAddress("ws://127.0.0.1:8787")).toBe("ws://127.0.0.1:8787");
  expect(relayAddress("http://localhost:8787/")).toBe("ws://127.0.0.1:8787");
  for (const bad of ["ws://relay.example.com", "http://relay.example.com", "relay", "", "wss://", "wss://a.example.com/?x=1", "wss://u:p@a.example.com", "ftp://a.example.com", "a.example.com:99999", "a.example.com:0", "a b.example.com"]) expect(relayAddress(bad)).toBeNull();
});

test("the line has all of it, and reads back", async () => {
  const { x } = await newKey();
  const line = lineOf("wss://relay.example.com", x, "K7MW-Q2XF");
  expect(line).toBe(`wss://relay.example.com/#${x}.K7MW-Q2XF`);
  expect(readLine(`\n ${line} `)).toEqual({ relay: "wss://relay.example.com", key: x, code: "K7MW-Q2XF" });
  for (const bad of [line.slice(0, -10), line.replace("#", ""), line.replace("wss", "ws"), "K7MW-Q2XF", line.replace(x, x.slice(1))]) expect(readLine(bad)).toBeNull();
});

test("a channel's number is the key's, and does not give the key away", async () => {
  const [a, b] = [await openKey(await newKey()), await openKey(await newKey())];
  expect(await channelOf(a.pub)).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(await channelOf(a.pub)).toBe(await channelOf(a.pub));
  expect(await channelOf(a.pub)).not.toBe(await channelOf(b.pub));
});
