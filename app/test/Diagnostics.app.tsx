// A test entry: plugins that do not work, and a daemon that saves its report.
import { mount } from "nsh";

import { pluginsWrong } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => <Recorded snapshot={pluginsWrong} apply={(c) => (c.kind === "diagnostics_save" ? { result: { ok: true, path: "/home/owner/.pa-home/exports/diagnostics-1.json" } } : {})} />);
