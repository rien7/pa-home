// A test entry: a daemon from before who an agent is (「它是谁」) was kept.
import { mount } from "nsh";

import { SELF_SINCE } from "../../protocol/src/index.ts";
import { templated } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => <Recorded snapshot={{ ...templated, protocol: SELF_SINCE - 1 }} />);
