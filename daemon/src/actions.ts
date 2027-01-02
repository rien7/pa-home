// The owner's own log: what they answered, took back, changed and connected,
// in `host.db`, with what undoes it where something can. A command is noted
// once it was done; an answer is read off the asks, since it may be given in a
// messenger as well.

import type { Database } from "bun:sqlite";
import type { ActionView, AgentField, AskView, Command, ContactSpec, Did, GivenPlugin, InProject, Mountable, OnProject, PackageView, Settings, Snapshot } from "../../protocol/src/index.ts";
import type { LineBack, NoteBack, StatusBack } from "./memory.ts";
import { isGiven, mountable, nameOfPlugin, onProject } from "./mounts.ts";
import { agentOfHome, OWNER } from "./project-ids.ts";
import type { ConfirmedBack, ProjectRow } from "./projects.ts";
import type { AgentRow, Owner } from "./store.ts";
import type { Rule } from "./rules.ts";
import type { AttentionDid, AttentionSetup } from "./attention.ts";
import { stateOf, type TodoBack } from "./todos.ts";

/** What takes an action back: a command, or the notes as they were. */
export type Undo = Command | { kind: "lines"; project: string; back: LineBack[] } | ({ kind: "status"; project: string } & StatusBack) | { kind: "todo"; project: string; back: TodoBack } | ({ kind: "confirmed"; project: string } & ConfirmedBack) | { kind: "contact"; agent: string; contact: ContactSpec; note: NoteBack } | { kind: "rule_back"; agent: string; rule: Rule } | { kind: "attention_back"; agent: string; setup: AttentionSetup };

/** What an agent pays attention to changed: by the owner, or by itself (`self`). Undone, it is as it was. */
export const attentionAct = (agent: string, was: AttentionSetup, did: AttentionDid, self?: true): Act => ({ agent, topic: `attention:${agent}`, did: { kind: "attention_set", ...did, ...(self ? { self } : {}) }, undo: { kind: "attention_back", agent, setup: was } });

export interface Act {
  did: Did;
  agent?: string;
  /** What it was done to: a later action on the same thing is undone first. */
  topic?: string;
  undo?: Undo;
}

/** The log keeps this many. */
export const KEEP = 5000;

const undoOf = (noted: string | null | undefined): Undo | null => JSON.parse(noted ?? "null") as Undo | null;

type Raw = { id: number; at: number; agent: string | null; name: string | null; did: string; undo: string | null; undone_at: number | null; topic: string | null };

/** Nothing done later, and still standing, was about the same thing. */
const LAST = "undo is not null and undone_at is null and not exists (select 1 from actions b where b.topic = actions.topic and b.id > actions.id and b.undone_at is null)";

export interface ActionLog {
  /** `key`: noted once, however often it is told. */
  add(a: Act & { at: number; name?: string; key?: string }): void;
  /** Newest first. */
  list(): ActionView[];
  /** What undoes it, while it can be. */
  undo(id: number): Undo | null;
  undone(id: number, at: number): void;
  /** Of an agent whose data is gone: only that it was made and removed. */
  forget(agent: string): void;
  /** Another number after every change. */
  rev(): number;
}

export function actionLog(db: Database): ActionLog {
  let rev = 1;
  const row = (id: number) => db.query(`select * from actions where id = ? and ${LAST}`).get(id) as Raw | null;
  return {
    add(a) {
      const { changes } = db
        .query("insert into actions (at, agent, name, kind, did, topic, undo, key) values (?, ?, ?, ?, ?, ?, ?, ?) on conflict (key) do nothing")
        .run(a.at, a.agent ?? null, a.name ?? null, a.did.kind, JSON.stringify(a.did), a.topic ?? null, a.undo ? JSON.stringify(a.undo) : null, a.key ?? null);
      if (!changes) return;
      db.query("delete from actions where id <= (select max(id) from actions) - ?").run(KEEP);
      rev++;
    },
    list: () =>
      (db.query(`select *, (${LAST}) as open from actions order by at desc, id desc`).all() as (Raw & { open: number })[]).map((r) => ({
        id: r.id,
        at: r.at,
        ...(r.agent ? { agent: { id: r.agent, name: r.name ?? r.agent } } : {}),
        did: JSON.parse(r.did) as Did,
        ...(r.open ? { undo: true as const } : {}),
        ...(r.undone_at ? { undoneAt: r.undone_at } : {}),
      })),
    undo: (id) => undoOf(row(id)?.undo),
    undone(id, at) {
      db.query("update actions set undone_at = ? where id = ?").run(at, id);
      rev++;
    },
    forget(agent) {
      db.query("delete from actions where agent = ? and kind not in ('agent_create', 'agent_remove')").run(agent);
      db.query("update actions set undo = null where agent = ?").run(agent);
      rev++;
    },
    rev: () => rev,
  };
}

