// pa-desktop: the agents' desk. Follows the daemon on this machine.
import { mount } from "nsh";

import { liveDesk } from "./data/desk";
import { Root } from "./screens/Root";

const desk = liveDesk(process.env.PA_DESK_URL ?? "http://127.0.0.1:4319");

mount(() => <Root desk={desk} />);
