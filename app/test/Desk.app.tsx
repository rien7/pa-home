// A test entry: a working day.
import { mount } from "nsh";

import { usual } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => <Recorded snapshot={usual} />);
