// A test entry: projects nobody wrote for long where they stand. Of 供应商年审
// somebody writes it anew just before the owner says that it is still so.
import { mount } from "nsh";

import { memoryUntouched, projectsUntouched } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => (
  <Recorded
    snapshot={projectsUntouched}
    memory={memoryUntouched}
    apply={(c, s) => {
      if (c.kind !== "project_status_confirm") return {};
      if (c.project === "p-bids") return { result: { ok: false, error: "changed", code: "changed" } };
      return { snapshot: { ...s, projects: s.projects.map((p) => (p.id === c.project ? { ...p, status: { text: p.status!.text, at: p.status!.at, confirmed: s.now } } : p)) } };
    }}
  />
));
