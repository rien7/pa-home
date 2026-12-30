// What an agent has of the projects: what is about the owner, in every
// session's opening; the list of those it takes part in (each with the first
// line of where it stands); tools to open one, close it and say where it
// stands; and which notes beside its own the memory tools reach: the owner's,
// and those of the projects it has open. Everything here is read by the model
// only, so it is in the kit's own language.
//
// What is open is what the agent's context holds: with a new session, and once
// the context was compacted, nothing is, and the agent opens again what it
// needs. A project the owner put away, or replaced from a backup, is closed for
// it, and it is told once, at its next turn.

import type { Block, ContextSource, Ledger, Resolver } from "@rien7/agent/context/core";
import type { AgentPlugin, TurnScope } from "@rien7/agent/kit";
import type { MemoryPlugin } from "@rien7/agent/kit/memory";
import { memoryResolver, type MemorySpace, memorySource } from "@rien7/agent/memory";
import { allow, defineTool, fail, ok, s, type ToolPolicy, type ToolResult } from "@rien7/agent/tools";
import { type GivenPlugin, STATUS_MAX, STATUS_NOTE } from "../../protocol/src/index.ts";
import { NOT_DONE } from "./approval-text.ts";
import { ABOUT_CONTACTS } from "./contact-notes.ts";
import type { HeldCalls } from "./held-calls.ts";
import { expand } from "./home.ts";
import { OWN_PLUGINS } from "./mounts.ts";
import { homeOf, OWNER } from "./project-ids.ts";
import { MOST_OPEN, noteOf, type Projects, type Shut } from "./projects.ts";
import { TODO_TOOLS, todoLine } from "./todo-plugin.ts";

/** Most of the entry note that is given at once: past it the call would fail as a whole. */
const ENTRY_CHARS = 16_000;

const TELL: Record<Shut, string> = {
  archived: "The owner put this project away. It was open and is closed now, and is no longer in your list",
  left: "The owner took you off this project. It was open and is closed now, and is no longer in your list",
  replaced: "The owner put this project back to how it was in a backup. It was open and is closed now: what you read of it may be wrong, so open it again before you go on with it",
};

const ABOUT = `Beside your own notes there are those about the owner, which every agent of theirs has: the space \`${OWNER}\` of the memory tools, its entry note in this context. What is about the owner goes there, how you do things into your own notes, and what is about one project into that project's. What the owner wrote in any of them is what they require, and stays as they wrote it: when it no longer holds, ask them with memory_ask_owner.`;
const ABOUT_PROJECTS = `Projects are what you and the owner work on, each with notes of its own. The list in this context has yours, with the first line of where each stands. When something is about one of them, project_open it first, wherever it was said: what you know of it is in there, not here. While it is open its notes are a space of the memory tools, by its name. It stays open until project_close, or until your context starts anew or is compacted: then open again what you still need. When its state changed, write where it stands with project_status, which the owner and other agents may write over as you may over theirs. Decisions and facts that last go into its other notes.`;

/**
 * Which context the agent is in, told here only: another one with each new
 * session, and with each compaction, after which what a tool gave may be gone.
 * The session is the one a turn's blocks go to (`scope.session`), the same
 * after a resume; not `scope.opening`, which also comes when a new session
 * then fails and the old one goes on. It does not tell of compactions: the
 * engine's ledger counts those.
 */
const contextOf = (session: string, l: Ledger) => `${session}/${l.used.compactions}`;

/** What is about the owner, as the kit has an agent's own notes: the entry note and the list of notes. */
const ABOUT_OWNER = { id: "memory.owner", kind: "memory:owner" };

export interface ProjectPluginOptions {
  projects: Projects;
  /** Its calls that the owner was asked about. */
  held: HeldCalls;
  agent: string;
  /** What the agent was given that can hang on projects. */
  given(): GivenPlugin[];
  /** What the agent's context engine keeps of its session; null: nothing yet, or it cannot be read now. */
  ledger(): Promise<Ledger | null>;
  /** The agent's memory: a note it gives is one whose changes the session is told of. */
  memory: Pick<MemoryPlugin, "read" | "space">;
}

