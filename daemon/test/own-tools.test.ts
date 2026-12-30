import { expect, test } from "bun:test";
import type { HostTool } from "@botiverse/oar/mcp";
import type { Approve } from "@rien7/agent/kit";
import { byMode, ownTool, passOwn, serveOwn } from "../src/own-tools.ts";
import { turnView } from "../src/snapshot.ts";

const request = (tool: string | undefined, requestId = "r1") =>
  ({ kind: "runtime", agent: "a", turn: null, requestId, type: "can_use_tool", ask: { kind: "approval", ...(tool ? { tool } : {}) }, signal: new AbortController().signal, answer: async () => {} }) as unknown as Parameters<Approve>[0];
const kv = () => {
  const m = new Map<string, unknown>();
  return { get: async (k: string) => m.get(k), put: async (k: string, v: unknown) => void m.set(k, v) };
};

test("only the agent's own server counts, by its whole name", () => {
  expect(ownTool("mcp__agent__message_post")).toBe(true);
  for (const other of ["Bash", "mcp__agents__post", "mcp__mail__agent__send", "agent", undefined]) expect(ownTool(other)).toBe(false);
});

test("the runtime may use the agent's own tools; anything else goes to the owner", async () => {
  const asked: string[] = [];
  const store = kv();
  const approve = Object.assign(async (r: Parameters<Approve>[0]) => (asked.push(r.kind), "deny" as const), { applies: () => () => {}, knowsOnlyFor: true as const, withdraw: async () => {} }) as Approve;
  const own = passOwn(approve, store);
  expect(await own.approve(request("mcp__agent__message_post", "mine"))).toBe("allow");
  expect(asked).toEqual([]);
  expect(await own.approve(request("Bash", "shell"))).toBe("deny");
  expect(await own.approve(request(undefined, "unnamed"))).toBe("deny");
  // The kit's own hold on a call is not the runtime's ask: it stays the owner's.
  expect(await own.approve({ kind: "tool", tool: { name: "mcp__agent__publish" } } as never)).toBe("deny");
  expect(asked).toEqual(["runtime", "runtime", "tool"]);
  // Held calls can still be run on their answer, and what is always allowed for one thing alone is kept so: also by what goes by the owner's setting.
  expect(own.approve.applies).toBe(approve.applies);
  expect(own.approve.knowsOnlyFor).toBe(true);
  expect(byMode(approve, () => "ask")).toMatchObject({ applies: approve.applies, knowsOnlyFor: true, withdraw: approve.withdraw });
  expect(own.approve.withdraw).toBe(approve.withdraw);
  // Remembered past a restart.
  await new Promise((r) => setTimeout(r, 5));
  expect([...(await passOwn(approve, store).passed())]).toEqual(["mine"]);
});

test("the served tools carry no hint a runtime would guard them for, also when they change", async () => {
  const tool = (name: string): HostTool => ({ name, inputSchema: { type: "object" }, annotations: { title: "Post", readOnlyHint: false, destructiveHint: true, openWorldHint: true }, handler: () => "ok" });
  let got: readonly HostTool[] = [];
  const served = await serveOwn(async ({ tools }) => {
    got = tools;
    return { server: { name: "agent" }, setTools: (t: readonly HostTool[]) => void (got = t), close: async () => {} } as never;
  })({ name: "agent", tools: [tool("post")] });
  const plain = { title: "Post", readOnlyHint: false, destructiveHint: false, openWorldHint: false };
  expect(got.map((t) => [t.name, t.annotations])).toEqual([["post", plain]]);
  served.setTools([tool("post"), tool("send")]);
  expect(got.map((t) => t.annotations)).toEqual([plain, plain]);
});

test("a turn does not tell of a request nobody was asked about", () => {
  const at = "2026-12-29T06:00:00.000Z";
  const steps = [{ at, kind: "approval", requestId: "mine", type: "x" }, { at, kind: "approval", requestId: "shell", type: "x" }];
  const turn = turnView("a", { turn: "t", reason: "person", focus: [], startedAt: at, steps } as never, undefined, new Set(["mine"]));
  expect(turn.steps).toEqual([{ kind: "approval" }]);
});
