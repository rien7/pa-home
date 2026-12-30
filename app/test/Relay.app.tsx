// A test entry: another computer's daemon behind a relay, played here down to
// the sealed channel; what goes over the wire and what the app keeps are on
// screen. `how` in the storage: `away` (the daemon is not at the relay), `relay`
// (the relay is not reached), `shut` (it lets nobody in). `line:` is what the
// other one gives.
import { mount, signal, Storage, type StorageModule, Text, View } from "nsh";

import type { Command, Snapshot } from "../../protocol/src/index.ts";
import { PROTOCOL } from "../../protocol/src/index.ts";
import { type Bytes, CODE } from "../../relay/src/frames";
import { answer, type Answered, lineOf, newKey, openKey, type Pipe } from "../../sealed/src/index";
import { type Desk, fixedDesk } from "../data/desk";
import { mini, usual } from "../data/fixture";
import { hostsOf, mergedDesk } from "../data/hosts";
import type { Dialed } from "../data/wire";
import { Root } from "../screens/Root";

const RELAY = "wss://relay.example.com";
const how = signal("");
const sent = signal<string[]>([]);
const kept = signal("");
const line = signal("");
const dials = signal(0);
const storage = { ...Storage, getItem: (k) => Storage.getItem(k), setItem: async (k, v) => (k === "hosts" && kept.set(v), Storage.setItem(k, v)) } as StorageModule;
void Storage.getItem("how").then((h) => how.set(h ?? ""));

const theirs = newKey();
void theirs.then((k) => line.set(lineOf(RELAY, k.x, "K7MW-Q2XF")));
let known: string | null = null;

const text = (v: unknown): Bytes => new TextEncoder().encode(JSON.stringify(v)) as Bytes;
const read = (b: Bytes) => JSON.parse(new TextDecoder().decode(b));
const json = (body: unknown, status = 200): Answered => ({ status, headers: {}, body: text(body) });

/** One end's messages, until they are read. */
function box() {
  const waiting: (Bytes | null)[] = [];
  let reader: ((m: Bytes | null) => void) | null = null;
  return {
    put(m: Bytes | null) {
      if (reader) reader(m);
      else waiting.push(m);
      reader = null;
    },
    read: () => (waiting.length ? Promise.resolve(waiting.shift()!) : new Promise<Bytes | null>((r) => (reader = r))),
  };
}

let cut = () => {};
async function connect(url: string): Promise<Dialed> {
  dials.set(dials() + 1);
  if (how() === "relay") throw new Error("connection refused");
  const [toApp, toDaemon] = [box(), box()];
  let code: number | null = null;
  const close = (c = 1000) => {
    code ??= c;
    toApp.put(null);
    toDaemon.put(null);
  };
  cut = () => close(CODE.away);
  if (how() === "away") close(CODE.away);
  else {
    const pipe: Pipe = { write: (m) => toApp.put(m), read: toDaemon.read, close };
    void answer(pipe, {
      self: await openKey(await theirs),
      channel: /channel=(.+)$/.exec(url)![1]!,
      admit: (peer) =>
        how() === "shut"
          ? null
          : {
              most: () => 1 << 20,
              async answer({ path, headers, body }) {
                if (path === "/pair") {
                  const { code: said, name } = read(body) as { code: string; name: string };
                  if (said !== "K7MW-Q2XF") return json({ ok: false, code: "invalid" });
                  known = peer;
                  sent.set([...sent(), `pair ${name}`]);
                  return json({ ok: true, token: "t-far" });
                }
                if (headers.authorization !== "Bearer t-far" || (known !== null && known !== peer)) return json({}, 401);
                if (path === "/hello") return json({ protocol: PROTOCOL });
                if (path === "/command") sent.set([...sent(), `far: ${Object.values(read(body) as Command).join(" ")}`]);
                return json({ ok: true });
              },
              async follow(_, push) {
                push(JSON.stringify({ kind: "snapshot", snapshot: mini }));
                return () => {};
              },
            },
    });
  }
  return { write: async (m) => toDaemon.put(m as Bytes), read: toApp.read, close: async () => close(), get closeCode() { return code; } };
}

const now = signal<Snapshot>(usual);
const here: Desk = {
  ...fixedDesk(usual),
  snapshot: () => now(),
  url: () => "http://127.0.0.1:4319",
  async command(c) {
    sent.set([...sent(), `here: ${Object.values(c).join(" ")}`]);
    if (c.kind === "relay_set") {
      if (!c.url.includes(".")) return { ok: false, error: "url", code: "invalid", field: "url" };
      if (c.hub && !c.hub.startsWith("https://")) return { ok: false, error: "hub", code: "invalid", field: "hub" };
      now.set({ ...now(), relay: { url: c.url, key: "c3ludGhldGljLWtleS1ub3QtYS1yZWFsLW9uZS0wMDA", by: c.key.startsWith("pac_") ? "hub" : "key", ...(c.hub ? { hub: c.hub } : {}), state: c.key.includes("wrong") ? "key" : c.key.includes("taken") ? "taken" : c.key.includes("older") ? "hub_old" : c.key.includes("newer") ? "hub_new" : "open" } });
    }
    if (c.kind === "relay_off") now.set({ ...now(), relay: undefined });
    if (c.kind === "pair_begin") now.set({ ...now(), pairing: { code: "AB2C-DE3F", expiresAt: usual.now + 600_000 } });
    return { ok: true };
  },
};
const hosts = hostsOf(here, { storage, connect });
const desk = mergedDesk(hosts);

mount(() => (
  <View class="flex-1">
    <Root desk={desk} hosts={hosts} />
    <Text>{`line: ${line()}`}</Text>
    <Text>{`kept: ${kept()}`}</Text>
    <Text>{`dials: ${dials()}`}</Text>
    <Text>{`sent: ${sent().join(" | ") || "none"}`}</Text>
    <Text role="button" onPress={() => cut()}>cut it</Text>
    <Text role="button" onPress={() => how.set("")}>all is well</Text>
    <Text role="button" onPress={() => how.set("away")}>it leaves</Text>
  </View>
));