export function projectPlugin({ projects, held, agent, given: plugins, ledger, memory }: ProjectPluginOptions): AgentPlugin {
  /** The session of the last turn; null: there was none in this process. */
  let session: string | null = null;
  const context = async () => {
    const l = session === null ? null : await ledger();
    return l && contextOf(session!, l);
  };
  /** Closes what it opened in a context that is over: before a turn is given the list, before a tool goes by what is open, and after a turn, for the app. */
  const startAnew = async () => {
    const now = await context();
    if (now !== null) projects.reset(agent, now);
    return now;
  };
  /** What was given to the session last, to be told no more once a turn began with it. */
  let telling: { project: string; at: number }[] = [];

  /** A note of a space it has now, as it is given to the model: every tool here reads it this way, so that the session is told what others change in it from then on. */
  const given = async (name: string, space: MemorySpace, key: string): Promise<{ text: string; version: number; at: number }> => {
    const n = await memory.read(name, key);
    // One that was emptied has a version to write on, though it is not there.
    const { version, at } = await noteOf(space, key);
    return { text: n?.content.trim() ?? "", version, at };
  };

  const named = async (name: string) => {
    const mine = await projects.list(agent);
    const said = name.replace(/\s+/g, " ").trim();
    return { mine, said, p: mine.find((x) => x.name === said) ?? mine.find((x) => x.name.toLowerCase() === said.toLowerCase()) };
  };
  /** `context`: the one it is asked in. */
  const find = async (name: string): Promise<{ id: string; name: string; context: string | null } | ToolResult<never>> => {
    const context = await startAnew();
    const { mine, said, p } = await named(name);
    return p ? { ...p, context } : fail("not_found", `no project ${said}. ${mine.length ? `There are: ${mine.map((x) => x.name).join(", ")}` : "You have none"}`);
  };
  const project = s.string({ min: 1 }).describe("Its name, as in the list.");
  const status = ({ text, version, at }: Awaited<ReturnType<typeof given>>) => (text ? `${STATUS_NOTE} (where it stands, written ${new Date(at).toISOString()}, version ${version}):\n${text}` : `${STATUS_NOTE}: nobody wrote where it stands yet.`);

  const tools = [
    defineTool({
      name: "project_open",
      description: "Open a project: returns its entry note, where it stands and what is to do there, and lets the memory tools have its notes, as the space of its name. It stays open until project_close, a new session or a compaction. Opening it again reads it anew.",
      input: s.object({ project }),
      effect: "write",
      idempotent: true,
      run: async (input) => {
        const p = await find(input.project);
        if ("ok" in p) return p;
        const was = projects.seen(agent, p.id);
        if (was === null && projects.opened(agent).length >= MOST_OPEN) return fail("conflict", `${MOST_OPEN} projects are open, and that is the most: project_close one first`);
        // In its turn: the version it is opened at is that of the notes as they are then.
        return projects.inTurn<ToolResult>(p.id, async (space) => {
          // Open first: only notes it has can be given to it.
          projects.open(agent, p.id, was ?? 0, p.context);
          try {
            const entry = space.policy.layout.entry;
            const { text } = await given(p.name, space, entry);
            const now = await given(p.name, space, STATUS_NOTE);
            const mounted = [...OWN_PLUGINS.filter((plugin) => projects.mounted(p.id, { plugin })), ...plugins().flatMap((x) => (projects.mounted(p.id, x) ? [x.name] : []))];
            const todo = projects.mounted(p.id, { plugin: "todo" }) ? projects.todosOf(p.id).filter((t) => !t.doneAt) : [];
            const others = (await space.store.list()).filter((d) => !d.deleted && d.key !== entry && d.key !== STATUS_NOTE).map((d) => d.key);
            const shown = text.length > ENTRY_CHARS ? `${text.slice(0, ENTRY_CHARS)}\n… (cut: ${text.length} characters in all)` : text;
            projects.open(agent, p.id, now.version, p.context);
            const toDo = todo.length ? [`To do:\n${todo.map((t) => todoLine(t, agent, projects.nameOf)).join("\n")}`] : [];
            const cwd = projects.all().find((x) => x.id === p.id)?.cwd;
            const hangs = `Plugins on it: ${mounted.join(", ") || "none"}.${cwd ? ` The workers you send for it work in ${expand(cwd)}. You may send files from there, by their full path.` : ""}`;
            return ok(
              { project: p.name, plugins: mounted, ...(cwd ? { cwd } : {}), todo, entry: text, status: now.text, notes: others },
              [`${p.name} is open. Its notes: the memory tools with space "${p.name}". ${hangs}`, ...toDo, shown ? `${entry}:\n${shown}` : `${entry}: nothing is written there yet.`, status(now), ...(others.length ? [`Other notes: ${others.join(", ")}`] : [])].join("\n\n"),
            );
          } catch (e) {
            if (was === null) projects.close(agent, p.id);
            throw e;
          }
        });
      },
    }),
    defineTool({
      name: "project_close",
      description: "Close a project you are done with. Its notes stay as they are.",
      input: s.object({ project }),
      effect: "write",
      idempotent: true,
      run: async (input) => {
        const p = await find(input.project);
        if ("ok" in p) return p;
        return ok({ project: p.name }, projects.close(agent, p.id) ? `${p.name} is closed.` : `${p.name} was not open.`);
      },
    }),
    defineTool({
      name: "project_status",
      description: "Write where an open project stands, in place of all that was written there: what is done, what is next, whom it waits for. Its first line is what the list shows, so say the most important there, short. Not what is decided for good.",
      input: s.object({ project, text: s.string({ min: 1, max: STATUS_MAX }) }),
      effect: "write",
      idempotent: true,
      run: async (input, c) => {
        const agreed = held.at(c.call.id, input.project);
        if (agreed && "gone" in agreed) return fail("denied", agreed.gone);
        const p = agreed ? { ...agreed, context: await startAnew() } : await find(input.project);
        if ("ok" in p) return p;
        const text = input.text.trim();
        if (!text) return fail("invalid_input", "text: it says nothing");
        return projects.inTurn<ToolResult>(p.id, async (space) => {
          // Read in its turn: what another write just before this one left is seen.
          const open = projects.seen(agent, p.id);
          let seen = open;
          // One held by a daemon that did not keep it yet goes by what the agent has read, as any other.
          if (agreed?.was !== undefined) {
            // The owner agreed to it over what was there when they were asked, whatever the agent has read since.
            const now = await noteOf(space, STATUS_NOTE);
            if (now.text.trim() !== agreed.was) return fail("conflict", NOT_DONE.written(p.name));
            seen = now.version;
          }
          if (seen === null) return fail("denied", `${p.name} is not open: project_open it first, to know what you write over`, { retry: "fix_input" });
          const scope = c.scope as TurnScope;
          const r = await space.write(STATUS_NOTE, `${text}\n`, { kind: "turn", id: scope.turn, author: "agent", at: new Date().toISOString() }, { bases: new Map([[STATUS_NOTE, seen]]) });
          if (!r.ok && r.reason !== "conflict") return fail("denied", `it was not written: ${r.reason === "guard" ? r.violations.map((v) => v.kind).join(", ") : r.detail}`);
          if (r.ok) projects.wrote(p.id, scope.turn, agent);
          // The owner agreed to each of those they were asked about together: this one is no change behind their back to the next.
          if (r.ok && agreed?.was !== undefined) projects.stands(agent, p.id, agreed.was, text);
          // It stays closed.
          if (open === null) return r.ok ? ok({ project: p.name, version: (await noteOf(space, STATUS_NOTE)).version }, "Written. The list shows its first line from the next turn on.") : fail("conflict", NOT_DONE.written(p.name));
          // Read back, so that what it wrote is not told to it as another's.
          const now = await given(p.name, space, STATUS_NOTE);
          projects.open(agent, p.id, now.version, p.context);
          if (!r.ok) return fail("conflict", `Someone else wrote it since you read it. Take that in and write it again.\n\n${status(now)}`);
          return ok({ project: p.name, version: now.version }, "Written. The list shows its first line from the next turn on.");
        });
      },
    }),
  ];

  /** What the memory tools do in notes that are not the agent's own. */
  const spaces: ToolPolicy<TurnScope> = {
    id: "projects",
    async before(call, tool, scope) {
      const { space, key } = (call.input ?? {}) as { space?: unknown; key?: unknown };
      // In a conversation with others nothing is opened: what it has of the notes it may read (`agent.ts`), and writes none.
      if (scope.run !== undefined) return allow;
      if (OF_TODOS.has(call.tool)) await startAnew();
      if (!OF_NOTES.has(call.tool) || typeof space !== "string") return allow;
      await startAnew();
      const agreed = held.at(call.id, space);
      const no = agreed && ("gone" in agreed ? agreed.gone : await held.lend(call.id, space, agreed.id, () => memory.space()));
      if (no) return { deny: no };
      const at = agreed && "id" in agreed ? agreed : projects.spaces(agent).find((x) => x.name === space);
      if (!at) {
        const { p } = await named(space);
        if (p?.name !== space) return allow;
        return { deny: `${space} is not open: project_open it first` };
      }
      // Its own are as they are without a name.
      if (tool.effect === "read" || at.id === homeOf(agent)) return allow;
      // One way to write it: it goes by the version it was read at, and is short.
      if (at.id !== OWNER && key === STATUS_NOTE) return { deny: "where a project stands is written with project_status" };
      projects.wrote(at.id, scope.turn, agent);
      return allow;
    },
    after(call, _tool, scope, r) {
      if (scope.run !== undefined) return;
      held.back(call.id);
      const { space, key } = (call.input ?? {}) as { space?: unknown; key?: unknown };
      if (call.tool !== "memory_read" || key !== STATUS_NOTE || !r.ok) return;
      const at = projects.spaces(agent).find((x) => x.name === space);
      // It knows this one now, and may write over it.
      if (at && at.id !== OWNER) projects.read(agent, at.id, (r.value as { version: number }).version);
    },
  };

  /** Of the notes as they are now: a backup may have put others in their place. */
  const owners = () => projects.spaces(agent).find((x) => x.id === OWNER)?.space;
  const aboutOwner: ContextSource = {
    id: ABOUT_OWNER.id,
    blocks: async (scope) => {
      const space = owners();
      return space ? memorySource(space, ABOUT_OWNER).blocks(scope) : [];
    },
  };
  const ownerNotes: Resolver = {
    id: ABOUT_OWNER.id,
    kinds: [ABOUT_OWNER.kind],
    resolve: async (ref, o) => {
      const space = owners();
      return space ? memoryResolver(space, ABOUT_OWNER).resolve(ref, o) : null;
    },
  };

  return {
    name: "projects",
    setup: () => ({
      instructions: async () => [ABOUT, ABOUT_CONTACTS, ...((await projects.list(agent)).length ? [ABOUT_PROJECTS] : [])].join("\n\n"),
      tools,
      toolPolicies: [spaces],
      resolvers: [ownerNotes],
      sources: [
        aboutOwner,
        {
          id: "projects",
          async blocks(scope) {
            // None in an opening, which may not come about.
            if (scope.session !== undefined) {
              session = scope.session;
              await startAnew();
            }
            const mine = await projects.list(agent);
            const untold = projects.untold(agent);
            telling = untold.map(({ project, at }) => ({ project, at }));
            return [
              ...(mine.length ? [{ id: "projects.list", source: "projects", delivery: "stable", text: mine.map((p) => `- ${p.name}${p.line ? `: ${p.line}` : ""}`).join("\n"), summary: `${mine.length} projects`, priority: 60 } satisfies Block] : []),
              ...untold.map((x): Block => ({ id: `projects.shut.${x.project}`, source: "projects", delivery: "once", key: `projects.shut.${x.project}@${x.at}`, text: `${TELL[x.why]}: ${x.name}`, priority: 80 })),
            ];
          },
        },
      ],
      observe: {
        run(e, run) {
          if (run !== null) return;
          // It may be closing: then there is nothing to read, and nobody to show it to.
          if (e.kind === "turn_ended") void startAnew().catch(() => undefined);
          if (e.kind !== "turn_started") return;
          for (const x of telling.splice(0)) projects.told(agent, x.project, x.at);
        },
      },
    }),
  };
}

/** The tools that take a project it has open. */
const OF_TODOS = new Set<string>(Object.values(TODO_TOOLS));
/** The kit's tools over notes, which take a space by name. */
const OF_NOTES = new Set(["memory_list", "memory_read", "memory_write", "memory_edit", "memory_delete", "memory_search"]);
