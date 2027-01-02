// What an agent does only once the owner agrees, whatever it was set to be let
// do otherwise. The call is held and the owner asked, with what would be done;
// once they agree it is run as it was made (`held-calls.ts`), and each time
// anew: there is no answer that lasts.
//
// - In a conversation with others than the owner (`sessions.ts`) it changes
//   nothing of a project by itself: neither what there is to do nor by a tool
//   it was given. Its own notes of whom it is with it writes, and the others it
//   has there it only reads (`agent.ts`).
// - In the owner's own, it hangs no plugin on a project, nor takes one off:
//   that changes what is there to be read by whom.
//
// What else a call may do goes by what the owner set: of what the agent was
// given, its ask (`plugins.ts`, `plugin-code.ts`); of the runtime's own tools,
// how their requests are answered (`own-tools.ts`). Being private (`mounts.ts`)
// is only about who has it: what is private is not in a conversation with
// others at all.

import type { AgentPlugin, TurnScope } from "@rien7/agent/kit";
import { allow, type ToolPolicy } from "@rien7/agent/tools";
import type { GivenPlugin, Mountable, TodoBy, TodoState } from "../../protocol/src/index.ts";
import { pluginNamed } from "./mounts.ts";
import { OWNER_SAYS } from "./approval-text.ts";
import { type HeldCalls, isApplied } from "./held-calls.ts";
import { type Projects, TODOS } from "./projects.ts";
import { stateOf } from "./todos.ts";
import { doerOf, MOUNT_TOOLS, TODO_TOOLS } from "./todo-plugin.ts";

/** What the held call would do, for the words of the ask (`approval-text.ts`). */
export type HeldChange =
  /** `project` by id, `name` as the agent calls it. */
  | ({ project: string; name: string } & (
    | ({ kind: "todo_add" | "todo_remove" } & Omit<TodoState, "done">)
    | { kind: "todo_change"; was: TodoState; now: TodoState }
    | { kind: "mount"; plugin: Mountable; on: boolean }
  ))
  /** Any other tool, as those of what the agent was given. The call says what, and for which project. */
  | { kind: "call" };
export interface OutsideHold {
  change: HeldChange;
}

/** What a conversation with others may do unasked, or is asked about by what it does: the tools of the kit and of this daemon it has that do more than read. */
const APART = new Set<string>([OWNER_SAYS, ...Object.values(TODO_TOOLS), "memory_write", "memory_edit", "memory_delete", "inbox_read", "message_post", "inbox_done", "remind", "reminder_cancel", "ask_person", "tool_call"]);

export interface OutsideOptions {
  projects: Projects;
  /** Its calls that the owner was asked about. */
  held: HeldCalls;
  agent: string;
  /** What the agent was given that can hang on projects. */
  given(): GivenPlugin[];
  /** Whose of these a tool is. */
  whose(tool: string): GivenPlugin | undefined;
}

export function outsidePlugin({ projects, held, agent, given: plugins, whose }: OutsideOptions): AgentPlugin {
  /** What a call does that is asked about; a string: why it cannot; null: nothing of that. `apart`: in a conversation with others. */
  const changeOf = (tool: string, given: unknown, apart: boolean): HeldChange | string | null => {
    const input = (given ?? {}) as { project?: string; plugin?: string; id?: string; text?: string; by?: TodoBy; agent?: string; done?: boolean };
    if (!apart) {
      if (tool !== MOUNT_TOOLS.on && tool !== MOUNT_TOOLS.off) return null;
      const p = projects.named(agent, String(input.project));
      const plugin = pluginNamed(String(input.plugin), plugins());
      if (!p || !plugin) return null;
      const on = tool === MOUNT_TOOLS.on;
      // Else the tool says why not, or that it is so already.
      return projects.wouldMount(p.id, plugin, on, agent) === true ? { kind: "mount", project: p.id, name: p.name, plugin, on } : null;
    }
    if (whose(tool) || !APART.has(tool)) return { kind: "call" };
    if (!tool.startsWith("todo_")) return null;
    const p = typeof input.project === "string" ? projects.shown(agent, TODOS).find((x) => x.id === projects.named(agent, input.project!)?.id) : undefined;
    if (!p) return null;
    const at = { project: p.id, name: p.name };
    switch (tool) {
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
    setup() {
      const guard: ToolPolicy<TurnScope> = {
        id: "outside",
        before(call, tool, scope) {
          // The owner agreed to it: what may keep it from being done now, its tool says.
          if (tool.effect === "read" || isApplied(call.id)) return allow;
          const apart = scope.run !== undefined;
          const change = changeOf(call.tool, call.input, apart);
          if (change === null) return allow;
          if (typeof change === "string") return { deny: change };
          // A server's call is for its project by the kit's own doing.
          if (change.kind !== "call") held.keep(call.id, change.project);
          const reason = apart ? "the owner is asked before anything is changed from a conversation with others" : "the owner is asked before a plugin is hung on a project or taken off";
          return { hold: { reason, details: { change } satisfies OutsideHold, everyTime: true, apply: "on_answer" } };
        },
      };
      return { toolPolicies: [guard] };
    },
  };
}
