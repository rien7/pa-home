// A test entry: a working day. The token "taken-0" is another agent's bot.
import { mount } from "nsh";

import { usual } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => <Recorded snapshot={usual} apply={(c) => (c.kind === "telegram_connect" && c.token === "taken-0" ? { result: { ok: false, error: "taken", code: "taken", field: "token" } } : {})} />);
