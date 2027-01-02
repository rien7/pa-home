import { expect, test } from "bun:test";
import type { AgentPlugin, PluginContext, PluginRun } from "@rien7/agent/kit";
import { defineTool, ok, s } from "@rien7/agent/tools";
import { toolOwners } from "../src/tool-owners.ts";

const tool = (name: string) => defineTool({ name, description: name, input: s.object({}), effect: "write", run: async () => ok({}) });
const M = { plugin: "package", agent: "work", name: "mail" } as const;

test("whose a tool is is known also of those a plugin gives to one conversation", async () => {
  const calls = toolOwners();
  const mail: AgentPlugin = {
    name: "mail",
    runs: true,
    setup: () => ({
      tools: [tool("mail_all") as never],
      run: (r) => (r.id === "c:none" ? null : { tools: [tool(`mail_${r.id ?? "main"}`) as never]}),
    }),
  };
  const parts = await calls.of(M, mail).setup({} as PluginContext);
  const open = (id: string | null) => parts.run!({ id } as PluginRun);
  expect(calls.whose("mail_main")).toBeUndefined();
  expect(await open("c:none")).toBeNull();
  await open(null);
  await open("ann");
  await open("bob");
  await open("ann");
  for (const name of ["mail_all", "mail_main", "mail_ann", "mail_bob"]) expect(calls.whose(name)).toEqual(M);
  expect(calls.whose("other")).toBeUndefined();
});
