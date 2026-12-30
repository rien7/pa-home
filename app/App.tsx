// pa-home: the agents' desk. Follows the daemon on this machine.
import { appInfo, mount } from "nsh";
import { Window } from "nsh/desktop";
import { Extensions } from "nsh/extensions";
import * as updater from "nsh/updater";

import { askAlerts } from "./data/alerts";
import { liveDesk } from "./data/desk";
import { extensionHost } from "./data/extensions";
import { whereDaemon } from "./data/home";
import { hostsOf, mergedDesk } from "./data/hosts";
import { startDaemon } from "./data/launch";
import { shopOf } from "./data/shop";
import { updatesOf } from "./data/update";
import { ui } from "./screens/Extensions";
import { Root } from "./screens/Root";

const hosts = hostsOf(liveDesk(whereDaemon, startDaemon, appInfo().version ?? undefined));
const desk = mergedDesk(hosts);

const alerts = askAlerts(desk);

const updates = updatesOf(updater);

const extended = extensionHost(desk, ui);

// The app draws its own title bar: the sidebar's plane runs up to the window's top edge (AppShell's TitleBar).
mount(() => (
  <Window id="main" title="pa-home" titleBar={{ style: "hidden", height: 40 }} defaultSize={{ width: 1280, height: 860 }} minSize={{ width: 380, height: 560 }} restoreBounds>
    <Root desk={desk} hosts={hosts} alerts={alerts} extended={extended} updates={updates} />
  </Window>
));

void Extensions.activate(extended.home).then((done) => {
  extended.went(done, Extensions.list());
  extended.trade(shopOf(desk, extended, Extensions, { done }));
});
