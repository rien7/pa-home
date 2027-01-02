// What an agent may do by itself with others' words around, which is less than
// it may otherwise. In a conversation with others than the owner
// (`sessions.ts`) it changes nothing of a project, neither what there is to do
// nor by a tool it was given, without the owner agreeing. In the owner's own it
// goes by the turn, as follows.
//
// What a turn was given by others than the owner, and what that keeps an agent
// from doing by itself: with words of someone else's in the turn (a contact, another
// agent, a worker), or what a tool brought in from outside (the web, a
// server that is not pa-home's), it writes nothing where that is private
// (`mounts.ts`): notes, todos, or by a server hung there. What is about the
// owner, which every agent takes for theirs, is so unless they say otherwise.
// And it hangs no plugin on any project, nor takes one off. Nothing is hung on what is about the owner
// without asking them either, whatever the turn has in it. The call is held and
// the owner asked, with what would be done and where the turn got its words;
// once they agree it is run as it was made.
//
// It is judged at the call, of the turn it is in and of the one that turn
// follows up. What earlier turns left in the context does not count.
//
// - Entries: a conversation with someone in it besides the owner and the agent
//   is another's. Looked at are those the turn was given, is about or read,
//   and what is unread, as the turn's opening shows its first words.
// - Todos: an item is in the words of the agent that wrote it, and another
//   agent's count like a message of its, once they are read.
// - Notes: so is a line of those that agents share, where a project stands
//   too. An agent's own notes are its own, but for the lines that were written
//   in a conversation with others: those are in the words of whom it was with.
// - What is about the owner, notes and todos, is nobody else's words, whichever
//   agent wrote it: it came through this same rule, or is the owner's. Not
//   while the owner has it not private: then the rule is not asked there.
// - A line that nobody is known to have written counts in any of them: it did
//   not come through the kit, so not through this rule either.
// - Tools the kit calls: those of a server have a `-` in their name, which the
//   kit gives them and none of its own have. What the server says of itself
//   (that it does not reach outside) is not gone by. So do those of a plugin's
//   code, and what that code tells the agent (`plugin-code.ts`) is from it:
//   an entry by its member, in the turn's conversations or what it was given.
//   None of that counts against a call of the same plugin: what it writes
//   back into itself came from there.
// - Tools the runtime has itself: read off its record of the turn. Known are
//   those that only read and write here (`LOCAL`); every other one counts, so
//   also the shell, which can fetch anything, and one nobody here knows. What
//   it left running counts in the turn that is told how that ended.

import type { InboxItem, Member, Stream } from "@rien7/agent/inbox";
import type { AgentPlugin, KeyValue, PluginContext, TurnScope } from "@rien7/agent/kit";
import type { MemorySpace } from "@rien7/agent/memory";
import { splitLines } from "@rien7/agent/memory/core";
import { allow, type ToolPolicy, type ToolResult } from "@rien7/agent/tools";
import { type GivenPlugin, type Mountable, type OnProject, STATUS_NOTE, type TodoBy, type TodoState } from "../../protocol/src/index.ts";
import { theirsIn } from "./memory.ts";
import { pluginNamed } from "./mounts.ts";
import { OWNER_SAYS } from "./approval-text.ts";
import { ownTool } from "./own-tools.ts";
import { type HeldCalls, isApplied } from "./held-calls.ts";
import { isAudienceNote } from "./contact-notes.ts";
import { homeOf, OWNER } from "./project-ids.ts";
import { NOTES, noteOf, type Projects, TODOS } from "./projects.ts";
import { RULE_TOOLS } from "./rules.ts";
import { stateOf, type Todo } from "./todos.ts";
import { doerOf, MOUNT_TOOLS, TODO_TOOLS } from "./todo-plugin.ts";
import { pluginOfMember } from "./plugin-code.ts";

/** Who or what it is from. `background`: something the runtime left running. `unknown`: a line of notes that nobody is known to have written. */
export interface From {
  kind: "person" | "agent" | "worker" | "tool" | "background" | "unknown";
  name: string;
}

/** What the held call would do, for the words of the ask (`approval-text.ts`). */
export type HeldChange =
  /** `project` by id, `name` as the agent calls it. */
  | ({ project: string; name: string } & (
    | { kind: "note"; key: string; added: string[]; removed: string[] }
    | ({ kind: "todo_add" | "todo_remove" } & Omit<TodoState, "done">)
    | { kind: "todo_change"; was: TodoState; now: TodoState }
    | { kind: "mount"; plugin: Mountable; on: boolean }
  ))
  /** Any other tool, as those of what the agent was given. The call says what, and for which project. */
  | { kind: "call" };
