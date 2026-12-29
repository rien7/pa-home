// A test entry: installed plugins that want something, and what the daemon answers.
import { mount } from "nsh";

import { pluginsWrong } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => (
  <Recorded
    snapshot={{ ...pluginsWrong, plugins: [] }}
    apply={(c, s) => {
      if (c.kind === "package_install") return { result: c.path.includes("nowhere") ? { ok: false, error: "no directory", code: "not_found" } : { ok: true, package: "field-notes" } };
      if (c.kind === "package_trust") return { snapshot: { ...s, parts: s.parts.map((p) => (p.id === "server:local" && p.agent === c.agent ? { ...p, state: "ready" as const, tools: 3 } : p)) } };
      if (c.kind === "plugin_login") return { result: { ok: true, open: "https://example.com/authorize?state=synthetic-3" } };
      if (c.kind === "package_remove") return { snapshot: { ...s, packages: s.packages.filter((p) => p.id !== c.package) } };
      return {};
    }}
  />
));
