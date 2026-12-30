// A test entry: a working day. The token "taken-0" is another agent's bot, the app "cli_taken" another agent's app.
import { mount } from "nsh";

import { usual } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => <Recorded snapshot={usual} apply={(c) => ((c.kind === "telegram_connect" && c.token === "taken-0") || (c.kind === "lark_connect" && c.appId === "cli_taken") ? { result: { ok: false, error: "taken", code: "taken", field: c.kind === "lark_connect" ? "app" : "token" } } : {})} />);
