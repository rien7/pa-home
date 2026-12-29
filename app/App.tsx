// pa-home: the agents' desk. Follows the daemon on this machine.
import { mount } from "nsh";

import { liveDesk } from "./data/desk";
import { whereDaemon } from "./data/home";
import { Root } from "./screens/Root";

const desk = liveDesk(whereDaemon);

mount(() => <Root desk={desk} />);
