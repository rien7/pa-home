// What the owner wrote in the notes, an agent cannot change: the kit's guard
// refuses it. This is how it asks for that: the call is held, the owner is
// asked in their chat with the line as it is and as it would be, and once they
// agree it is run as it was made and written in their name. Refused, or not
// answered in time, nothing changes.

import { type AgentPlugin, type TurnScope } from "@rien7/agent/kit";
import type { MemorySpace } from "@rien7/agent/memory";
import { splitLines } from "@rien7/agent/memory/core";
import { allow, defineTool, fail, ok, s, type ToolPolicy, ToolFailure } from "@rien7/agent/tools";
import { ASK_OWNER, lineBody } from "./approval-text.ts";
import { type HeldCalls, isApplied } from "./held-calls.ts";
import { editMemory, theirsIn } from "./memory.ts";
import { homeOf, OWNER } from "./project-ids.ts";
import { type Projects } from "./projects.ts";
import { Refused } from "./refused.ts";

/** Longest a line may become. */
const LINE_MAX = 500;

type Input = { space?: string | undefined; key: string; old: string; new?: string | undefined };

/** The line that says this, of those the owner wrote; or why there is none to ask about. */
async function lineIn(space: MemorySpace, { key, old, new: to }: Input): Promise<{ index: number; was: string; text: string | null } | string> {
  const text = (await space.load()).snapshot.get(key);
  if (text === undefined) return `there is no note ${key}`;
  const said = lineBody(old);
  const [meta, same] = [await space.meta(), splitLines(text).filter((l) => l.id && lineBody(l.raw) === said)];
  if (!same.length) return `${key} has no such line: give one line of it, whole, as it reads`;
  const theirs = same.find((l) => theirsIn(space, key, meta.get(l.id!)));
  if (!theirs) return "the owner did not write that line: change it yourself";
  if (to === undefined) return { index: theirs.index, was: theirs.raw, text: null };
  if (/[\r\n]/.test(to) || !lineBody(to)) return "new: one line that says something; leave it out to remove the line";
  if (lineBody(to) === said) return "new: it says the same";
  // Its indentation and list marker stay.
  return { index: theirs.index, was: theirs.raw, text: theirs.raw.slice(0, theirs.raw.indexOf(said)) + lineBody(to) };
}

export interface OwnerLineOptions {
  projects: Projects;
  agent: string;
  /** Its calls that the owner was asked about. */
  held: HeldCalls;
  /** The agent's own notes. */
  home(): MemorySpace;
  now(): number;
}

export function ownerLinePlugin({ projects, held, agent, home, now }: OwnerLineOptions): AgentPlugin {
  /** On the notes a call names, with nothing else done to them meanwhile. A project need not be open any more once the owner answers. */
  const on = async <T>(call: string, space: string | undefined, f: (space: MemorySpace, project: string) => Promise<T>): Promise<T | { nowhere: string }> => {
    if (space === undefined) return f(home(), homeOf(agent));
    const agreed = held.at(call, space);
    if (agreed && "gone" in agreed) return { nowhere: agreed.gone };
    const id = agreed?.id ?? (space === OWNER ? OWNER : (await projects.list(agent)).find((p) => p.name === space)?.id);
    return id === undefined ? { nowhere: `no space ${space}` } : projects.inTurn(id, (s) => f(s, id));
  };

  const tool = defineTool({
    name: ASK_OWNER,
    description: "Ask the owner to have a line they wrote in the notes changed, or removed. They are asked in their chat; if they agree it is changed as given here and you are told. For lines the memory tools refuse to change.",
    input: s.object({
      key: s.string({ min: 1 }).describe("The note it is in, e.g. MEMORY.md"),
      old: s.string({ min: 1 }).describe("The whole line, as it reads."),
      new: s.string({ min: 1, max: LINE_MAX }).describe("The whole line, as it should read. Without it: the line is removed.").optional(),
      space: s.string({ min: 1 }).describe("The space of notes, by name. Without it: your own.").optional(),
    }),
    effect: "write",
    // Only once the owner agreed: the policy below holds every call.
    run: async (input, c) => {
      const r = await on(c.call.id, input.space, async (space) => {
        const line = await lineIn(space, input);
        if (typeof line === "string") return line;
        await editMemory(space, [{ key: input.key, index: line.index, was: line.was, text: line.text }], now());
        return null;
      }).catch((e) => {
        throw e instanceof Refused ? new ToolFailure("conflict", e.message) : e;
      });
      if (r !== null && typeof r === "object") return fail("not_found", r.nowhere);
      return r === null ? ok({ key: input.key }, input.new === undefined ? "Removed, as the owner agreed." : "Changed, as the owner agreed.") : fail("conflict", r);
    },
  });

  return {
    name: "owner-line",
    setup() {
      const hold: ToolPolicy<TurnScope> = {
        id: "owner-line",
        async before(call) {
          if (call.tool !== ASK_OWNER) return allow;
          const input = call.input as Input;
          const line = await on(call.id, input.space, async (space, project) => ({ project, line: await lineIn(space, input) }));
          if ("nowhere" in line) return { deny: line.nowhere };
          if (typeof line.line === "string") return { deny: line.line };
          if (!isApplied(call.id)) held.keep(call.id, line.project);
          return { hold: { reason: "the owner wrote it, so it is theirs to change", everyTime: true, apply: "on_answer" } };
        },
      };
      return { tools: [{ tools: [tool], scope: (t: TurnScope) => t }], toolPolicies: [hold] };
    },
  };
}
