// pa-home: the agents' desk. Follows the daemon on this machine.
import { mount } from "nsh";

import { askAlerts } from "./data/alerts";
import { liveDesk } from "./data/desk";
import { whereDaemon } from "./data/home";
import { startDaemon } from "./data/launch";
import { Root } from "./screens/Root";

const desk = liveDesk(whereDaemon, startDaemon);

const alerts = askAlerts(desk);

mount(() => <Root desk={desk} alerts={alerts} />);
