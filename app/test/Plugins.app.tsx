// A test entry: servers in every state, and what the daemon answers: `calendar`
// has a page to sign in at, `maps` wants a client registered beforehand.
import { mount } from "nsh";

import { pluginsWrong } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => (
  <Recorded
    snapshot={{ ...pluginsWrong, packages: [], uses: [], parts: [], plugins: pluginsWrong.plugins.map((p) => (p.name === "maps" ? { ...p, state: "needs_login" as const, login: "none" as const } : p)) }}
    apply={(c, s) => {
      if (c.kind === "plugin_login" && c.name === "maps") return { result: { ok: false, error: "no client", code: "no_client" } };
      if (c.kind === "plugin_login") {
        const url = "https://example.com/authorize?state=synthetic-2";
        return { result: { ok: true, open: url }, snapshot: { ...s, plugins: s.plugins.map((p) => (p.name === c.name ? { ...p, signIn: { url, expiresAt: s.now + 600_000 } } : p)) } };
      }
      if (c.kind === "plugin_login_finish") return { result: { ok: false, error: "of another", code: "mismatch" } };
      if (c.kind === "plugin_add" && c.plugin.name === "notes") return { result: { ok: false, error: "taken", code: "taken", field: "name" } };
      return {};
    }}
  />
));
