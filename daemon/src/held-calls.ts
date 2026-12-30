// Where a call goes that was held and that the owner then agreed to. The kit
// runs it later (`<its id>.applied`), and by then the agent may have closed the
// project, or its context is another one. That puts it only out of what the
// agent has before it, so the call is done all the same. It is not done when the
// project was put away or is not there any more, or the agent takes no part in
// it now: then it says so.
//
// Which project it was held for is kept by id: by then the owner may have named
// it otherwise, and another may have its name.

import type { MemorySpace, NamedSpace } from "@rien7/agent/memory";
import { NOT_DONE } from "./approval-text.ts";
import { calledBy, homeOf, OWNER } from "./project-ids.ts";
import type { Projects } from "./projects.ts";

const APPLIED = ".applied";
/** Whether it is one the owner agreed to, being run. */
export const isApplied = (call: string) => call.endsWith(APPLIED);

/** `was`: where the project stood when it was held, of a call that writes that. `gone`: why it is not done. */
export type HeldFor = { id: string; name: string; was?: string } | { gone: string };

export interface HeldCalls {
  /** The call is held, for this project. */
  keep(call: string, project: string, was?: string): void;
  /** Of a call the owner agreed to, what it was held for, `name` being what it calls that; null: it is any other call. */
  at(call: string, name: string): HeldFor | null;
  /** While such a call runs the memory tools have the notes it is for, by the name it gives; `home`: the agent's own, which are no project's here. A string: why not. */
  lend(call: string, name: string, project: string, home: () => MemorySpace): Promise<string | null>;
  /** It is over. */
  back(call: string): void;
  /** The spaces of the memory tools: what the agent has open, and what is lent. Who may use which is for the policy (`project-plugin.ts`) to say. */
  spaces(): NamedSpace[];
}

export function heldCalls(projects: Projects, agent: string): HeldCalls {
  const lent = new Map<string, NamedSpace>();
  return {
    keep: (call, project, was) => projects.hold(agent, call, project, was),
    at(call, name) {
      if (!isApplied(call)) return null;
      const kept = projects.held(agent, call.slice(0, -APPLIED.length));
      // One held by a daemon that did not keep it yet goes by the name.
      const id = kept?.project ?? projects.named(agent, name)?.id ?? projects.all().find((p) => calledBy(p.name) === name)?.id;
      const was = kept?.was === undefined ? {} : { was: kept.was };
      if (id === OWNER || id === homeOf(agent)) return { id, name: projects.called(id)!, ...was };
      const p = projects.all().find((x) => x.id === id);
      if (!p) return { gone: NOT_DONE.gone(name) };
      const called = calledBy(p.name);
      if (p.archivedAt) return { gone: NOT_DONE.archived(called) };
      if (!p.agents.includes(agent)) return { gone: NOT_DONE.left(called) };
      return { id: p.id, name: called, ...was };
    },
    async lend(call, name, project, home) {
      const space = project === homeOf(agent) ? home() : await projects.space(project);
      const other = projects.spaces(agent).some((x) => x.name === name && x.id !== project);
      if (other) return NOT_DONE.renamed(name, projects.called(project)!);
      lent.set(call, { name, space });
      return null;
    },
    back: (call) => void lent.delete(call),
    spaces() {
      const all = new Map<string, NamedSpace>();
      for (const s of [...projects.spaces(agent), ...lent.values()]) if (!all.has(s.name)) all.set(s.name, s);
      return [...all.values()];
    },
  };
}
