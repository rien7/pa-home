// A test entry: one account's limit is used up, another's will not last.
import { mount } from "nsh";

import { quotaShort } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => <Recorded snapshot={quotaShort} />);
