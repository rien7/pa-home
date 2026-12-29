// What there is to do, by project (`host.db`): each item says who does it, the
// owner or an agent, and in whose words it is. What the owner wrote stays as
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
  type Raw = { id: string; text: string; by: TodoBy; author: string | null; at: number; done_at: number | null; version: number };
  const of = (r: Raw): Todo => ({ id: r.id, text: r.text, by: r.by, at: r.at, ...(r.author === null ? {} : { from: r.author }), ...(r.done_at === null ? {} : { doneAt: r.done_at }), version: r.version });
  const put = (project: string, t: Todo) =>
    void db.query("insert or replace into todos (project, id, text, by, author, at, done_at, version) values (?, ?, ?, ?, ?, ?, ?, ?)").run(project, t.id, t.text, t.by, t.from ?? null, t.at, t.doneAt ?? null, t.version);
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

export const stateOf = (t: Todo): TodoState => ({ text: t.text, by: t.by, done: t.doneAt !== undefined });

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

/** The items of one project, while nothing else changes them. `agent`: who does it; absent: the owner. */
export function todosIn(store: TodoStore, project: string, now: () => number) {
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
    add(given: { text: string; by: TodoBy }, agent?: string): TodoBack {
      const text = cleaned(given.text);
      if (!isBy(given.by)) throw new Refused("invalid", "by: owner or agent");
      room();
      let id: string;
      do id = `t-${Array.from(crypto.getRandomValues(new Uint8Array(5)), (n) => (n % 36).toString(36)).join("")}`;
      while (store.get(project, id));
      const made: Todo = { id, text, by: given.by, at: now(), ...(agent === undefined ? {} : { from: agent }), version: 1 };
      store.put(project, made);
      return { id, was: null, now: made };
    },
    change(id: string, to: { version?: number; text?: string; by?: TodoBy; done?: boolean }, agent?: string): TodoBack {
      const was = need(id, to.version);
      const text = to.text === undefined ? was.text : cleaned(to.text);
      if (to.by !== undefined && !isBy(to.by)) throw new Refused("invalid", "by: owner or agent");
      const said = text !== was.text;
      const { from: _, doneAt: __, ...rest } = was;
      const done = to.done ?? was.doneAt !== undefined;
      // Whose words they are goes with the words.
      const from = said ? agent : was.from;
      const next: Todo = { ...rest, text, by: to.by ?? was.by, ...(from === undefined ? {} : { from }), ...(done ? { doneAt: was.doneAt ?? now() } : {}), version: was.version + 1 };
      if (JSON.stringify(stateOf(next)) === JSON.stringify(stateOf(was))) return { id, was, now: was };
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
      if (JSON.stringify(there && [stateOf(there), there.from]) !== JSON.stringify(left && [stateOf(left), left.from])) throw new Refused("changed", `changed meanwhile: ${id}`);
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
    if (typeof t?.id !== "string" || typeof t.text !== "string" || !isBy(t.by) || !Number.isFinite(t.at) || !Number.isSafeInteger(t.version)) throw new Error("one of its todos is none");
    return { id: t.id, text: t.text, by: t.by, at: t.at, ...(typeof t.from === "string" ? { from: t.from } : {}), ...(typeof t.doneAt === "number" ? { doneAt: t.doneAt } : {}), version: t.version };
  });
}