export interface OutsideHold {
  /** Empty: it is asked about whatever the turn had in it. */
  from: From[];
  change: HeldChange;
}

/** What a conversation with others may do unasked, or is asked about by what it does: the tools of the kit and of this daemon it has that do more than read. */
const APART = new Set<string>([OWNER_SAYS, ...Object.values(TODO_TOOLS), "memory_write", "memory_edit", "memory_delete", "inbox_read", "message_post", "inbox_done", "remind", "reminder_cancel", "ask_person", "tool_call"]);

/** Of the runtimes' own tools, those that bring in nothing but what is on this machine, by name without case and marks. */
const LOCAL = new Set(["read", "readfile", "notebookread", "viewimage", "glob", "grep", "ls", "edit", "multiedit", "write", "writefile", "notebookedit", "applypatch", "filechange", "todowrite", "updateplan", "enterplanmode", "exitplanmode", "toolsearch", "sleep"]);
const isLocal = (tool: string) => LOCAL.has(tool.toLowerCase().replace(/[^a-z]/g, ""));

/** Turns whose findings are kept, besides the last that began and those it follows. */
const KEEP = 8;

/** The kit's tools that read a conversation, by the stream they name, else the turn's. */
const READS = new Set(["inbox_read", "attachment_open"]);
/** The one that lists the conversations. */
const CHECK = "inbox_check";
/** Those that give items of the todos. */
const WITH_TODOS = new Set<string>([...Object.values(TODO_TOOLS), "project_open"]);
/** Those that give lines of notes; so do `project_open`, and `project_status` when another wrote there meanwhile. */
const WITH_NOTES = new Set(["memory_read", "memory_search"]);
/** Those of recall, which name entries. */
const RECALLS = new Set(["context_search", "context_read", "context_resolve"]);
const STREAM = "inbox:stream/";
const ENTRY = "inbox:entry/";
/** A note about the owner, as a reference. */
const ABOUT_OWNER = `memory:${OWNER}/`;

/** One of the agent's own notes, as a reference. */
const OWN_NOTE = "memory:note/";
/** The tools that write lines of notes. */
const WRITES_NOTES = new Set(["memory_write", "memory_edit"]);

const BACKGROUND: From = { kind: "background", name: "" };
const UNKNOWN: From = { kind: "unknown", name: "" };
/** A tool, and not known which. */
const NOT_KNOWN: From = { kind: "tool", name: "" };

/** What came of reading what the runtime did in a turn. `none`: the record is of another turn, or there is none; `ended`: it has the turn's end; `failed`: it could not be read. */
type Ran = "none" | "some" | "ended" | "failed";

interface Seen {
  /** Its beginning was heard, so all it had is here. Not of one from before a restart, or that was dropped and came up again. */
  begun: boolean;
  from: Map<string, From>;
  /** The agent's own tools that were called, by the names the kit has for them. */
  own: Set<string>;
  focus: readonly string[];
  /** What the runtime did in it is being read, as it ends. */
  ending?: Promise<Ran>;
  /** Whether all of that is known: by that reading and, once it is over, by one more. */
  whole?: Promise<boolean>;
  parent?: string;
}

export interface OutsideOptions {
  projects: Projects;
  /** Its calls that the owner was asked about. */
  held: HeldCalls;
  agent: string;
  owner: string;
  /** The conversation with the owner. */
  chat: string;
  /** What the agent was given that can hang on projects. */
  given(): GivenPlugin[];
  /** Whose of these a tool is. */
  whose(tool: string): GivenPlugin | undefined;
  /** The agent's own notes. */
  home(): MemorySpace;
  /** Whom one of its conversations with others is with. */
  withWhom(run: string): Promise<string>;
}

