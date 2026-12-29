// How projects are named by id: the one about the owner, each agent's own, and
// those of the owner's making (`p-…`).

export const OWNER = "owner";
export const homeOf = (agent: string) => `home:${agent}`;
/** The agent whose own project it is; null: it is another kind. */
export const agentOfHome = (project: string): string | null => (project.startsWith("home:") ? project.slice(5) : null);

/** What an agent calls its own project, where a tool takes one by name. */
export const HOME = "home";
/** What an agent calls one of the owner's making: `owner` and `home` are the other two kinds. */
export const calledBy = (name: string) => (name === OWNER || name === HOME ? `${name} (project)` : name);
