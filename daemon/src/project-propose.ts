// An agent that sees something will take many sessions may say that it should be
// a project. It makes none by itself: the call is held, the owner is asked in
// their chat with the name and why, and once they agree the project is made,
// with the agent in it, and is open for it. Where there is one of that name
// already, none is made: the ask says so, and what they agree to is that the
// agent has that one, taken back when it was put away.

import type { AgentPlugin, TurnScope } from "@rien7/agent/kit";
import { allow, defineTool, ok, s, ToolFailure } from "@rien7/agent/tools";
import { PROPOSE, type Proposed } from "./approval-text.ts";
import { calledBy } from "./project-ids.ts";
import { MOST_OPEN, type ProjectRow, type Projects } from "./projects.ts";
import { Refused } from "./refused.ts";
import { cleanName } from "./templates.ts";

export interface ProposeOptions {
  projects: Projects;
  agent: string;
  /** The owner agreed and it was done: how the project was, `null`: there was none, and how it is. */
  made(was: ProjectRow | null, now: ProjectRow): void;
}

export function proposePlugin({ projects, agent, made }: ProposeOptions): AgentPlugin {
  const called = (name: string) => {
    const all = projects.all();
    return all.find((p) => p.name === name) ?? all.find((p) => p.name.toLowerCase() === name.toLowerCase()) ?? null;
  };
  const tool = defineTool({
    name: PROPOSE,
    description:
      "Propose a new project to the owner: for something you and they will work on over many sessions, with facts and a state of its own to keep, that none in your list is about. Not for what is done in one go. They are asked in their chat; if they agree it is made, you take part in it, it is open, and you are told.",
    input: s.object({
      name: s.string({ min: 1, max: 40 }).describe("Short, as the owner would call it, in their language."),
      why: s.string({ min: 1, max: 300 }).describe("Why it should be one, in a sentence, in the owner's language, as it is to be read by them."),
    }),
    effect: "write",
    // Only once the owner agreed: the policy below holds every call.
    run: async (input) => {
      const name = cleanName(input.name);
      const was = called(name);
      try {
        const id = was?.id ?? projects.save({ name, agents: [agent] });
        if (was?.archivedAt) projects.restore(id);
        if (was) projects.join(id, agent);
        const now = projects.all().find((p) => p.id === id)!;
        made(was, now);
        const open = projects.opened(agent).includes(id) || projects.opened(agent).length < MOST_OPEN;
        // None of its notes were given to it: what is there, it has yet to read.
        if (open) projects.open(agent, id, projects.seen(agent, id) ?? 0, null);
        const as = calledBy(now.name);
        const how = open ? `It is open: its notes are the space "${as}" of the memory tools.${was ? " project_open it to read what is there." : ""}` : "It is not open, as too many others are: project_close one, then project_open it.";
        return ok({ project: as, made: !was, open }, `${was ? `${as} was there already, and you take part in it now` : `${as} is made, and you take part in it`}. ${how}`);
      } catch (e) {
        throw e instanceof Refused ? new ToolFailure("conflict", e.message) : e;
      }
    },
  });
  return {
    name: "propose",
    setup: () => ({
      tools: [{ tools: [tool], scope: (t: TurnScope) => t }],
      toolPolicies: [
        {
          id: "propose",
          before(call) {
            if (call.tool !== PROPOSE) return allow;
            let name: string;
            try {
              name = cleanName((call.input as { name: string }).name);
            } catch (e) {
              return { deny: e instanceof Error ? e.message : String(e) };
            }
            const there = called(name);
            const mine = there?.agents.includes(agent) ?? false;
            if (there && mine && !there.archivedAt) return { deny: `you have it already: project_open ${calledBy(there.name)}` };
            const details: Proposed = there ? { there: there.name, away: !!there.archivedAt, joins: !mine } : {};
            return { hold: { reason: "projects are the owner's to make", details, everyTime: true, apply: "on_answer" } };
          },
        },
      ],
    }),
  };
}
