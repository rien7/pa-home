// A test entry: projects nobody wrote for long where they stand.
import { mount } from "nsh";

import { memoryUntouched, projectsUntouched } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => <Recorded snapshot={projectsUntouched} memory={memoryUntouched} />);
