// A test entry: projects that change as a daemon would change them. The name
// "供应商年审" is taken.
import { mount } from "nsh";

import type { ProjectView } from "../../protocol/src/index.ts";
import { usual } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => (
  <Recorded
    snapshot={usual}
    apply={(c, s) => {
      const change = (id: string, f: (p: ProjectView) => ProjectView) => ({ snapshot: { ...s, projects: s.projects.map((p) => (p.id === id ? f(p) : p)) } });
      if (c.kind === "project_save") {
        if (s.projects.some((p) => p.kind === "project" && p.name === c.name && p.id !== c.project)) return { result: { ok: false, error: "taken", code: "taken", field: "name" } };
        if (c.project) return change(c.project, (p) => ({ ...p, name: c.name, agents: c.agents }));
        const made: ProjectView = { id: "p-new", kind: "project", name: c.name, agents: c.agents, open: false, mounts: [{ plugin: "memory", notes: 0, lines: 0, updatedAt: null, findings: 0 }] };
        return { snapshot: { ...s, projects: [...s.projects, made] }, result: { ok: true, project: made.id } };
      }
      if (c.kind === "project_archive") return change(c.project, (p) => ({ ...p, open: false, archivedAt: s.now }));
      if (c.kind === "project_restore") return change(c.project, ({ archivedAt: _, ...p }) => p);
      // Somebody wrote it a moment ago.
      if (c.kind === "project_status" && c.text === "过时的") return { result: { ok: false, error: "changed", code: "changed" } };
      return {};
    }}
  />
));
