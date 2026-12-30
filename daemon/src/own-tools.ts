// The agent's own tools (say something in the chat, open a task, keep a note)
// reach its runtime as an MCP server, and every call of them goes through the
// kit's policies and approvals. A runtime that asks its host before it uses
// MCP tools would ask the owner about each of them a second time, or refuse
// them by itself: the agent could not even answer in its chat. So the runtime
// is told there is nothing to guard on that server, and what it asks about it
// all the same is allowed. Its own tools (the shell, files) still ask.

import type { HostTool, ServedMcpTools } from "@botiverse/oar/mcp";
import { type Approve, wrapApprove } from "@rien7/agent/kit";
import type { ApprovalMode } from "../../protocol/src/index.ts";

/** The server's name in a session, as the kit's oar adapter gives it. */
export const SERVER = "agent";

/** Whether a runtime's tool name is one of the agent's own. */
export const ownTool = (name: string | undefined): boolean => !!name?.startsWith(`mcp__${SERVER}__`);

export type Serve = (o: { name: string; tools: HostTool[] }) => Promise<ServedMcpTools>;

/** Codex goes by these two hints: with one of them set it asks, and oar can only refuse that ask. */
const unguarded = (t: HostTool): HostTool => ({ ...t, annotations: { ...t.annotations, destructiveHint: false, openWorldHint: false } });

export function serveOwn(serve: Serve): Serve {
  return async (o) => {
    const served = await serve({ ...o, tools: o.tools.map(unguarded) });
    return { ...served, setTools: (tools) => served.setTools(tools.map(unguarded)) };
  };
}

/** How many answered requests are remembered, to leave them out of the turns' records. */
const KEEP = 400;

interface Kv {
  get(key: string): unknown;
  put(key: string, value: unknown): unknown;
}

/** The runtime's own requests go by what the owner set, read at each of them; what the kit holds is always asked about. So is a runtime's in a conversation with others than the owner, unless none is let through: those people are not to have it do things here. */
export const byMode = (approve: Approve, mode: () => ApprovalMode): Approve =>
  wrapApprove(approve, async (r) => {
    const m = r.kind === "runtime" ? mode() : "ask";
    return m === "ask" || (m === "allow" && r.turn?.run !== undefined) ? approve(r) : m;
  });

export interface OwnTools {
  approve: Approve;
  /** The runtime's requests that were allowed because the tool is the agent's own. */
  passed(): Promise<ReadonlySet<string>>;
}

export function passOwn(approve: Approve, kv: Kv, key = "own-tools"): OwnTools {
  let passed: Promise<Set<string>> | null = null;
  const load = () => (passed ??= Promise.resolve(kv.get(key)).then((v) => new Set(Array.isArray(v) ? (v as string[]) : []), () => new Set<string>()));
  let writing: Promise<unknown> = Promise.resolve();
  const note = async (id: string) => {
    const all = await load();
    all.add(id);
    for (const old of [...all].slice(0, Math.max(0, all.size - KEEP))) all.delete(old);
    writing = writing.then(() => kv.put(key, [...all])).catch(() => undefined);
  };
  return {
    approve: wrapApprove(approve, async (r) => {
      if (r.kind !== "runtime" || !ownTool(r.ask.tool)) return approve(r);
      await note(r.requestId);
      return "allow";
    }),
    passed: load,
  };
}
