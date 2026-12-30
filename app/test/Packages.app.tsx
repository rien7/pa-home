// A test entry: installed plugins that want something, and what the daemon answers.
import { mount } from "nsh";

import { pluginsWrong } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => (
  <Recorded
    snapshot={{ ...pluginsWrong, plugins: [], settings: { ...pluginsWrong.settings, sources: ["https://plugins.example.com/index.json"] } }}
    apply={(c, s) => {
      if (c.kind === "package_install" && "source" in c) return c.name === "weather" ? { result: { ok: false, error: "a file is not as listed", code: "changed" } } : { result: { ok: true, package: c.name } };
      if (c.kind === "package_install") return { result: c.path.includes("nowhere") ? { ok: false, error: "no directory", code: "not_found" } : { ok: true, package: "field-notes" } };
      if (c.kind === "package_code_trust" || c.kind === "package_code_untrust")
        return { snapshot: { ...s, packages: s.packages.map((p) => (p.id === c.package && p.code ? { ...p, code: c.kind === "package_code_trust" ? { ...p.code, trusted: { by: "owner", at: s.now } } : (({ trusted: _, ...rest }) => rest)(p.code) } : p)) } };
      if (c.kind === "package_set" && c.values) {
        const shown = Object.fromEntries(c.values.flatMap((v) => (v.value !== undefined && !v.name.endsWith("_KEY") ? [[v.name, v.value]] : [])));
        return { snapshot: { ...s, uses: s.uses.map((u) => (u.agent === c.agent && u.package === c.package ? { ...u, values: c.values!.map((v) => v.name), shown: { ...u.shown, ...shown } } : u)) } };
      }
      if (c.kind === "package_trust") return { snapshot: { ...s, parts: s.parts.map((p) => (p.id === "server:local" && p.agent === c.agent ? { ...p, state: "ready" as const, tools: 3 } : p)) } };
      if (c.kind === "plugin_login") return { result: { ok: true, open: "https://example.com/authorize?state=synthetic-3" } };
      if (c.kind === "package_remove") return { snapshot: { ...s, packages: s.packages.filter((p) => p.id !== c.package) } };
      return {};
    }}
  />
));
