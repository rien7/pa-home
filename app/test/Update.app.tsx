// A test entry: the app with an updater made up here. How it goes wrong, and
// the version of the daemon, are in the storage; what it was asked is on screen.
import { mount, signal, Storage, Text, View } from "nsh";

import type { Snapshot } from "../../protocol/src/index.ts";
import { fixedDesk } from "../data/desk";
import { usual } from "../data/fixture";
import { type Updater, updatesOf } from "../data/update";
import { Root } from "../screens/Root";

const log = signal<string[]>([]);
const say = (x: string) => log.set([...log(), x]);
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

void Storage.getItem("how").then((said) => {
  const how = said ?? "";
  let looked = 0;
  const nsh: Updater = {
    async checkForUpdate() {
      say("look");
      if (how === "unreachable") throw new Error("could not reach the update source");
      // Later there is one.
      if (how === "none" || (how === "later" && ++looked === 1)) return null;
      return { version: "1.1.0", notes: "提醒可以按周重复了", url: "https://example.com/pa-home.tar.gz", canInstall: how !== "fixed", shell: false };
    },
    async downloadUpdate(onProgress, { signal }) {
      say("get");
      onProgress({ received: 25, total: 100 });
      await wait(1000);
      if (signal.aborted) throw new Error("aborted");
      if (how === "broken" && log().filter((x) => x === "get").length === 1) throw new Error("connection reset");
    },
    async installAndRestart() {
      say("restart");
      await wait(500);
      if (how === "stuck") throw new Error("the directory is locked");
      await wait(1e9);
    },
    installOnQuit: async () => say("onquit"),
  };
  const s: Snapshot = how === "none" ? { ...usual, host: { ...usual.host, versions: { ...usual.host.versions, daemon: "0.9.0" } } } : usual;
  const desk = { ...fixedDesk(s), ...(how === "none" ? { replace: () => () => say("replace") } : {}), ...(how === "ahead" ? { snapshot: () => null, link: () => "app_old" as const, protocol: () => 99 } : {}) };
  const updates = updatesOf(nsh, { on: how !== "off", everyMs: 5000 });
  mount(() => (
    <View class="flex-1">
      <Root desk={desk} updates={updates} />
      <Text>{`asked: ${log().join(" ")}`}</Text>
    </View>
  ));
});
