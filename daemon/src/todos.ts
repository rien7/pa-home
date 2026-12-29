// What there is to do, by project (`host.db`): each item says who does it, the
// owner or one of the agents that take part, and in whose words it is. What the owner wrote stays as
// they wrote it, as in the notes: an agent may only say that it is done.

import type { Database } from "bun:sqlite";
import { TODO_MAX, type TodoBy, type TodoState, type TodoView } from "../../protocol/src/index.ts";
import { Refused } from "./refused.ts";

/** Most that are still to do in one project. */
export const MOST_TODOS = 200;
/** Of those that are done, how many are shown. */
const DONE_SHOWN = 20;

export type Todo = TodoView;

export interface TodoStore {
  /** What is open first, oldest first, then what is done, the last first. */
  all(project: string): Todo[];
  get(project: string, id: string): Todo | null;
  put(project: string, t: Todo): void;
  drop(project: string, id: string): void;
  replace(project: string, all: readonly Todo[]): void;
}

export function todoStore(db: Database): TodoStore {
  type Raw = { id: string; text: string; by: TodoBy; agent: string | null; author: string | null; at: number; done_at: number | null; version: number };
  const of = (r: Raw): Todo => ({ id: r.id, text: r.text, by: r.by, ...(r.agent === null ? {} : { agent: r.agent }), at: r.at, ...(r.author === null ? {} : { from: r.author }), ...(r.done_at === null ? {} : { doneAt: r.done_at }), version: r.version });
  const put = (project: string, t: Todo) =>
    void db.query("insert or replace into todos (project, id, text, by, agent, author, at, done_at, version) values (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(project, t.id, t.text, t.by, t.agent ?? null, t.from ?? null, t.at, t.doneAt ?? null, t.version);
  return {
    all: (project) => (db.query("select * from todos where project = ? order by done_at is not null, done_at desc, at, id").all(project) as Raw[]).map(of),
    get: (project, id) => {
      const r = db.query("select * from todos where project = ? and id = ?").get(project, id) as Raw | null;
      return r && of(r);
    },
    put,
    drop: (project, id) => void db.query("delete from todos where project = ? and id = ?").run(project, id),
    replace(project, all) {
      db.query("delete from todos where project = ?").run(project);
      for (const t of all) put(project, t);
    },
  };
}

/** As a mount shows them. */
export function todoMount(all: readonly Todo[]): { plugin: "todo"; items: Todo[]; more: number } {
  const open = all.filter((t) => !t.doneAt).length;
  const items = all.slice(0, open + DONE_SHOWN);
  return { plugin: "todo", items, more: all.length - items.length };
}

/** Whether an agent may not put it away or say it otherwise: the owner wrote it. */
export const isOwners = (t: Todo) => t.from === undefined;

/** As it is told to people; `nameOf`: an agent's name, while it is known. */
export const stateOf = (t: Pick<Todo, "text" | "by" | "agent" | "doneAt">, nameOf: (agent: string) => string | undefined): TodoState => {
  const agent = t.agent === undefined ? undefined : nameOf(t.agent);
  return { text: t.text, by: t.by, ...(agent === undefined ? {} : { agent }), done: t.doneAt !== undefined };
};
/** What a change can change. */
const same = (a: Todo, b: Todo) => a.text === b.text && a.by === b.by && a.agent === b.agent && !a.doneAt === !b.doneAt;

/** What a change did, to be told and undone: null: it was not there, or is not any more. */
export interface TodoBack {
  id: string;
  was: Todo | null;
  now: Todo | null;
}

const isBy = (x: unknown): x is TodoBy => x === "owner" || x === "agent";
const cleaned = (given: unknown): string => {
  const text = String(given ?? "").replace(/\s+/g, " ").trim();
  if (!text) throw new Refused("invalid", "text: it says nothing");
  if ([...text].length > TODO_MAX) throw new Refused("invalid", `text: longer than ${TODO_MAX} characters`);
  return text;
};

/** The items of one project, while nothing else changes them. `mayDo`: the agents one can be given to. `self`: the agent that changes them; absent: the owner. */
export function todosIn(store: TodoStore, project: string, now: () => number, mayDo: readonly string[]) {
  /** Who does it then: an agent that names none means itself, but for one that is another's already. */
  const doer = (to: { by?: TodoBy; agent?: string }, was: Todo | null, self?: string): Pick<Todo, "by" | "agent"> => {
    const by = to.by ?? (to.agent === undefined ? was?.by : "agent");
    if (!isBy(by)) throw new Refused("invalid", "by: owner or agent");
    if (by === "owner") {
      if (to.agent !== undefined) throw new Refused("invalid", "agent: only with by agent");
      return { by };
    }
    const agent = to.agent ?? was?.agent ?? self;
    if (agent === undefined) throw new Refused("invalid", "agent: which one does it");
    // One that left may keep what it had, until it is given to another.
    if (agent !== was?.agent && !mayDo.includes(agent)) throw new Refused("invalid", `agent: ${agent} does not take part in the project`);
    return { by, agent };
  };
  const room = () => {
    if (store.all(project).filter((t) => !t.doneAt).length >= MOST_TODOS) throw new Refused("too_much", `${MOST_TODOS} are still to do there, and that is the most`);
  };
  const need = (id: string, version?: number): Todo => {
    const t = store.get(project, id);
    if (!t) throw new Refused("not_found", `no item ${id}`);
    if (version !== undefined && t.version !== version) throw new Refused("changed", `${id} is at version ${t.version}, not ${version}`);
    return t;
  };
  return {
    all: () => store.all(project),
    add(given: { text: string; by: TodoBy; agent?: string }, self?: string): TodoBack {
      const text = cleaned(given.text);
      const whose = doer(given, null, self);
      room();
      let id: string;
      do id = `t-${Array.from(crypto.getRandomValues(new Uint8Array(5)), (n) => (n % 36).toString(36)).join("")}`;
      while (store.get(project, id));
      const made: Todo = { id, text, ...whose, at: now(), ...(self === undefined ? {} : { from: self }), version: 1 };
      store.put(project, made);
      return { id, was: null, now: made };
    },
    change(id: string, to: { version?: number; text?: string; by?: TodoBy; agent?: string; done?: boolean }, self?: string): TodoBack {
      const was = need(id, to.version);
      const text = to.text === undefined ? was.text : cleaned(to.text);
      const whose = doer(to, was, self);
      const said = text !== was.text;
      const { from: _, doneAt: __, by: ___, agent: ____, ...rest } = was;
      const done = to.done ?? was.doneAt !== undefined;
      // Whose words they are goes with the words.
      const from = said ? self : was.from;
      const next: Todo = { ...rest, text, ...whose, ...(from === undefined ? {} : { from }), ...(done ? { doneAt: was.doneAt ?? now() } : {}), version: was.version + 1 };
      if (same(next, was)) return { id, was, now: was };
      if (was.doneAt && !done) room();
      store.put(project, next);
      return { id, was, now: next };
    },
    remove(id: string, version?: number): TodoBack {
      const was = need(id, version);
      store.drop(project, id);
      return { id, was, now: null };
    },
    /** As it was before, unless somebody changed it since. */
    putBack({ id, was, now: left }: TodoBack): void {
      const there = store.get(project, id);
      if (there && left ? !same(there, left) || there.from !== left.from : there !== left) throw new Refused("changed", `changed meanwhile: ${id}`);
      if (!was) return store.drop(project, id);
      if (!was.doneAt && (!there || there.doneAt)) room();
      store.put(project, { ...was, version: Math.max(was.version, there?.version ?? 0) + 1 });
    },
  };
}
export type Todos = ReturnType<typeof todosIn>;

/** Those of an archive, looked through: what else is in it is not taken. */
export function keptTodos(given: unknown): Todo[] {
  if (!Array.isArray(given)) throw new Error("its todos are none");
  return given.map((t: Todo) => {
    if (typeof t?.id !== "string" || typeof t.text !== "string" || !isBy(t.by) || (t.by === "agent") !== (typeof t.agent === "string") || !Number.isFinite(t.at) || !Number.isSafeInteger(t.version)) throw new Error("one of its todos is none");
    return { id: t.id, text: t.text, by: t.by, ...(t.agent === undefined ? {} : { agent: t.agent }), at: t.at, ...(typeof t.from === "string" ? { from: t.from } : {}), ...(typeof t.doneAt === "number" ? { doneAt: t.doneAt } : {}), version: t.version };
  });
}
