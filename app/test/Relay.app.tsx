// A test entry: this machine's daemon, and another computer's behind a relay
// (relayed.ts); what goes over the wire and what the app keeps are on screen.
import { mount, signal, Text, View } from "nsh";

import type { Snapshot } from "../../protocol/src/index.ts";
import { type Desk, fixedDesk } from "../data/desk";
import { usual } from "../data/fixture";
import { hostsOf, mergedDesk } from "../data/hosts";
import { Root } from "../screens/Root";
import { connect, cutIt, dials, how, kept, line, sent, storage } from "./relayed";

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
    <Text role="button" onPress={cutIt}>cut it</Text>
    <Text role="button" onPress={() => how.set("")}>all is well</Text>
    <Text role="button" onPress={() => how.set("away")}>it leaves</Text>
  </View>
));
