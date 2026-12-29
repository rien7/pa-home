// pa-home: the agents' desk. Follows the daemon on this machine.
import { mount } from "nsh";

import { askAlerts } from "./data/alerts";
import { liveDesk } from "./data/desk";
import { whereDaemon } from "./data/home";
import { hostsOf, mergedDesk } from "./data/hosts";
import { startDaemon } from "./data/launch";
import { Root } from "./screens/Root";

const hosts = hostsOf(liveDesk(whereDaemon, startDaemon));
const desk = mergedDesk(hosts);

const alerts = askAlerts(desk);

mount(() => <Root desk={desk} hosts={hosts} alerts={alerts} />);
