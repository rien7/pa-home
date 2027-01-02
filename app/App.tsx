// pa-home: the agents' desk. Follows the daemon on this machine, and those of
// other computers; on a phone, only those (main.tsx). Started by its daemon with
// `--update`, it only updates itself, with no window.
import { mount } from "nsh";

import { Main, startDesk, updateOnly, Updating } from "./main";

if (updateOnly()) mount(() => <Updating />);
else {
  const desked = startDesk();
  mount(() => <Main {...desked} />);
}