export function outsidePlugin({ projects, held, agent, owner, chat, given: plugins, whose, home, withWhom }: OutsideOptions): AgentPlugin {
  const turns = new Map<string, Seen>();
  /** In which of its other conversations a turn was that wrote to its own notes: a turn's id does not say. Kept with the notes. */
  let written: KeyValue;
  /** The last that began; `running`: it is not over. */
  let last: string | undefined;
  let running = false;
  /** Something the runtime left running ended, and no turn was told yet. */
  let owed = false;
  /** The turn and those it goes on from, as far as they are known here: the last one named may not be. */
  const chain = (id: string | undefined): Set<string> => {
    const all = new Set<string>();
    for (; id !== undefined && !all.has(id); id = turns.get(id)?.parent) all.add(id);
    return all;
  };
  /** What there is of a turn, which is then the last to go. `parent`: the one it goes on from. */
  const turnOf = (id: string, parent?: string): Seen => {
    const t: Seen = turns.get(id) ?? { begun: false, from: new Map(), own: new Set(), focus: [] };
    // Before any is dropped: not the one it goes on from.
    if (parent !== undefined) t.parent = parent;
    turns.set(id, t);
    // With those it goes on from: without them it would not be known what it had.
    const mine = chain(id);
    for (const x of [...mine].reverse()) {
      const seen = turns.get(x);
      if (seen && turns.delete(x)) turns.set(x, seen);
    }
    if (turns.size > KEEP) {
      const stay = new Set([...chain(last), ...mine]);
      const free = [...turns.keys()].filter((x) => !stay.has(x));
      for (const old of free.slice(0, Math.max(0, free.length - KEEP))) turns.delete(old);
    }
    return t;
  };
  /** What is about the owner came through this rule, or is theirs. */
  const trusted = (project: string | undefined, what: OnProject) => project === OWNER && projects.isPrivate(OWNER, what);
  const add = (t: Seen, from: From) => void t.from.set(`${from.kind}/${from.name}`, from);
  /** It came from `m` itself: a call of one of its tools, or what its code told. */
  const ofIt = (f: From, m: GivenPlugin) => {
    if (f.kind !== "tool" || !f.name) return false;
    const w = whose(f.name);
    return w ? w.plugin === m.plugin && w.agent === m.agent && w.name === m.name : m.plugin === "package" && f.name === m.name;
  };

  const isOther = (m: Member) => m.id !== owner && m.id !== agent && m.kind !== "system";
  /** In a task's conversation it is the worker, by what the task is called. */
  const fromOf = (s: Stream | null, m: Member): From => (s?.kind === "task" ? { kind: "worker", name: s.title ?? "" } : { kind: m.kind === "agent" ? "agent" : "person", name: m.name ?? m.id });
  const readStream = async (ctx: PluginContext, t: Seen, id: string) => {
    if (id === chat) return;
    const s = await ctx.inbox.stream(id);
    for (const m of s?.members ?? []) {
      const code = pluginOfMember(m);
      if (code) add(t, { kind: "tool", name: code });
      else if (isOther(m)) add(t, fromOf(s, m));
    }
  };
  /** What a plugin's code told in what the turn was given of the owner's conversation: the rest of it is the owner's and the agent's. */
  const readTold = async (ctx: PluginContext, t: Seen, spans: TurnScope["read"]) => {
    for (const r of spans ?? []) {
      if (r.stream !== chat || r.to < r.from) continue;
      for (const e of await ctx.inbox.history(chat, { after: r.from - 1, before: r.to + 1, limit: Math.min(500, r.to - r.from + 1) })) {
        const code = pluginOfMember(e.author);
        if (code) add(t, { kind: "tool", name: code });
      }
    }
  };
  const readEntry = async (ctx: PluginContext, t: Seen, ref: string) => {
    if (!ref.startsWith(ENTRY)) return;
    const e = await ctx.inbox.get(ref.slice(ENTRY.length));
    if (e && isOther(e.author)) add(t, fromOf(await ctx.inbox.stream(e.stream), e.author));
  };

  /** Lines of the notes a tool takes by this name: whose they are is known of each. */
  const readNotes = async (t: Seen, name: string, text: string) => {
    const at = projects.spaces(agent).find((x) => x.name === name);
    const [meta, writer] = [await at?.space.meta(), at && projects.writer(at.id)];
    for (const { id } of splitLines(text)) {
      if (!id) continue;
      const by = meta?.get(id)?.origin;
      if (by?.kind === "owner") continue;
      const who = by?.kind === "turn" ? writer?.(by.id) : undefined;
      // Also one that changed since it was read.
      if (who === undefined) add(t, UNKNOWN);
      else if (who !== agent && !trusted(at?.id, NOTES)) add(t, { kind: "agent", name: projects.nameOf(who) ?? "" });
    }
  };
  /** Lines of the agent's own notes: those written in a conversation with others are theirs. */
  const readOwn = async (t: Seen, text: string) => {
    const meta = await home().meta();
    const turns = new Set(splitLines(text).flatMap(({ id }) => (id && meta.get(id)?.origin.kind === "turn" ? [meta.get(id)!.origin.id] : [])));
    for (const id of turns) {
      const run = await written.get(id);
      if (typeof run === "string") add(t, { kind: "person", name: await withWhom(run) });
    }
  };
  /** One of them as it is now. */
  const readNote = async (t: Seen, name: string, key: string) => {
    const space = projects.spaces(agent).find((x) => x.name === name)?.space;
    if (space) await readNotes(t, name, (await noteOf(space, key)).text);
  };

  /** What the runtime called by itself in a turn, as far as its record has it. */
  const ran = async (ctx: PluginContext, id: string, t: Seen): Promise<Ran> => {
    const { turn } = (await ctx.trace(ctx.conversation)) ?? {};
    if (turn?.id !== id) return "none";
    // A runtime names the agent's own tools as the kit does, or with the server's name before it.
    for (const { tool } of turn.calls) if (!ownTool(tool) && !t.own.has(tool) && !isLocal(tool)) add(t, { kind: "tool", name: tool });
    // Some are not listed: any of them may have been one.
    if (turn.more || turn.partial) add(t, NOT_KNOWN);
    return turn.ended ? "ended" : "some";
  };

  /** One of the readings has to have the turn's end; one that failed might have had more. */
  const isWhole = (readings: (Ran | undefined)[]) => readings.includes("ended") && !readings.includes("failed");

  const judge = async (ctx: PluginContext, scope: TurnScope): Promise<From[]> => {
    const all = new Map<string, From>();
    const t = turnOf(scope.turn);
    for (const s of new Set([...(scope.read ?? []).map((r) => r.stream), ...t.focus])) await readStream(ctx, t, s);
    await readTold(ctx, t, scope.read);
    // Not known is not nothing.
    if ((await ran(ctx, scope.turn, t)) === "none") add(t, NOT_KNOWN);
    // What is unread in its other conversations is not told here.
    for (const i of await ctx.inbox.list(agent)) {
      const s = i.unread > 0 ? await ctx.inbox.stream(i.stream) : null;
      if (s && ctx.runOf(s) === null) await readStream(ctx, t, i.stream);
    }
    for (const id of chain(scope.turn)) {
      const x = turns.get(id);
      // One that is not known, or not from its beginning, may have had anything in it.
      if (!x?.begun) all.set("tool/", { kind: "tool", name: "" });
      let known: boolean | undefined;
      // The turn may be read once more while this waits: then it is that which counts.
      for (let w: Seen["whole"]; w !== x?.whole; ) known = await (w = x!.whole);
      if (known === false) all.set("tool/", NOT_KNOWN);
      for (const [k, from] of x?.from ?? []) all.set(k, from);
    }
    return [...all.values()];
  };

  /** What a call does that is asked about; a string: why it cannot; null: nothing of that. `apart`: in a conversation with others, where all is asked about that is not the agent's own. */
  const changeOf = async (tool: string, given: unknown, mount: string | undefined, apart: boolean): Promise<HeldChange | string | null> => {
    const theirs = whose(tool);
    if (theirs) return apart || (mount !== undefined && projects.isPrivate(mount, theirs)) ? { kind: "call" } : null;
    // Whose it is is not known.
    if (apart && !APART.has(tool)) return { kind: "call" };
    const input = (given ?? {}) as { space?: string; project?: string; plugin?: string; key?: string; content?: string; old?: string; new?: string; all?: boolean; id?: string; text?: string; by?: TodoBy; agent?: string; done?: boolean };
    if (tool === MOUNT_TOOLS.on || tool === MOUNT_TOOLS.off) {
      const p = projects.named(agent, String(input.project));
      const plugin = pluginNamed(String(input.plugin), plugins());
      if (!p || !plugin) return null;
      const on = tool === MOUNT_TOOLS.on;
      const would = projects.wouldMount(p.id, plugin, on, agent);
      return would === true ? { kind: "mount", project: p.id, name: p.name, plugin, on } : would || null;
    }
    // Without a space the notes' tools are for its own. What is not open is not written, and the tool says so.
    // Apart, the notes are narrowed to the one it may write (`agent.ts`).
    const all = apart ? (tool.startsWith("todo_") ? projects.shown(agent, TODOS) : []) : projects.reach(agent).filter((x) => x.open);
    const p = tool.startsWith("memory_") ? all.find((x) => (input.space === undefined ? x.id === homeOf(agent) : x.name === input.space)) : typeof input.project === "string" ? all.find((x) => x.id === projects.named(agent, input.project!)?.id) : undefined;
    if (!p || (!apart && !projects.isPrivate(p.id, tool.startsWith("todo_") ? TODOS : NOTES))) return null;
    // What it keeps of a contact or a group is written in their turns, and is never private.
    if (p.id === homeOf(agent) && isAudienceNote(String(input.key))) return null;
    const at = { project: p.id, name: p.name };
    /** The lines a call changes; `where`: of which notes. */
    const note = (tool: string, input: NoteCall) => {
      const change = async (space: MemorySpace): Promise<HeldChange | string> => {
        const c = await noteChange(space, tool, input);
        return typeof c === "string" ? c : { ...at, ...c };
      };
      return p.id === homeOf(agent) ? change(home()) : projects.inTurn(p.id, change);
    };
    switch (tool) {
      case "memory_write":
      case "memory_edit":
      case "memory_delete":
        return note(tool, input);
      case "project_status": {
        // On what it has read: else the tool gives it what is there now, and writes nothing.
        const seen = projects.seen(agent, p.id);
        const { version } = await noteOf(await projects.space(p.id), STATUS_NOTE);
        return seen === version ? note("memory_write", { key: STATUS_NOTE, content: input.text ?? "" }) : null;
      }
      case TODO_TOOLS.add: {
        const to = doerOf(projects, p.id, input);
        if (typeof to === "string") return to;
        const { done: _, ...one } = stateOf({ text: String(input.text).trim(), by: input.by!, ...(input.by === "agent" ? { agent: to.agent ?? agent } : {}) }, projects.nameOf);
        return { kind: "todo_add", ...at, ...one };
      }
      case TODO_TOOLS.change:
      case TODO_TOOLS.remove: {
        const t = projects.todosOf(p.id).find((x) => x.id === input.id);
        if (!t) return `no item ${input.id}`;
        const { done, ...one } = stateOf(t, projects.nameOf);
        if (tool === TODO_TOOLS.remove) return { kind: "todo_remove", ...at, ...one };
        const to = doerOf(projects, p.id, input);
        if (typeof to === "string") return to;
        const by = input.by ?? (to.agent === undefined ? t.by : "agent");
        const now = stateOf({ text: input.text?.trim() ?? t.text, by, ...(by === "agent" ? { agent: to.agent ?? t.agent ?? agent } : {}) }, projects.nameOf);
        return { kind: "todo_change", ...at, was: { ...one, done }, now: { ...now, done: input.done ?? done } };
      }
      default:
        return null;
    }
  };

  return {
    name: "outside",
    runs: true,
    setup(ctx) {
      written = ctx.kv("written");
      const guard: ToolPolicy<TurnScope> = {
        id: "outside",
        async before(call, tool, scope) {
          // The owner agreed to it: what may keep it from being done now, its tool says.
          if (tool.effect === "read" || isApplied(call.id)) return allow;
          const apart = scope.run !== undefined;
          if (apart && WRITES_NOTES.has(call.tool)) await written.put(scope.turn, scope.run);
          const change = await changeOf(call.tool, call.input, scope.mount, apart);
          if (change === null) return allow;
          if (apart) {
            if (typeof change === "string") return { deny: change };
            if (change.kind !== "call") held.keep(call.id, change.project);
            return { hold: { reason: "the owner is asked before anything is changed from a conversation with others", details: { from: [], change } satisfies OutsideHold, everyTime: true, apply: "on_answer" } };
          }
          // What a plugin brought in goes back into that plugin: nothing there is anyone else's. Another's words are still asked about.
          const theirs = change !== null && typeof change !== "string" && change.kind === "call" ? whose(call.tool) : undefined;
          const from = (await judge(ctx, scope)).filter((f) => !theirs || !ofIt(f, theirs));
          const always = typeof change !== "string" && change.kind === "mount" && change.on && change.project === OWNER;
          if (!from.length && !always) return allow;
          if (typeof change === "string") return { deny: change };
          // A server's call is for its project by the kit's own doing.
          if (change.kind !== "call") held.keep(call.id, change.project, call.tool === "project_status" ? (await noteOf(await projects.space(change.project), STATUS_NOTE)).text.trim() : undefined);
          return { hold: { reason: from.length ? "this turn has words of others than the owner in it, so they are asked before this is done" : "the owner is asked before anything is hung on what is about them", details: { from, change } satisfies OutsideHold, everyTime: true, apply: "on_answer" } };
        },
        async after(call, _tool, scope, r) {
          if (scope.run !== undefined) return;
          const t = turnOf(scope.turn);
          if (call.tool.includes("-")) {
            // One that was not let through brought nothing.
            if (r.ok || (r.error.code !== "denied" && r.error.code !== "held")) add(t, { kind: "tool", name: call.tool });
            return;
          }
          // What a plugin told of, as the rules have it.
          if ((call.tool === RULE_TOOLS.events || call.tool === RULE_TOOLS.test) && r.ok) {
            for (const name of (r.value as { from?: string[] }).from ?? []) add(t, { kind: "tool", name });
            return;
          }
          const { target, contact, space, project } = (call.input ?? {}) as { target?: string; contact?: string; space?: string; project?: string };
          const at = target?.trim();
          const stream = at ? (at.startsWith(STREAM) ? at.slice(STREAM.length) : at) : scope.stream;
          // What someone else wrote meanwhile comes back with a message that is not sent.
          const kept = !r.ok && r.error.code === "held";
          if (stream !== undefined && (READS.has(call.tool) || (kept && call.tool === "message_post"))) return readStream(ctx, t, stream);
          if (kept && call.tool === "contact_send") return add(t, { kind: "person", name: String(contact) });
          if (call.tool === CHECK && r.ok) {
            // It lists more than what is unread, each with the first words of its last entry.
            for (const { stream, latest } of r.value as InboxItem[]) if (latest && isOther(latest.author)) add(t, fromOf(await ctx.inbox.stream(stream), latest.author));
            return;
          }
          if (WITH_TODOS.has(call.tool)) {
            const others = todosOf(r, String(project)).filter((x) => !trusted(projects.named(agent, x.project)?.id, TODOS));
            for (const x of others.flatMap((x) => x.todos)) if (x.from !== undefined && x.from !== agent) add(t, { kind: "agent", name: projects.nameOf(x.from) ?? "" });
            if (call.tool === "project_open" && r.ok) {
              const { project, entry, status } = r.value as { project: string; entry: string; status: string };
              await readNotes(t, project, `${entry}\n${status}`);
            }
            return;
          }
          if (WITH_NOTES.has(call.tool) && r.ok) return space === undefined ? readOwn(t, linesOf(r)) : readNotes(t, space, linesOf(r));
          // It comes with what the other wrote.
          if (call.tool === "project_status" && !r.ok && r.error.code === "conflict") return readNote(t, projects.named(agent, String(project))?.name ?? "", STATUS_NOTE);
          if (call.tool === "task_list" && r.ok && (r.value as unknown[]).length) return add(t, { kind: "worker", name: "" });
          if (RECALLS.has(call.tool)) {
            for (const x of refsOf(r)) {
              // What a server has to read is named so, and is the server's.
              if (x.startsWith("mcp:")) add(t, { kind: "tool", name: serverIn(x) });
              else if (x.startsWith(OWN_NOTE)) await readOwn(t, (await noteOf(home(), x.slice(OWN_NOTE.length))).text);
              else if (x.startsWith(ABOUT_OWNER)) await readNote(t, OWNER, x.slice(ABOUT_OWNER.length));
              else await readEntry(ctx, t, x);
            }
          }
        },
      };
      return {
        toolPolicies: [guard],
        observe: {
          tool: (e, turn) => void (turn && turn.run === undefined && turnOf(turn.turn).own.add(e.tool)),
          run(e, run) {
            // Of the others nothing is judged by the turn.
            if (run !== null) return;
            if (e.kind === "task" && e.state === "ended") {
              // What it came to is told to the turn that runs, or to the next.
              owed = true;
              if (running && last !== undefined) add(turnOf(last), BACKGROUND);
            } else if (e.kind === "turn_starting" || e.kind === "turn_started") {
              const t = turnOf(e.turn.id, e.turn.parent);
              t.begun = true;
              last = e.turn.id;
              running = true;
              if (owed) add(t, BACKGROUND);
              owed = false;
              t.focus = e.turn.focus;
              if (e.turn.native || e.turn.reason === "runtime") add(t, BACKGROUND);
            } else if (e.kind === "turn_ending") {
              running = false;
              // What the runtime told before this is in it. There is a record of one turn only: later it may be another's.
              const t = turnOf(e.turn.id);
              t.ending = ran(ctx, e.turn.id, t).catch(() => "failed");
              // It stays at that when the turn's end is never told: the kit tells it after it saved the turn, and that threw.
              // Nobody has to wait for it here. A turn that goes on from this one (the only ones with a `parent`) begins once
              // this one is settled: told, or never to be. One the runtime begins by itself may come before, and has no parent.
              // `turn-order.test.ts` holds the kit to that.
              t.whole = t.ending.then((r) => isWhole([r]));
            } else if (e.kind === "turn_ended") {
              // Until now it may have told more, of a tool or that something is missing. Of another turn by now: that says nothing of this one.
              const { id } = e.end.turn;
              const t = turnOf(id);
              t.whole = Promise.all([t.ending, ran(ctx, id, t).catch((): Ran => "failed")]).then(isWhole);
            }
          },
        },
      };
    },
  };
}

