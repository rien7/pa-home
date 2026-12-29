// pa-home: the agents' desk. Follows the daemon on this machine.
import { mount } from "nsh";

import { liveDesk } from "./data/desk";
import { whereDaemon } from "./data/home";
import { startDaemon } from "./data/launch";
import { Root } from "./screens/Root";

const desk = liveDesk(whereDaemon, startDaemon);

mount(() => <Root desk={desk} />);
