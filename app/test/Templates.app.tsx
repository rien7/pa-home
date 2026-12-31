// A test entry: a daemon with two templates, that keeps and removes them.
import { mount } from "nsh";

import { templated } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => (
  <Recorded
    snapshot={templated}
    apply={(c, s) =>
      c.kind === "template_save" && s.templates.some((t) => t.name === c.name) ? { result: { ok: false, error: "taken", code: "taken", field: "name" } }
      : c.kind === "template_save" ? { snapshot: { ...s, templates: [...s.templates, { ...s.templates[1]!, id: "3", name: c.name }] } }
      : c.kind === "template_remove" ? { snapshot: { ...s, templates: s.templates.filter((t) => t.id !== c.template) } }
      : c.kind === "agent_create" && c.from?.agent === "life" ? { result: { ok: false, error: "no agent life", code: "not_found" } }
      : c.kind === "agent_create" && c.self?.includes("太长") ? { result: { ok: false, error: "self: too long", code: "invalid", field: "self" } }
      : {}
    }
  />
));