/** Whose a server's resource is: `mcp:<plugin>/<server>@<project>/…`, where a mark is written as `_` and two digits. */
const serverIn = (ref: string) => ref.split("/")[1]?.split("_40")[0] ?? ref;

/** The items a result has in it, by project: of those listed, or of the one the call named (`project`), all or the one that was changed. */
function todosOf(r: ToolResult, project: string): { project: string; todos: Todo[] }[] {
  if (!r.ok) return [];
  const v = r.value as { project: string; todos: Todo[] }[] | { todo?: Todo | Todo[] };
  return Array.isArray(v) ? v : [{ project, todos: [v.todo ?? []].flat() }];
}

/** The lines of notes a result has in it: one note, or those that were found. */
function linesOf(r: ToolResult & { ok: true }): string {
  const v = r.value as { content: string } | { text: string }[];
  return Array.isArray(v) ? v.map((x) => x.text).join("\n") : v.content;
}

/** What a result of recall is of, in full: messages that were found or read, or one record. */
function refsOf(r: ToolResult): string[] {
  if (!r.ok) return [];
  const v = r.value as { ref?: unknown }[] | { ref?: unknown; messages?: { ref?: unknown }[] };
  return (Array.isArray(v) ? v : (v.messages ?? [v])).flatMap((x) => (typeof x.ref === "string" ? [x.ref] : []));
}

