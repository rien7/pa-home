// 「它是谁」: who an agent is, in a note of its own notes (`SELF_NOTE`), given
// whole in every conversation of its, those with others too. What the owner
// wrote there binds it, and only they change it (the kit's guard, and
// `owner-line.ts`); the rest it writes itself, as it comes to know how it is
// to be. Before it, what the host knows as facts: its name and the owner's.
// Read by the model only, so it is in the kit's own language.

import type { Block, ContextSource } from "@rien7/agent/context/core";
import type { AgentPlugin, TurnScope } from "@rien7/agent/kit";
import { defaultHealthPolicy, type HealthPolicy } from "@rien7/agent/memory/core";
import type { MemorySpace } from "@rien7/agent/memory";
import { allow, type ToolPolicy } from "@rien7/agent/tools";
import { SELF_NOTE } from "../../protocol/src/index.ts";
import { ASK_OWNER } from "./approval-text.ts";
import { HOME } from "./project-ids.ts";

/** Before the notes, after what the givers say. */
const PRIORITY = 500;

/** It is who it is for as long as it is: it never goes stale. */
export const homeHealth: HealthPolicy = { ...defaultHealthPolicy, staleDaysOf: { ...defaultHealthPolicy.staleDaysOf, [SELF_NOTE]: Number.POSITIVE_INFINITY } };

export const selfLine = (name: string, owner?: string) => `You are ${name}, the personal agent of ${owner?.trim() || "the owner"}.`;

const ABOUT = `${SELF_NOTE}, in your own notes, is who you are: how you speak and go about things, and what you are to the owner. It is given here whole, in every conversation of yours. What the owner wrote there is what they require of you, and stays as they wrote it: when it no longer holds, ask them with ${ASK_OWNER}. The rest you wrote, and is yours to change as you learn how they want you to be. What is about the owner goes in their notes, not here.`;

export function selfText(name: string, owner: string | undefined, note: string | undefined): string {
  const text = note?.trim();
  return [selfLine(name, owner), ABOUT, text ? `${SELF_NOTE}:\n${text}` : `${SELF_NOTE}: nothing is written there yet.`].join("\n\n");
}

export interface SelfPluginOptions {
  name: string;
  /** What the owner goes by now; absent: nothing. */
  owner(): string | undefined;
  /** Its own notes, as they are now. */
  home(): MemorySpace;
}

export function selfPlugin(o: SelfPluginOptions): AgentPlugin {
  const source: ContextSource = {
    id: "self",
    async blocks() {
      const { snapshot } = await o.home().load();
      return [{ id: "self", source: "self", delivery: "stable", text: selfText(o.name, o.owner(), snapshot.get(SELF_NOTE)), priority: PRIORITY } satisfies Block];
    },
    watch: (_conversation, changed) => o.home().watch(changed),
  };
  /** It is always there: emptied, it is begun again. */
  const keep: ToolPolicy<TurnScope> = {
    id: "self",
    before(call) {
      const { space, key } = (call.input ?? {}) as { space?: unknown; key?: unknown };
      if (call.tool !== "memory_delete" || key !== SELF_NOTE || (space !== undefined && space !== HOME)) return allow;
      return { deny: `${SELF_NOTE} is who you are, and stays: change what it says instead` };
    },
  };
  return { name: "self", runs: true, setup: () => ({ sources: [source], toolPolicies: [keep] }) };
}
