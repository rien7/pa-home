// What an agent has of the todos: tools of one domain, `todo`, which take the
// project by name. It reaches those about the owner, its own, and those of the
// projects it has open, each where todos hang on it (`mounts.ts`). And the two
// tools by which it hangs a plugin on a project itself, the todos or one it was
// given, or takes it off: that is noted in the owner's log, where they can undo it.
//
// They take the project by a field of their own and not by the kit's mount
// points, as the servers' tools do: the kit lets a call name none where there is
// one only, which here is the owner's, and says of a project that is not open
// no more than which are; here it is told to open it first.
// In a conversation with others than the owner (`sessions.ts`) it has those of
// every project where they are not private, whether or not it opened it, and
// hangs nothing anywhere; what it would change is asked about (`outside.ts`).
// All here is read by the model only, so it is in the kit's own language.

import type { AgentPlugin, ToolSet, TurnScope } from "@rien7/agent/kit";
import { defineTool, fail, ok, s, type ToolResult } from "@rien7/agent/tools";
import { type GivenPlugin, type Mountable, TODO_MAX, type TodoBy } from "../../protocol/src/index.ts";
import { nameOfPlugin, OWN_PLUGINS, pluginNamed } from "./mounts.ts";
import type { Projects } from "./projects.ts";
import { OWNER } from "./project-ids.ts";
import { Refused } from "./refused.ts";
import type { HeldCalls } from "./held-calls.ts";
import { isOwners, type Todo, type Todos } from "./todos.ts";

/** The domain the tools are listed under; no server of the owner's gets this name. */
export const TODO = "todo";
const TODOS: Mountable = { plugin: TODO };
export const TODO_TOOLS = { list: "todo_list", add: "todo_add", change: "todo_change", remove: "todo_remove" } as const;
export const MOUNT_TOOLS = { on: "plugin_mount", off: "plugin_unmount" } as const;

const ABOUT = `What there is to do is kept as todos, by project (the domain ${TODO}): in \`${OWNER}\` what is the owner's own affair, in \`home\` what is about how you work, else in the project it is about. Each says who does it: the owner, or one of the agents. Put there what is to be done later and asked for or agreed on, not the steps of what you do now. When the owner gives you one, your chat says so, as something that happened, with its project and its id: you were asked to do it, and todo_list says what it is.`;
const HOW = `\`project\` is \`${OWNER}\`, \`home\`, or a project you have open, where ${TODO} hangs on it; plugin_mount hangs it on one. What the owner wrote stays as they wrote it: you may say that it is done, not change its words or remove it.`;

const ABOUT_APART = `What there is to do is kept as todos, by project (the domain ${TODO}): todo_list says in which you can see them here.`;
const HOW_APART = `What you add, change or remove here is done once the owner agrees. What they wrote stays as they wrote it: you may say that it is done, not change its words or remove it.`;

/** One, as the agent `self` reads it. */
export const todoLine = (t: Todo, self: string, nameOf: Projects["nameOf"]) => {
  const who = (agent: string) => (agent === self ? "you" : `the agent ${nameOf(agent) ?? agent}`);
  const [does, wrote] = [t.agent === undefined ? "the owner does it" : `${who(t.agent)} ${t.agent === self ? "do" : "does"} it`, t.from === undefined ? "the owner" : who(t.from)];
  return `- ${t.id}: ${t.text} (${does}, ${wrote} wrote it${t.doneAt ? `, done ${new Date(t.doneAt).toISOString()}` : ""})`;
};
/** Which agent a tool names for an item, by its id; none: it names none. A string: why it cannot be that one. */
export function doerOf(projects: Projects, project: string, { by, agent: said }: { by?: TodoBy; agent?: string }): { agent?: string } | string {
  if (said === undefined) return {};
  if (by === "owner") return "agent: only when an agent does it";
  const all = projects.agentsOf(project);
  const name = said.replace(/\s+/g, " ").trim().toLowerCase();
  const byId = all.find((a) => a.id === said);
  const fits = byId ? [byId] : all.filter((a) => a.name.toLowerCase() === name);
  if (fits.length === 1) return { agent: fits[0]!.id };
  return fits.length ? `agent: ${fits.length} are called ${said}, so give the id: ${fits.map((a) => a.id).join(", ")}` : `agent: no ${said} takes part in it. There are: ${all.map((a) => a.name).join(", ")}`;
}