/** What a call of the notes' tools does to the lines of one. */
interface NoteCall {
  key?: string;
  content?: string;
  old?: string;
  new?: string;
  all?: boolean;
}
async function noteChange(space: MemorySpace, tool: string, input: NoteCall): Promise<{ kind: "note"; key: string; added: string[]; removed: string[] } | string> {
  const key = String(input.key);
  const was = (await space.load()).snapshot.get(key);
  let now = "";
  if (tool === "memory_write") now = String(input.content);
  else if (was === undefined) return `no document ${key}`;
  else if (tool === "memory_edit") {
    const n = was.split(input.old!).length - 1;
    if (!n) return "the old text does not occur";
    if (n > 1 && !input.all) return `the old text occurs ${n} times; make it unique or pass all`;
    now = input.all ? was.split(input.old!).join(input.new) : was.replace(input.old!, () => input.new!);
  }
  const linesOf = (t: string) => splitLines(t).filter((l) => l.raw.trim());
  const [before, after] = [linesOf(was ?? ""), linesOf(now)];
  const left = (a: typeof before, b: typeof before) => {
    const there = b.map((l) => l.raw.trim());
    return a.filter((l) => {
      const i = there.indexOf(l.raw.trim());
      if (i >= 0) there.splice(i, 1);
      return i < 0;
    });
  };
  const removed = left(before, after);
  const meta = await space.meta();
  // Refused all the same once the owner agreed: there is another way to ask for that.
  if (removed.some((l) => l.id && theirsIn(space, key, meta.get(l.id)))) return "the owner wrote a line this would change: ask them with memory_ask_owner";
  return { kind: "note", key, added: left(after, before).map((l) => l.raw.trim()), removed: removed.map((l) => l.raw.trim()) };
}
