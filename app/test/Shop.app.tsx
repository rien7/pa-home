// A test entry: the 插件 page of an app with sources made up here. What was
// sent and what the app keeps is written on screen.
import { mount, signal, Storage, Text, View } from "nsh";

import type { Command, CommandResult, Snapshot } from "../../protocol/src/index.ts";
import { fixedDesk } from "../data/desk";
import { notesExtended, playedShop, sourced, troubled } from "../data/field-notes";
import { usual } from "../data/fixture";
import { Root } from "../screens/Root";

const now = signal<Snapshot>({ ...usual, settings: { ...usual.settings, sources: [sourced[0]!.source] } });
const log = signal<string[]>([]);
const kept = signal("");
const desk = {
  ...fixedDesk(usual),
  snapshot: () => now(),
  async command(c: Command): Promise<CommandResult> {
    log.set([...log(), JSON.stringify(c)]);
    if (c.kind !== "settings_update") return { ok: true };
    if (c.settings.sources?.some((x) => x.startsWith("http:"))) return { ok: false, error: "https only", code: "invalid", field: "sources" };
    now.set({ ...now(), settings: { ...now().settings, sources: c.settings.sources ?? undefined } });
    return { ok: true };
  },
};
const extended = notesExtended(desk, troubled);
// How the test wants it to go wrong.
void Storage.getItem("how").then((how) => extended.trade(
  playedShop(desk, extended, {
    kept: (t) => kept.set(t),
    ...(how === "elsewhere" ? { sources: [{ source: sourced[0]!.source, name: "别的 app 的", offers: sourced[0]!.offers.map((o) => ({ ...o, host: "org.example.center" })) }] } : {}),
    ...(how === "older" ? { refuse: "build 1 is not newer than the installed build 2" } : how === "unsigned" ? { refuse: "signed by key `69c35ed6b4c1b3c9`, which is not trusted" } : how === "fails" ? { fails: "no way" } : how === "damaged" ? { got: { error: "another hash", reason: "damaged" as const } } : {}),
  }),
));

mount(() => (
  <View class="flex-1">
    <Root desk={desk} extended={extended} nav={{ section: "plugins", scope: "all" }} />
    <Text>{`sent: ${log().join(" | ") || "none"}`}</Text>
    <Text>{`kept: ${kept()}`}</Text>
  </View>
));