/** How things stand before a command, as far as an action needs it. */
export interface Before {
  settings: Settings;
  owner: Owner;
  /** Starts at login; null: it cannot be set here. */
  atLogin: boolean | null;
  row(agent: string): AgentRow | undefined;
  /** The plugins of this machine. */
  packages: PackageView[];
  projects: ProjectRow[];
  snapshot: Pick<Snapshot, "contacts" | "plugins" | "uses" | "tasks" | "grants">;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const FIELDS: AgentField[] = ["name", "tone", "look", "runtime", "model", "effort", "serviceTier", "cwd", "maxWorkers", "approvals"];
const pick = <T extends object>(from: T, keys: (keyof T)[]): Partial<T> => Object.fromEntries(keys.filter((k) => from[k] !== undefined).map((k) => [k, from[k]])) as Partial<T>;

/** Which project it was in, and the agent whose own it is. */
const inProject = (id: string, projects: ProjectRow[]): { agent?: string; where: InProject } => {
  const agent = agentOfHome(id);
  const name = projects.find((p) => p.id === id)?.name;
  return { ...(agent === null ? {} : { agent }), where: id === OWNER ? { owner: true } : name === undefined ? {} : { project: name } };
};

/** A plugin was put on a project, or taken off. `self`: the agent that did it by itself. Of what an agent was given it says whose it is. Whoever does it, it is about the same thing: what was done to it before is not undone any more. */
export function mountAct(project: string, plugin: Mountable, on: boolean, projects: ProjectRow[], self?: string): Act {
  const { agent, where } = inProject(project, projects);
  const of = self ?? (isGiven(plugin) ? plugin.agent : agent);
  const what = isGiven(plugin) ? { plugin: plugin.plugin, name: plugin.name } : plugin;
  return { ...(of === undefined ? {} : { agent: of }), topic: `mount:${project}:${isGiven(plugin) ? plugin.agent : ""}:${nameOfPlugin(plugin)}`, did: { kind: "plugin_mount", ...what, on, ...(self === undefined ? {} : { self: true as const }), ...where }, undo: { kind: "plugin_mount", project, ...plugin, on: !on } };
}

/** What hangs on a project was made private there by the owner, or not. */
function privateAct(project: string, what: OnProject, on: boolean, projects: ProjectRow[]): Act {
  const { agent, where } = inProject(project, projects);
  const [of, its] = isGiven(what) ? [what.agent, { plugin: what.plugin, name: what.name }] : [agent, what];
  return { ...(of === undefined ? {} : { agent: of }), topic: `private:${project}:${isGiven(what) ? what.agent : ""}:${what.plugin}:${nameOfPlugin(what)}`, did: { kind: "mount_set", ...its, private: on, ...where }, undo: { kind: "mount_set", project, ...what, private: !on } };
}

/** A plugin was given values of its own on a project, or none any more. What they were is not kept: that is not taken back. */
function valuesAct(project: string, { plugin, agent, name }: GivenPlugin, values: string[], projects: ProjectRow[]): Act {
  return { agent, topic: `values:${project}:${agent}:${plugin}:${name}`, did: { kind: "mount_values", plugin, name, values, ...inProject(project, projects).where } };
}

/** A project was made, or its name, agents or directory changed. */
function savedActs(a: ProjectRow | undefined, b: ProjectRow, nameOf: (agent: string) => string | undefined): Act[] {
  const topic = `project:${b.id}`;
  if (!a) return [{ topic, did: { kind: "project_add", project: b.name } }];
  // By the names they have now; of one that is gone there is nothing to say.
  const names = (ids: string[]) => ids.flatMap((x) => nameOf(x) ?? []);
  const joined = names(b.agents.filter((x) => !a.agents.includes(x)));
  const left = names(a.agents.filter((x) => !b.agents.includes(x)));
  const cwd = a.cwd === b.cwd ? undefined : { ...(a.cwd ? { was: a.cwd } : {}), ...(b.cwd ? { now: b.cwd } : {}) };
  if (a.name === b.name && !joined.length && !left.length && !cwd) return [];
  const did = { kind: "project_change" as const, project: b.name, ...(a.name === b.name ? {} : { was: a.name }), ...(joined.length ? { joined } : {}), ...(left.length ? { left } : {}), ...(cwd ? { cwd } : {}) };
  return [{ topic, did, undo: { kind: "project_save", project: b.id, name: a.name, agents: a.agents.filter((x) => nameOf(x)), ...(a.cwd ? { cwd: a.cwd } : {}) } }];
}

/** One was put away, or taken back. */
const awayActs = (a: ProjectRow | undefined, b: ProjectRow): Act[] =>
  !a?.archivedAt === !b.archivedAt ? [] : [{ topic: `project:${b.id}`, did: { kind: b.archivedAt ? "project_archive" : "project_restore", project: b.name }, undo: { kind: b.archivedAt ? "project_restore" : "project_archive", project: b.id } }];

/** What came of an agent's proposal that the owner agreed to (`project-propose.ts`). */
export const proposedActs = (was: ProjectRow | null, now: ProjectRow, nameOf: (agent: string) => string | undefined): Act[] => [...(was ? awayActs(was, now) : []), ...savedActs(was ?? undefined, now, nameOf)];

/** A name somebody gave, on one line. */
export const labelOf = (given: unknown): string | undefined => (typeof given === "string" ? given.replace(/\s+/g, " ").trim().slice(0, 40) : "") || undefined;

/**
 * What a command that was done amounts to; read with `after` once it was, and
 * `made` what it returned. Empty: it changed nothing, or is not worth a line (a
 * message, a check, another try).
 */
export function actsOf(c: Command, was: Before, after: Omit<Before, "snapshot">, made: { agent?: string; project?: string; package?: string; back?: LineBack[]; /** What was kept of a contact that was removed. */ taken?: NoteBack; status?: StatusBack; /** What the owner said is still so. */ stands?: string; /** It hangs where it did not, or is private there where it was not, or the other way round. */ mounted?: boolean; /** The names of what a plugin is given there now. */ given?: string[]; todo?: TodoBack; /** What it was made from or was, by name. */ from?: string; /** A rule the owner paused, let go on, or removed: what it was. */ rule?: { title: string; changed?: boolean; back?: Rule }; /** What an agent paid attention to, and what changed. */ attention?: { was: AttentionSetup; did: AttentionDid }; /** The versions an update goes from and to. */ update?: { from: string; to: string } }): Act[] {
  const s = was.snapshot;
  switch (c.kind) {
    case "revoke_grant": {
      const g = s.grants.find((x) => x.agent === c.agent && x.principal === c.principal && x.what === c.what);
      const where = g?.project === undefined ? {} : agentOfHome(g.project) !== null ? { home: true as const } : inProject(g.project, after.projects).where;
      return [{ agent: c.agent, did: { kind: c.kind, what: g?.tool ?? g?.runtime ?? c.what, ...(g?.worker ? { worker: g.worker } : {}), ...where } }];
    }
    case "stop_task":
      return [{ agent: c.agent, did: { kind: c.kind, title: s.tasks.find((t) => t.agent === c.agent && t.id === c.task)?.title ?? c.task } }];
    case "memory_edit": {
      const { agent, where } = inProject(c.project, after.projects);
      // The heading a note was begun with goes without saying.
      const said = c.edits.filter((e) => e.was !== null || !/^#+\s/.test(e.text ?? ""));
      return [{ ...(agent ? { agent } : {}), did: { kind: c.kind, lines: (said.length ? said : c.edits).map((e) => ({ was: e.was, text: e.text })), ...where }, ...(made.back ? { undo: { kind: "lines", project: c.project, back: made.back } } : {}) }];
    }
    case "project_status": {
      const project = after.projects.find((p) => p.id === c.project)?.name;
      if (!project || !made.status || made.status.was === made.status.now) return [];
      return [{ topic: `status:${c.project}`, did: { kind: c.kind, project, was: made.status.was.trim(), text: made.status.now.trim() }, undo: { kind: "status", project: c.project, ...made.status } }];
    }
    case "project_status_confirm": {
      const project = after.projects.find((p) => p.id === c.project)?.name;
      return project && made.stands ? [{ did: { kind: c.kind, project, text: made.stands } }] : [];
    }
    case "plugin_mount":
      return made.mounted ? [mountAct(c.project, mountable(c)!, c.on, after.projects)] : [];
    case "mount_set":
      return made.mounted ? [privateAct(c.project, onProject(c)!, c.private, after.projects)] : [];
    case "mount_values":
      return made.given ? [valuesAct(c.project, c, made.given, after.projects)] : [];
    case "todo_add":
    case "todo_change":
    case "todo_remove": {
      const { id, was: before, now } = made.todo ?? {};
      if (!made.todo || before === now) return [];
      const { agent, where } = inProject(c.project, after.projects);
      const [a, b] = [before, now].map((t) => t && stateOf(t, (id) => after.row(id)?.name));
      const { done: _, ...one } = (b ?? a)!;
      const did: Did = a && b ? { kind: "todo_change", was: a, now: b, ...where } : { kind: b ? "todo_add" : "todo_remove", ...one, ...where };
      return [{ ...(agent ? { agent } : {}), topic: `todo:${c.project}:${id}`, did, undo: { kind: "todo", project: c.project, back: made.todo } }];
    }
    case "project_save": {
      const id = c.project ?? made.project;
      const [a, b] = [was, after].map((x) => x.projects.find((p) => p.id === id));
      return b ? savedActs(a, b, (x) => after.row(x)?.name) : [];
    }
    case "project_archive":
    case "project_restore": {
      const [a, b] = [was, after].map((x) => x.projects.find((p) => p.id === c.project));
      return b ? awayActs(a, b) : [];
    }
    case "rule_set":
      return made.rule?.changed ? [{ agent: c.agent, topic: `rule:${c.agent}:${c.rule}`, did: { kind: c.kind, title: made.rule.title, on: c.on }, undo: { kind: c.kind, agent: c.agent, rule: c.rule, on: !c.on } }] : [];
    case "attention_set":
      return made.attention ? [attentionAct(c.agent, made.attention.was, made.attention.did)] : [];
    // Its key is not kept to put back.
    case "judge_set":
      return [{ topic: "judge", did: { kind: c.kind, ...(c.judge ? { provider: c.judge.provider } : {}) } }];
    case "rule_remove":
      return made.rule?.back ? [{ agent: c.agent, topic: `rule:${c.agent}:${c.rule}`, did: { kind: c.kind, title: made.rule.title }, undo: { kind: "rule_back", agent: c.agent, rule: made.rule.back } }] : [];
    // A copy of what was set on another computer: it is in the log there.
    case "owner_update": {
      if (c.at !== undefined) return [];
      const { name } = was.owner;
      if (name === after.owner.name) return [];
      return [{ topic: "owner", did: { kind: c.kind, ...(name ? { was: name } : {}), name: after.owner.name ?? "" }, ...(name ? { undo: { kind: "owner_update", name } } : {}) }];
    }
    case "settings_update":
      if (c.at !== undefined) return [];
      return (Object.keys(c.settings) as (keyof Settings)[])
        .filter((k) => !same(was.settings[k], after.settings[k]))
        .map((k) => ({ topic: `settings:${k}`, did: { kind: c.kind, setting: k, was: pick(was.settings, [k]), now: pick(after.settings, [k]) }, undo: { kind: c.kind, settings: { [k]: was.settings[k] ?? null } } }));
    case "update_install":
      return made.update ? [{ topic: "update", did: { kind: c.kind, ...made.update } }] : [];
    case "service_set":
      return was.atLogin === after.atLogin ? [] : [{ topic: "service", did: { kind: c.kind, on: c.on }, undo: { kind: c.kind, on: !c.on } }];
    case "agent_create":
      return made.agent ? [{ agent: made.agent, did: { kind: c.kind, ...(made.from ? { from: made.from } : {}) } }] : [];
    case "template_save":
      return [{ agent: c.agent, did: { kind: c.kind, template: c.name.replace(/\s+/g, " ").trim() } }];
    case "template_remove":
      return [{ did: { kind: c.kind, template: made.from ?? "" } }];
    case "agent_update": {
      const [a, b] = [was.row(c.agent), after.row(c.agent)];
      if (!a || !b) return [];
      const fields = FIELDS.filter((f) => a[f] !== b[f]);
      return fields.length ? [{ agent: c.agent, topic: `agent:${c.agent}`, did: { kind: c.kind, fields, was: pick(a, fields), now: pick(b, fields) }, undo: { kind: c.kind, agent: c.agent, version: b.version, spec: pick(a, FIELDS) as AgentRow } }] : [];
    }
    case "agent_pause":
    case "agent_resume":
      // Trying again with one in error is no change of what it should do.
      if (was.row(c.agent)?.paused === after.row(c.agent)?.paused) return [];
      return [{ agent: c.agent, topic: `run:${c.agent}`, did: { kind: c.kind }, undo: { kind: c.kind === "agent_pause" ? "agent_resume" : "agent_pause", agent: c.agent } }];
    case "agent_remove":
      return [{ agent: c.agent, topic: `run:${c.agent}`, did: { kind: c.kind, ...(labelOf(c.to) ? { to: labelOf(c.to) } : {}) }, undo: { kind: "agent_restore", agent: c.agent } }];
    case "agent_restore":
      return [{ agent: c.agent, topic: `run:${c.agent}`, did: { kind: c.kind } }];
    case "telegram_connect":
      return [{ agent: c.agent, did: { kind: "bridge_connect", bridge: "telegram" } }];
    case "lark_connect":
      return [{ agent: c.agent, did: { kind: "bridge_connect", bridge: "lark" } }];
    case "bridge_disconnect":
      return [{ agent: c.agent, did: { kind: c.kind, bridge: c.bridge } }];
    case "contact_save":
    case "contact_remove": {
      const name = c.kind === "contact_save" ? c.contact.name.replace(/\s+/g, " ").trim() : c.name;
      const had = s.contacts.find((x) => x.agent === c.agent && x.name === name);
      const back: ContactSpec | undefined = had && { name, description: had.description, kind: had.kind, identities: had.identities };
      const topic = `contact:${c.agent}:${name}`;
      if (c.kind === "contact_remove") return [{ agent: c.agent, topic, did: { kind: c.kind, contact: name, ...(made.taken ? { note: true } : {}) }, ...(back ? { undo: made.taken ? { kind: "contact", agent: c.agent, contact: back, note: made.taken } : { kind: "contact_save", agent: c.agent, contact: back } } : {}) }];
      return [{ agent: c.agent, topic, did: { kind: back ? "contact_change" : "contact_add", contact: name }, undo: back ? { kind: "contact_save", agent: c.agent, contact: back } : { kind: "contact_remove", agent: c.agent, name } }];
    }
    case "plugin_add":
    case "plugin_update":
      return [{ agent: c.agent, topic: `plugin:${c.agent}:${c.plugin.name}`, did: { kind: c.kind, plugin: c.plugin.name } }];
    case "plugin_remove":
    case "plugin_logout":
      return [{ agent: c.agent, topic: `plugin:${c.agent}:${c.name}`, did: { kind: c.kind, plugin: ("package" in c && c.package) || c.name } }];
    case "plugin_login_finish":
      return [{ agent: c.agent, did: { kind: "plugin_login", plugin: c.package || c.name } }];
    case "package_install": {
      const version = after.packages.find((p) => p.name === made.package)?.version;
      return made.package ? [{ topic: `package:${made.package}`, did: { kind: c.kind, package: made.package, ...(version ? { version } : {}), ...(made.from === undefined ? {} : { was: made.from }) } }] : [];
    }
    case "package_remove":
      return [{ topic: `package:${c.package}`, did: { kind: c.kind, package: c.package } }];
    case "package_set": {
      const u = s.uses.find((x) => x.agent === c.agent && x.package === c.package);
      // Given for the first time, unless it was said not to be on.
      const on = u ? (c.on === undefined || c.on === u.on ? undefined : c.on) : (c.on ?? true);
      const ask = c.ask !== undefined && c.ask !== (u?.ask ?? "writes") ? c.ask : undefined;
      const values = c.values !== undefined && (c.values.some((v) => v.value) || !same(c.values.map((v) => v.name).sort(), [...(u?.values ?? [])].sort()));
      if (on === undefined && !ask && !values) return [];
      const back = { ...(on === undefined ? {} : { on: u?.on ?? false }), ...(ask ? { ask: u?.ask ?? ("writes" as const) } : {}) };
      // The values that were are not kept: what gave others is not taken back.
      return [{ agent: c.agent, topic: `package:${c.agent}:${c.package}`, did: { kind: c.kind, package: c.package, ...(on === undefined ? {} : { on }), ...(ask ? { ask } : {}), ...(values ? { values: true } : {}) }, ...(values ? {} : { undo: { kind: c.kind, agent: c.agent, package: c.package, ...back } }) }];
    }
    case "package_trust":
    case "package_untrust":
      return [{ agent: c.agent, topic: `trust:${c.agent}:${c.package}:${c.name}`, did: { kind: c.kind, package: c.package, server: c.name } }];
    case "package_code_trust":
    case "package_code_untrust":
      return [{ topic: `code:${c.package}`, did: { kind: c.kind, package: c.package } }];
    case "plugin_set": {
      const p = s.plugins.find((x) => x.agent === c.agent && x.name === c.name);
      const ask = c.ask !== undefined && c.ask !== p?.ask;
      const on = c.on !== undefined && c.on !== p?.on;
      if (!ask && !on) return [];
      return [{ agent: c.agent, topic: `plugin:${c.agent}:${c.name}`, did: { kind: c.kind, plugin: c.name, ...(ask ? { ask: c.ask } : {}), ...(on ? { on: c.on } : {}) }, ...(p ? { undo: { kind: c.kind, agent: c.agent, name: c.name, ...(ask ? { ask: p.ask } : {}), ...(on ? { on: p.on } : {}) } } : {}) }];
    }
    case "runtime_install":
    case "runtime_login":
    case "runtime_logout":
    case "runtime_upgrade":
      return [{ did: { kind: "runtime", runtime: c.runtime, job: c.kind.slice("runtime_".length) as "install" } }];
    default:
      return [];
  }
}

/** An ask the owner answered, here or in a messenger. */
export function answerOf(a: AskView, owner: string): (Act & { at: number; key: string }) | null {
  const d = a.decision;
  if (d.state !== "answered" || d.by !== owner) return null;
  const choice = a.options.find((x) => x.id === d.choice);
  return {
    at: d.at,
    key: `ask:${a.agent}/${a.stream}/${a.seq}`,
    agent: a.agent,
    did: { kind: "answer", title: a.title, ...(choice ? { choice: choice.label } : {}), ...(d.text ? { text: d.text } : {}), ...(choice?.lasting ? { lasting: true } : {}) },
  };
}

