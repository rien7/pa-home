// A test entry: conversations with others, in every state.
import { mount } from "nsh";

import { apartWrong } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => <Recorded snapshot={apartWrong} />);
