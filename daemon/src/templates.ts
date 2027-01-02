// What a new agent can start from: another agent's settings, notes, MCP
// servers and plugins as they are now, or a template, which is those kept under a name. A
// copy is its own from then on. It has nothing that is about someone or lets
// anyone in: no conversations, contacts or messengers, no values and sign-ins
// of its servers, and not the directory the other works in.

import type { Database } from "bun:sqlite";
import { type AgentSpec, SELF_MAX, SELF_NOTE, type StartFrom, type TemplateView } from "../../protocol/src/index.ts";
import type { HostedAgent } from "./agent.ts";
import { editMemory, notesOf, putNotes } from "./memory.ts";
import type { PackageShape } from "./agent-packages.ts";
import type { PluginShape } from "./plugins.ts";
import { Refused } from "./refused.ts";

/** What one agent hands to another. */
export interface Start {
  notes: Record<string, string>;
  /** Of these, what the owner wrote: the same notes with only those lines. */
  owners: Record<string, string>;
  plugins: PluginShape[];
  packages: PackageShape[];
}
export type Template = Start & { name: string; at: number; spec: TemplateView["spec"] };

export interface TemplateStore {
  list(): TemplateView[];
  all(): Template[];
  get(id: string): Template | null;
  /** Its id; null: the name is taken. */
  add(t: Template): string | null;
  remove(id: string): Template | null;
}

type Raw = { id: number; name: string; at: number; body: string };
const open = (r: Raw): Template => ({ ...(JSON.parse(r.body) as Omit<Template, "name" | "at">), name: r.name, at: r.at });
const linesOf = (notes: Record<string, string>) => Object.values(notes).reduce((n, t) => n + t.split(/\r?\n/).filter((l) => l.trim() && !/^\s*#{1,6}\s/.test(l)).length, 0);

export function templateStore(db: Database): TemplateStore {
  const rows = () => db.query("select * from templates order by name").all() as Raw[];
  const get = (id: string) => {
    const r = db.query("select * from templates where id = ?").get(id) as Raw | null;
    return r && open(r);
  };
  return {
    list: () =>
      rows().map((r) => {
        const { name, at, spec, notes, plugins, packages } = open(r);
        return { id: String(r.id), name, at, spec, lines: linesOf(notes), plugins: [...plugins, ...packages].map((p) => p.name) };
      }),
    all: () => rows().map(open),
    get,
    add: ({ name, at, ...body }) => {
      const r = db.query("insert into templates (name, at, body) values (?, ?, ?) on conflict (name) do nothing").run(name, at, JSON.stringify(body));
      return r.changes ? String(r.lastInsertRowid) : null;
    },
    remove(id) {
      const t = get(id);
      if (t) db.query("delete from templates where id = ?").run(id);
      return t;
    },
  };
}

/** An agent's settings, as far as another may have the same. */
export const specOf = ({ tone, look, runtime, model, effort, serviceTier, maxWorkers, approvals }: AgentSpec): TemplateView["spec"] => ({ tone, ...(look ? { look } : {}), runtime, ...(model ? { model } : {}), ...(effort ? { effort } : {}), ...(serviceTier ? { serviceTier } : {}), ...(maxWorkers ? { maxWorkers } : {}), ...(approvals ? { approvals } : {}) });

export async function startOf(h: HostedAgent): Promise<Start> {
  return { ...(await notesOf(h.memory.space())), plugins: h.servers.shapes(), packages: h.packages.shapes() };
}

/** The notes it starts with: all, or who it is alone. */
const notesIn = (s: Start, all: boolean): Pick<Start, "notes" | "owners"> => {
  if (all) return s;
  const only = (from: Record<string, string>): Record<string, string> => {
    const text = from[SELF_NOTE];
    return text === undefined ? {} : { [SELF_NOTE]: text };
  };
  return { notes: only(s.notes), owners: only(s.owners) };
};

/** Gives a new agent, not started yet, what it is to start with. Who it is comes with it, the notes or not. */
export async function begin(h: HostedAgent, s: Start, by: Pick<StartFrom, "memory" | "plugins">, now: number): Promise<void> {
  const notes = notesIn(s, !!by.memory);
  if (Object.keys(notes.notes).length) await putNotes(h.memory.space(), notes, now);
  if (by.plugins && s.plugins.length) await h.servers.begin(s.plugins);
  if (by.plugins && s.packages.length) await h.packages.begin(s.packages);
}

/** What the owner wrote of who it is, as the lines it has; none: nothing. */
export function cleanSelf(given: unknown): string[] {
  if (given === undefined) return [];
  if (typeof given !== "string" || given.length > SELF_MAX) throw new Refused("invalid", `self: not text, or past ${SELF_MAX} characters`, "self");
  return given.split(/\r?\n/).filter((l) => l.trim());
}

/** A new agent, not started yet, is who the owner says it is: their lines. */
export async function beginSelf(h: HostedAgent, lines: readonly string[], now: number): Promise<void> {
  if (lines.length) await editMemory(h.memory.space(), lines.map((text) => ({ key: SELF_NOTE, index: 0, was: null, text })), now);
}

export function cleanName(given: unknown): string {
  const name = String(given ?? "").replace(/\s+/g, " ").trim();
  if (!name || name.length > 40) throw new Refused("invalid", "name: empty or too long", "name");
  return name;
}
