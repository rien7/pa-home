// A test entry: an agent whose runtime is gone, and two sign-ins under way.
import { mount } from "nsh";

import { lifeDown, runtimesBusy } from "../data/fixture";
import { Recorded } from "./recorded";

const claude = lifeDown.runtimes.find((r) => r.id === "claude")!;

mount(() => <Recorded snapshot={{ ...lifeDown, runtimes: runtimesBusy.runtimes.map((r) => (r.id === "claude" ? claude : r)) }} />);
