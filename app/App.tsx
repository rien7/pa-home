// pa-home: the agents' desk. Follows the daemon on this machine.
import { mount } from "nsh";
import { Extensions } from "nsh/extensions";

import { askAlerts } from "./data/alerts";
import { liveDesk } from "./data/desk";
import { extensionHost } from "./data/extensions";
import { whereDaemon } from "./data/home";
import { hostsOf, mergedDesk } from "./data/hosts";
import { startDaemon } from "./data/launch";
import { shopOf } from "./data/shop";
import { ui } from "./screens/Extensions";
import { Root } from "./screens/Root";

const hosts = hostsOf(liveDesk(whereDaemon, startDaemon));
const desk = mergedDesk(hosts);

const alerts = askAlerts(desk);

const extended = extensionHost(desk, ui);

mount(() => <Root desk={desk} hosts={hosts} alerts={alerts} extended={extended} />);

void Extensions.activate(extended.home).then((done) => {
  extended.went(done, Extensions.list());
  extended.trade(shopOf(desk, extended, Extensions, { done }));
});
