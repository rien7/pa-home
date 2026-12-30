// A test entry: projects that change as a daemon would change them. The name
// "供应商年审" is taken.
import { mount } from "nsh";

import type { ProjectView, TodoView } from "../../protocol/src/index.ts";
import { usual } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => (
  <Recorded
    snapshot={usual}
    apply={(c, s) => {
      const change = (id: string, f: (p: ProjectView) => ProjectView) => ({ snapshot: { ...s, projects: s.projects.map((p) => (p.id === id ? f(p) : p)) } });
      if (c.kind === "project_save") {
        if (s.projects.some((p) => p.kind === "project" && p.name === c.name && p.id !== c.project)) return { result: { ok: false, error: "taken", code: "taken", field: "name" } };
        if (c.cwd === "~/nowhere") return { result: { ok: false, error: "cwd: no such directory", code: "invalid", field: "cwd" } };
        if (c.project) return change(c.project, ({ cwd: _, ...p }) => ({ ...p, name: c.name, agents: c.agents, ...(c.cwd ? { cwd: c.cwd } : {}) }));
        const made: ProjectView = { id: "p-new", kind: "project", name: c.name, agents: c.agents, open: false, mounts: [{ plugin: "memory", private: false, notes: 0, lines: 0, updatedAt: null, findings: 0 }] };
        return { snapshot: { ...s, projects: [...s.projects, made] }, result: { ok: true, project: made.id } };
      }
      if (c.kind === "project_archive") return change(c.project, (p) => ({ ...p, open: false, archivedAt: s.now }));
      if (c.kind === "project_restore") return change(c.project, ({ archivedAt: _, ...p }) => p);
      if (c.kind === "plugin_mount" && c.plugin !== "todo") {
        const { plugin, agent, name } = c;
        return change(c.project, (p) => ({ ...p, mounts: c.on ? [...p.mounts, { plugin, private: p.kind === "owner", agent, name }] : p.mounts.filter((m) => m.plugin !== plugin || m.agent !== agent || m.name !== name) }));
      }
      if (c.kind === "plugin_mount") return change(c.project, (p) => ({ ...p, mounts: c.on ? [...p.mounts, { plugin: "todo", private: p.kind === "owner", items: [], more: 0 }] : p.mounts.filter((m) => m.plugin !== c.plugin) }));
      if (c.kind === "mount_values") {
        if (c.values.some((v) => v.name.includes(" "))) return { result: { ok: false, error: "values", code: "invalid", field: "values" } };
        return change(c.project, (p) => ({ ...p, mounts: p.mounts.map((m) => (m.plugin !== c.plugin || !("name" in m) || m.name !== c.name ? m : { plugin: m.plugin, agent: m.agent, name: m.name, private: m.private, ...(c.values.length ? { own: { names: c.values.map((v) => v.name) } } : {}) })) }));
      }
      if (c.kind === "mount_set") return change(c.project, (p) => ({ ...p, mounts: p.mounts.map((m) => (m.plugin !== c.plugin || ("name" in c && "name" in m && (m.agent !== c.agent || m.name !== c.name)) ? m : { ...m, private: c.private })) }));
      const items = (project: string, f: (all: TodoView[]) => TodoView[]) => change(project, (p) => ({ ...p, mounts: p.mounts.map((m) => (m.plugin === "todo" ? { ...m, items: f(m.items) } : m)) }));
      // There is no room for more.
      if (c.kind === "todo_add") return c.text === "太多了" ? { result: { ok: false, error: "full", code: "too_much" } } : items(c.project, (all) => [...all, { id: `t-${all.length}`, text: c.text, by: c.by, agent: c.agent, at: s.now, version: 1 }]);
      if (c.kind === "todo_remove") return items(c.project, (all) => all.filter((t) => t.id !== c.todo));
      if (c.kind === "todo_change")
        return items(c.project, (all) => all.map(({ doneAt, agent, ...t }) => (t.id !== c.todo ? { ...t, agent, ...(doneAt ? { doneAt } : {}) } : { ...t, text: c.text ?? t.text, by: c.by ?? t.by, agent: c.by ? c.agent : agent, version: t.version + 1, ...((c.done ?? !!doneAt) ? { doneAt: doneAt ?? s.now } : {}) })));
      // Somebody wrote it a moment ago.
      if (c.kind === "project_status" && c.text === "过时的") return { result: { ok: false, error: "changed", code: "changed" } };
      return {};
    }}
  />
));
