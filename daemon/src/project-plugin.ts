// What an agent has of its projects: the list in every session's context (each
// with the first line of where it stands), and tools to open one, close it and
// say where it stands. Everything here is read by the model only, so it is in
// the kit's own language.
//
// What is open is what the session's context holds, so a new session starts
// with nothing open; the agent opens again what it needs. A project the owner
// put away is closed for it, and it is told once, at its next turn.
//
// To come with the kit's next version, and not made up for here: the owner's
// notes and those of open projects in the memory tools (`memory({ spaces })`,
// given what `projects.space` gives, not opened again), changes others make to
// them told to a running session, the owner's lines kept from being changed by
// an agent, and the tools of plugins opened by plugin.

import type { Block, ContextScope } from "@rien7/agent/context/core";
import type { AgentPlugin, TurnScope } from "@rien7/agent/kit";
import type { MemorySpace } from "@rien7/agent/memory";
import { defineTool, fail, ok, s, type ToolResult } from "@rien7/agent/tools";
import { STATUS_NOTE } from "../../protocol/src/index.ts";
import { MOST_OPEN, noteOf, type Projects, type Shut } from "./projects.ts";

/** Most of the entry note that is given at once: past it the call would fail as a whole. */
const ENTRY_CHARS = 16_000;
const STATUS_CHARS = 4_000;

const TELL: Record<Shut, string> = {
  archived: "The owner put this project away. It was open and is closed now, and is no longer in your list",
  left: "The owner took you off this project. It was open and is closed now, and is no longer in your list",
};

const ABOUT = `Projects are what you and the owner work on, each with notes of its own. The list in this context has yours, with the first line of where each stands. When something is about one of them, project_open it first, wherever it was said: what you know of it is in there, not here. What you opened stays open until project_close or a new session. When its state changed, write where it stands with project_status. The rest of its notes the owner writes for now; what they wrote there is what they require of it.`;

/**
 * Whether the context starts anew, without what was opened: decided here only.
 * An opening also comes when a new session then fails and the old one goes on;
 * what was open is closed then too, and the agent has to open it again. The
 * kit's next version says which session it is (`scope.session`): then that is
 * kept beside what is open, which is closed when a turn's is another.
 */
const startsAnew = (scope: ContextScope) => scope.opening !== undefined;

/**
 * A note as it is given to the model: every tool here reads it this way. With
 * the kit's next version through `memory().read(space, key)`, so that the
 * session is told what others change in it from then on.
 */
async function given(space: MemorySpace, key: string): Promise<{ text: string; at: number; version: number }> {
  const n = await noteOf(space, key);
  return { ...n, text: n.text.trim() };
}

export function projectPlugin(projects: Projects, agent: string): AgentPlugin {
  /** What was given to the session last, to be told no more once a turn began with it. */
  let telling: { project: string; at: number }[] = [];

  const find = async (name: string): Promise<{ id: string; name: string } | ToolResult<never>> => {
    const mine = await projects.list(agent);
    const said = name.replace(/\s+/g, " ").trim();
    const p = mine.find((x) => x.name === said) ?? mine.find((x) => x.name.toLowerCase() === said.toLowerCase());
    return p ?? fail("not_found", `no project ${said}. ${mine.length ? `There are: ${mine.map((x) => x.name).join(", ")}` : "You have none"}`);
  };
  const project = s.string({ min: 1 }).describe("Its name, as in the list.");
  const status = ({ text, version, at }: Awaited<ReturnType<typeof given>>) => (text ? `${STATUS_NOTE} (where it stands, written ${new Date(at).toISOString()}, version ${version}):\n${text}` : `${STATUS_NOTE}: nobody wrote where it stands yet.`);

  const tools = [
    defineTool({
      name: "project_open",
      description: "Open a project: returns its entry note and where it stands. It stays open until project_close or a new session. Opening it again reads it anew.",
      input: s.object({ project }),
      effect: "write",
      idempotent: true,
      run: async (input) => {
        const p = await find(input.project);
        if ("ok" in p) return p;
        const open = projects.opened(agent);
        if (!open.includes(p.id) && open.length >= MOST_OPEN) return fail("conflict", `${MOST_OPEN} projects are open, and that is the most: project_close one first`);
        const space = await projects.space(p.id);
        const entry = space.policy.layout.entry;
        const { text } = await given(space, entry);
        const now = await given(space, STATUS_NOTE);
        const shown = text.length > ENTRY_CHARS ? `${text.slice(0, ENTRY_CHARS)}\n… (cut: ${text.length} characters in all)` : text;
        projects.open(agent, p.id, now.version);
        return ok({ project: p.name, entry: shown, status: now.text }, [`${p.name} is open.`, shown ? `${entry}:\n${shown}` : `${entry}: nothing is written there yet.`, status(now)].join("\n\n"));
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
      input: s.object({ project, text: s.string({ min: 1, max: STATUS_CHARS }) }),
      effect: "write",
      idempotent: true,
      run: async (input, c) => {
        const p = await find(input.project);
        if ("ok" in p) return p;
        const text = input.text.trim();
        if (!text) return fail("invalid_input", "text: it says nothing");
        return projects.write<ToolResult>(p.id, async (space) => {
          // Read in its turn: what another write just before this one left is seen.
          const seen = projects.seen(agent, p.id);
          if (seen === null) return fail("denied", `${p.name} is not open: project_open it first, to know what you write over`, { retry: "fix_input" });
          const scope = c.scope as TurnScope;
          const r = await space.write(STATUS_NOTE, `${text}\n`, { kind: "turn", id: scope.turn, author: "agent", at: new Date().toISOString() }, { bases: new Map([[STATUS_NOTE, seen]]) });
          if (r.ok) {
            const version = r.docs[0]?.version ?? seen;
            projects.open(agent, p.id, version);
            return ok({ project: p.name, version }, `Written. The list shows its first line from the next turn on.`);
          }
          if (r.reason !== "conflict") return fail("denied", `it was not written: ${r.reason === "guard" ? r.violations.map((v) => v.kind).join(", ") : r.detail}`);
          const now = await given(space, STATUS_NOTE);
          projects.open(agent, p.id, now.version);
          return fail("conflict", `Someone else wrote it since you read it. Take that in and write it again.\n\n${status(now)}`);
        });
      },
    }),
  ];

  return {
    name: "projects",
    setup: () => ({
      instructions: async () => ((await projects.list(agent)).length ? ABOUT : ""),
      tools,
      sources: [
        {
          id: "projects",
          async blocks(scope) {
            if (startsAnew(scope)) projects.reset(agent);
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
        run(e) {
          if (e.kind !== "turn_started") return;
          for (const x of telling.splice(0)) projects.told(agent, x.project, x.at);
        },
      },
    }),
  };
}
