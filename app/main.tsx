// The app put together: the daemons it follows, what it tells of them, its
// extensions and its updates, and the window it is shown in. `App.tsx` mounts
// it; an app built on this one, with native parts of its own, mounts it too.
import { appInfo, platform, View } from "nsh";
import { Application, Window } from "nsh/desktop";
import { Extensions } from "nsh/extensions";
import * as updater from "nsh/updater";

import { askAlerts } from "./data/alerts";
import { liveDesk } from "./data/desk";
import { extensionHost } from "./data/extensions";
import { whereDaemon } from "./data/home";
import { hostsOf, mergedDesk } from "./data/hosts";
import { startDaemon } from "./data/launch";
import { shopOf } from "./data/shop";
import { answerAsks, updatable, updateAndQuit, updatesOf } from "./data/update";
import { ui } from "./screens/Extensions";
import { Root } from "./screens/Root";

export type Desked = Required<Pick<Parameters<typeof Root>[0], "desk" | "hosts" | "alerts" | "extended" | "updates">>;

/**
 * On a desktop the daemon on this machine is one of those it follows, started
 * when it does not run. A phone runs none: it follows the computers it was
 * given, through relays, and its updates come the way it was installed.
 */
export function startDesk(): Desked {
  const here = platform.desktop ? liveDesk(whereDaemon, startDaemon, appInfo().version ?? undefined) : null;
  const hosts = hostsOf(here);
  const desk = mergedDesk(hosts);
  const alerts = askAlerts(desk);
  const updates = updatesOf(updater, { on: updatable && platform.desktop });
  if (here) answerAsks(here, updates);
  const extended = extensionHost(desk, ui);
  void Extensions.activate(extended.home).then((done) => {
    extended.went(done, Extensions.list());
    extended.trade(shopOf(desk, extended, Extensions, { done }));
  });
  return { desk, hosts, alerts, extended, updates };
}

/** The app draws its own title bar on a desktop: the sidebar's plane runs up to the window's top edge (AppShell's TitleBar). Off the desktops the window is the one surface there is. */
export function Main(props: Desked) {
  return (
    <Window id="main" title="pa-home" titleBar={{ style: "hidden", height: 40 }} defaultSize={{ width: 1280, height: 860 }} minSize={{ width: 380, height: 560 }} restoreBounds>
      <Root {...props} />
    </Window>
  );
}

/** The daemon started this app to update itself (`--update`, `self-update.ts`): it shows nothing, follows no daemon and quits when it is done. */
export const updateOnly = (): boolean => platform.desktop && Application.launch().args.includes("--update");

/** What `updateOnly` shows: a window that is never opened, while nsh gets the newest and has it put in as the app quits. */
export function Updating() {
  Application.setQuitMode("explicit");
  const failed = async (detail: string) => {
    const { url, token } = await whereDaemon();
    await fetch(`${url}/command`, { method: "POST", headers: { authorization: `Bearer ${token ?? ""}`, "content-type": "application/json" }, body: JSON.stringify({ kind: "update_app", said: "failed", detail }) });
  };
  void updateAndQuit(updater, { failed, quit: () => Application.quit() });
  return (
    <Window id="main" title="pa-home" open={false}>
      <View />
    </Window>
  );
}
