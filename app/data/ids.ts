// What names something of another host, and what is known of where it is.
import type { AgentView, ProjectView } from "../../protocol/src/index.ts";

const SEP = "~";
export const mark = (key: string, id: string) => (key ? `${key}${SEP}${id}` : id);
/** The host an id names (empty: this machine), and what it is there. */
export const hostOf = (id: string): [key: string, id: string] => {
  const i = id.indexOf(SEP);
  return i < 0 ? ["", id] : [id.slice(0, i), id.slice(i + 1)];
};

/** An agent of a host that cannot be reached: what is shown is its last word. */
export type Away = AgentView & { away?: string };
export const awayOf = (a: AgentView): string | undefined => (a as Away).away;

/** A project on another computer, by that one's name. */
export type Elsewhere = ProjectView & { on?: string };
export const onOf = (p: ProjectView): string | undefined => (p as Elsewhere).on;
