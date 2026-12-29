// A test entry: the usual state, without installed plugins.
import { mount } from "nsh";

import { usual } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => <Recorded snapshot={{ ...usual, packages: [], uses: [], parts: [] }} />);
