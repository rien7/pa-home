// A test entry: turns that failed the same way, and one left in the middle.
import { mount } from "nsh";

import { journalWrong } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => <Recorded snapshot={journalWrong} />);
