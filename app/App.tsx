// pa-home: the agents' desk. Follows the daemon on this machine, and those of
// other computers; on a phone, only those (main.tsx).
import { mount } from "nsh";

import { Main, startDesk } from "./main";

const desked = startDesk();

mount(() => <Main {...desked} />);
