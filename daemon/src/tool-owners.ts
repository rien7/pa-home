// Whose a tool is, of what an agent was given (its servers, its plugins'
// servers and code): each plugin is wrapped, so it is known of the plugin that
// gives it, not read off its name. A plugin gives its tools to all of the
// agent's conversations, or to each as it is opened (`PluginParts.run`).

import type { AgentPlugin, PluginParts } from "@rien7/agent/kit";
import type { GivenPlugin } from "../../protocol/src/index.ts";

type ToolEntry = NonNullable<PluginParts["tools"]>[number];
const toolsOf = (x: ToolEntry) => ("run" in x ? [x] : typeof x.tools === "function" ? x.tools() : x.tools);

export interface ToolOwners {
  /** `p`, whose tools are those of `m`. */
  of(m: GivenPlugin, p: AgentPlugin): AgentPlugin;
  /** Whose tool it is; undefined: of nothing the agent was given. */
  whose(tool: string): GivenPlugin | undefined;
}

export function toolOwners(): ToolOwners {
  /** By the plugin, and the conversation when it is that one's alone. */
  const all = new Map<string, { m: GivenPlugin; sets: readonly ToolEntry[] }>();
  return {
    of: (m, p) => ({
      ...p,
      async setup(ctx) {
        /** In place: what it says of itself elsewhere may be read anew each time. */
        const known = <T extends Pick<PluginParts, "tools">>(parts: T, ...conversation: (string | null)[]): T => {
          all.set(JSON.stringify([p.name, ...conversation]), { m, sets: parts.tools ?? [] });
          return parts;
        };
        const parts = known(await p.setup(ctx));
        const { run } = parts;
        if (!run) return parts;
        return Object.assign(parts, {
          async run(r: Parameters<typeof run>[0]) {
            const its = await run.call(parts, r);
            return its && known(its, r.id);
          },
        });
      },
    }),
    whose: (tool) => [...all.values()].find(({ sets }) => sets.some((x) => toolsOf(x).some((t) => t.name === tool)))?.m,
  };
}
