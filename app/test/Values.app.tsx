// A test entry: plugins with values of their own on 供应商年审 that do not do,
// and what the daemon answers.
import { mount } from "nsh";

import { ownValuesWrong } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => <Recorded snapshot={ownValuesWrong} />);
