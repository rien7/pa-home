// A test entry: messengers nothing comes through.
import { mount } from "nsh";

import { contactsWrong } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => <Recorded snapshot={contactsWrong} />);
