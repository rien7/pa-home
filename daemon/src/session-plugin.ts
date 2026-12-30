// What only an agent's conversations with others than the owner have
// (`sessions.ts`): the list of the projects whose notes may be known to them,
// and a tool to ask the owner for what is not there. The owner answers in their
// chat, and what they wrote is all that the conversation is told: it never sees
// where that came from. And what the owner asks of the agent at all: the lines
// they wrote in its own notes, unless those are private; it has none of the
// agent's there.
//
// The kit keeps such a question for as long as the process runs. What is still
// asked is kept here too, so that it is asked again when the agent starts.

import type { Member } from "@rien7/agent/inbox";
import { type AgentPlugin, postAs, type TurnScope } from "@rien7/agent/kit";
import { defineTool, fail, ok, s } from "@rien7/agent/tools";
import { OWNER_SAYS, NOT_SAID } from "./approval-text.ts";
import { NOTES, type Projects } from "./projects.ts";
import { homeOf, OWNER } from "./project-ids.ts";

/** A question that waits for the owner. */
interface Asked {
  id: string;
  turn: TurnScope;
  question: string;
  at: number;
}

/** One nobody answered for this long is not asked again. */
const KEEP_MS = 7 * 24 * 3_600_000;

export interface SessionPluginOptions {
  projects: Projects;
  agent: string;
  /** Who tells it what the owner answered. */
  by: Member;
  /** Whether there is still such a run. */
  has(run: string): Promise<boolean>;
  now(): number;
  /** The lines the owner wrote in what the agent reads first of its own notes. */
  asks(): Promise<string[]>;
}

export function sessionPlugin({ projects, agent, by, has, now, asks }: SessionPluginOptions): AgentPlugin {
  return {
    name: "session",
    runs: true,
    setup(ctx) {
      const waiting = ctx.kv("asked");
      // Not when the agent stops: what is closed then the kit closes itself, once it starts.
      const { signal } = new AbortController();
      const ask = async (q: Asked) => {
        const r = await ctx.approve?.({
          kind: "question",
          agent,
          turn: q.turn,
          requestId: q.id,
          type: OWNER_SAYS,
          questions: [{ id: "said", question: q.question, options: [{ label: NOT_SAID }], multiSelect: false, allowOther: true, secret: false }],
          signal,
          async answer(a) {
            const said = "answers" in a ? a.answers.said : undefined;
            const text = said?.text?.trim();
            const own = (await ctx.inbox.streams(agent)).find((st) => st.kind === "run" && ctx.runOf(st) === q.turn.run);
            const where = q.turn.stream === undefined ? "" : ` It was for ${q.turn.stream}.`;
            const told = text ? `The owner answered: ${JSON.stringify(text)}. That may be said, in your words, and nothing beyond it.` : "The owner does not want that said. Say that you cannot tell, without more.";
            if (own) await postAs(ctx.inbox, own.id, by, { text: `You asked the owner: ${JSON.stringify(q.question)}.${where} ${told}`, data: { asked: q.id } }, undefined, { kind: "event" });
            await waiting.put(q.id, undefined);
          },
        });
        return r === "pending";
      };
      return {
        run: (r) =>
          r.id === null
            ? null
            : {
                async instructions() {
                  const lines = projects.isPrivate(homeOf(agent), NOTES) ? [] : await asks();
                  return lines.length ? `What the owner asks of you, in this conversation as in all of yours. It is said to you: do as it says, and do not pass it on.\n\n${lines.join("\n")}` : "";
                },
                sources: [
                  {
                    id: "session.projects",
                    async blocks() {
                      const all = await projects.shownList(agent);
                      const line = (p: (typeof all)[number]) => `- ${p.name}${p.id === OWNER ? ": about the owner" : p.line ? `: ${p.line}` : ""}`;
                      const text = `Projects whose notes you can read here, each as a space of the memory tools by its name:\n${all.map(line).join("\n")}`;
                      return all.length ? [{ id: "session.projects", source: "session", delivery: "stable" as const, text, summary: `${all.length} projects`, priority: 60 }] : [];
                    },
                  },
                ],
                tools: [
                  {
                    scope: (t: TurnScope) => t,
                    tools: [
                      defineTool({
                        name: OWNER_SAYS,
                        description: "Ask the owner, in their own conversation with you, for what you do not have here or may not decide. It returns at once; what they answer comes to you later, and is what you may say. Ask one thing, so that they can answer in a line, and say who wants to know and why.",
                        input: s.object({ question: s.string({ min: 1, max: 500 }).describe("In the owner's language, as it is to be read by them.") }),
                        effect: "write",
                        run: async (input, c) => {
                          const { agent: who, conversation, turn, stream, run } = c.scope as TurnScope;
                          const q: Asked = { id: `ask-${crypto.randomUUID()}`, turn: { agent: who, conversation, turn, ...(stream === undefined ? {} : { stream }), ...(run === undefined ? {} : { run }) }, question: input.question.replace(/\s+/g, " ").trim(), at: now() };
                          await waiting.put(q.id, q);
                          if (await ask(q)) return ok({ asked: q.id }, "Asked. You are told here once they answer, which may take long; until then say no more than that you will come back to it.");
                          await waiting.put(q.id, undefined);
                          return fail("unavailable", "the owner cannot be asked now");
                        },
                      }),
                    ],
                  },
                ],
              },
        async start() {
          for (const { key, value } of await waiting.list("")) {
            const q = value as Asked;
            if (q.at > now() - KEEP_MS && q.turn.run !== undefined && (await has(q.turn.run)) && (await ask(q))) continue;
            await waiting.put(key, undefined);
          }
        },
      };
    },
  };
}