const refused = (e: unknown): ToolResult<never> => {
  if (!(e instanceof Refused)) throw e;
  return fail(e.code === "not_found" ? "not_found" : e.code === "changed" || e.code === "too_much" ? "conflict" : "denied", e.message, { retry: "fix_input" });
};

/** What a tool here is run with. */
type Ctx = { call: { id: string }; scope: unknown };

export interface TodoPluginOptions {
  projects: Projects;
  /** Its calls that the owner was asked about. */
  held: HeldCalls;
  agent: string;
  /** What it was given that can hang on projects. */
  given(): GivenPlugin[];
  /** It hung a plugin on a project, or took it off. */
  mounted(project: string, plugin: Mountable, on: boolean): void;
}

export function todoPlugin({ projects, held, agent, given: plugins, mounted }: TodoPluginOptions): AgentPlugin {
  /** What it can work in now, with todos; `apart`: in a conversation with others. */
  const those = (apart: boolean) => (apart ? projects.shown(agent, TODOS) : projects.reach(agent).filter((p) => p.open && projects.mounted(p.id, TODOS)));
  const on = async ({ call, scope }: Ctx, name: string, f: (todos: Todos, project: string) => ToolResult): Promise<ToolResult> => {
    const apart = (scope as TurnScope).run !== undefined;
    const there = () => `They are in: ${those(apart).map((p) => p.name).join(", ") || "none"}`;
    const agreed = held.at(call.id, name);
    if (agreed && "gone" in agreed) return fail("denied", agreed.gone);
    const named = projects.named(agent, name);
    const p = agreed ? { ...agreed, open: true } : apart ? those(true).find((x) => x.id === named?.id) : named;
    if (!p) return fail("not_found", `no project ${name}. ${there()}`, { retry: "fix_input" });
    if (!p.open) return fail("denied", `${p.name} is not open: project_open it first`, { retry: "fix_input" });
    if (!projects.mounted(p.id, TODOS)) return fail("denied", `${TODO} does not hang on ${p.name}: plugin_mount it first. ${there()}`, { retry: "fix_input" });
    return projects.todos(p.id, (t) => f(t, p.id)).catch(refused);
  };
  const project = s.string({ min: 1 }).describe(`\`${OWNER}\`, \`home\`, or the name of a project you have open.`);
  const id = s.string({ min: 1 }).describe("As todo_list gives it.");
  const by = s.enum(["owner", "agent"]).describe("Who does it: the owner, or an agent.");
  const text = s.string({ min: 1, max: TODO_MAX });
  const whose = s.string({ min: 1 }).describe("With `by` agent: which one, by name, of those that take part in the project. Without it: you.");
  const line = (t: Todo) => todoLine(t, agent, projects.nameOf);
  /** `f` on the project, with the agent the call names, by id. */
  const given = <T extends { project: string; by?: TodoBy; agent?: string }>(call: Ctx, input: T, f: (todos: Todos, who: { agent?: string }) => ToolResult): Promise<ToolResult> =>
    on(call, input.project, (t, project) => {
      const who = doerOf(projects, project, input);
      return typeof who === "string" ? fail("invalid_input", who, { retry: "fix_input" }) : f(t, who);
    });

  const todos = (how: string): ToolSet<TurnScope> => ({
    exposure: "discover",
    domain: { name: TODO, about: "What there is to do, by project, and who does it." },
    instructions: how,
    scope: (t) => t,
    tools: [
      defineTool({
        name: TODO_TOOLS.list,
        description: "What there is to do in a project; without one, in all you can reach. With `done`, also what is done.",
        input: s.object({ project: project.optional(), done: s.boolean().optional() }),
        effect: "read",
        idempotent: true,
        run: async (input, c) => {
          const read = (todos: Todos) => ok(todos.all().filter((t) => input.done || !t.doneAt));
          const said: { project: string; todos: Todo[] }[] = [];
          for (const name of input.project === undefined ? those((c.scope as TurnScope).run !== undefined).map((p) => p.name) : [input.project]) {
            const r = await on(c, name, read);
            if (!r.ok) return r;
            said.push({ project: name, todos: r.value as Todo[] });
          }
          return ok(said, said.map((x) => `${x.project}:\n${x.todos.map(line).join("\n") || "nothing"}`).join("\n\n"));
        },
      }),
      defineTool({
        name: TODO_TOOLS.add,
        description: "Add something to do, in one line that says what is to come of it.",
        input: s.object({ project, text, by, agent: whose.optional() }),
        effect: "write",
        run: (input, c) =>
          given(c, input, (t, who) => {
            const { now } = t.add({ text: input.text, by: input.by, ...who }, agent);
            return ok({ id: now!.id, todo: now! }, `Added:\n${line(now!)}`);
          }),
      }),
      defineTool({
        name: TODO_TOOLS.change,
        description: "Say that one is done (or, with false, that it is not), who does it, or in other words what it is.",
        input: s.object({ project, id, done: s.boolean().optional(), by: by.optional(), agent: whose.optional(), text: text.optional() }),
        effect: "write",
        idempotent: true,
        run: (input, c) =>
          given(c, input, (t, who) => {
            const was = t.all().find((x) => x.id === input.id);
            if (was && isOwners(was) && ((who.agent !== undefined && who.agent !== was.agent) || (input.text !== undefined && input.text.trim() !== was.text) || (input.by !== undefined && input.by !== was.by))) return fail("denied", "the owner wrote it, so what it says is theirs to change: tell them. You may say that it is done");
            const { now } = t.change(input.id, { ...(input.done === undefined ? {} : { done: input.done }), ...(input.by === undefined ? {} : { by: input.by }), ...who, ...(input.text === undefined ? {} : { text: input.text }) }, agent);
            return ok({ id: input.id, todo: now! }, `Now:\n${line(now!)}`);
          }),
      }),
      defineTool({
        name: TODO_TOOLS.remove,
        description: "Remove one that is not to be done any more. What was done is not removed, but said to be done.",
        input: s.object({ project, id }),
        effect: "destructive",
        run: (input, c) =>
          on(c, input.project, (t) => {
            const was = t.all().find((x) => x.id === input.id);
            if (was && isOwners(was)) return fail("denied", "the owner wrote it, so it is theirs to remove: tell them. You may say that it is done");
            t.remove(input.id);
            return ok({ id: input.id }, "Removed.");
          }),
      }),
    ],
  });

  const mount = (to: boolean) =>
    defineTool({
      name: to ? MOUNT_TOOLS.on : MOUNT_TOOLS.off,
      description: to
        ? "Hang a plugin on a project: `todo`, for things to do there, or an MCP server or plugin of yours, whose tools can then be used for that project while it is open. The owner sees it, and may undo it."
        : "Take a plugin off a project. What it has there is kept, and is back when it is hung there again. Not the todos while they hold something of the owner's. The owner sees it, and may undo it.",
      input: s.object({ plugin: s.string({ min: 1 }).describe("`todo`, or one of your MCP servers or plugins, by name."), project: s.string({ min: 1 }).describe("`owner`, `home`, or the name of a project in your list.") }),
      effect: "write",
      idempotent: true,
      run: async (input, c): Promise<ToolResult> => {
        const agreed = held.at(c.call.id, input.project);
        if (agreed && "gone" in agreed) return fail("denied", agreed.gone);
        const p = agreed ?? projects.named(agent, input.project);
        if (!p) return fail("not_found", `no project ${input.project}. There are: ${projects.reach(agent).map((x) => x.name).join(", ")}`, { retry: "fix_input" });
        const plugin = pluginNamed(input.plugin, plugins());
        if (!plugin) return fail("not_found", `no plugin ${input.plugin} that can hang on a project. There are: ${[...OWN_PLUGINS, ...plugins().map((x) => x.name)].join(", ")}`, { retry: "fix_input" });
        const name = nameOfPlugin(plugin);
        try {
          const did = await projects.mount(p.id, plugin, to, agent);
          if (did) mounted(p.id, plugin, to);
          return ok({ project: p.name, plugin: name, mounted: to }, `${name} ${did ? (to ? "hangs on" : "is off") : to ? "hung already on" : "was not on"} ${p.name}${did ? " now" : ""}.`);
        } catch (e) {
          return refused(e);
        }
      },
    });

  return {
    name: TODO,
    runs: true,
    setup: () => ({
      run: (r) =>
        r.id === null
          ? { instructions: ABOUT, tools: [todos(HOW), { tools: [mount(true), mount(false)], scope: (t: TurnScope) => t }] }
          : { instructions: ABOUT_APART, tools: [todos(HOW_APART)] },
    }),
  };
}
