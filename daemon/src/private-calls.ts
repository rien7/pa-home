// The calls of what an agent was given (its servers, its plugins' servers) for
// a project where that is private (`mounts.ts`). What the owner always allows
// of a tool there is allowed there alone: the kit's own hold on it is limited
// to the project the call is for, as `holdWhen({ onlyFor })` limits one. Where
// it is not private the hold is as the kit has it, for the tool wherever it is
// used. A lasting answer for the one never answers the other.
//
// Each plugin is wrapped, so whose a tool is is known of the plugin that gives
// it, not read off its name.

import type { AgentPlugin, PluginParts, TurnScope } from "@rien7/agent/kit";
import type { ToolPolicy } from "@rien7/agent/tools";
import type { GivenPlugin } from "../../protocol/src/index.ts";

type ToolEntry = NonNullable<PluginParts["tools"]>[number];
const toolsOf = (x: ToolEntry) => ("run" in x ? [x] : typeof x.tools === "function" ? x.tools() : x.tools);

export interface PrivateCalls {
  /** `p`, whose tools are those of `m`. */
  of(m: GivenPlugin, p: AgentPlugin): AgentPlugin;
  /** Whose tool it is; undefined: of nothing the agent was given. */
  whose(tool: string): GivenPlugin | undefined;
}

export function privateCalls(isPrivate: (project: string, m: GivenPlugin) => boolean): PrivateCalls {
  const all: { m: GivenPlugin; sets: readonly ToolEntry[] }[] = [];
  return {
    of: (m, p) => ({
      ...p,
      async setup(ctx) {
        const parts = await p.setup(ctx);
        all.push({ m, sets: parts.tools ?? [] });
        if (!parts.toolPolicies) return parts;
        const limited = (policy: ToolPolicy<TurnScope>): ToolPolicy<TurnScope> => {
          const { before } = policy;
          if (!before) return policy;
          return {
            ...policy,
            async before(call, tool, turn) {
              const v = await before.call(policy, call, tool, turn);
              if (!("hold" in v) || turn.mount === undefined || !isPrivate(turn.mount, m)) return v;
              return { hold: { ...v.hold, onlyFor: turn.mount } };
            },
          };
        };
        // In place: what it says of itself elsewhere may be read anew each time.
        return Object.assign(parts, { toolPolicies: parts.toolPolicies.map(limited) });
      },
    }),
    whose: (tool) => all.find(({ sets }) => sets.some((x) => toolsOf(x).some((t) => t.name === tool)))?.m,
  };
}
