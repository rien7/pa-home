// A test entry: a working day on which no agent has set a rule.
import { mount } from "nsh";

import { usual } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => <Recorded snapshot={{ ...usual, rules: [] }} />);
