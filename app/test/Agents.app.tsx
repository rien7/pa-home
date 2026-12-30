// A test entry: agents made, changed and removed, on a stand-in for the daemon
// that does what the commands say. It starts with nothing: the first run.
import { mount } from "nsh";

import type { AgentView, Command, CommandResult, Snapshot } from "../../protocol/src/index.ts";
import { firstRun, usual } from "../data/fixture";
import { Recorded } from "./recorded";

function apply(c: Command, s: Snapshot): { snapshot?: Snapshot; result?: CommandResult } {
  const one = (id: string, f: (a: AgentView) => AgentView) => ({ snapshot: { ...s, agents: s.agents.map((a) => (a.id === id ? f(a) : a)) } });
  switch (c.kind) {
    case "owner_update":
      return { snapshot: { ...s, owner: { ...s.owner, name: c.name } } };
    case "runtime_install":
      return { snapshot: { ...s, runtimes: usual.runtimes } };
    case "agent_create":
      if (c.spec.cwd === "~/nowhere") return { result: { ok: false, error: "cwd: no such directory", code: "invalid", field: "cwd" } };
      return {
        snapshot: {
          ...s,
          agents: [...s.agents, { ...usual.agents[1]!, ...c.spec, id: "new", next: null, background: null, workers: 0, apart: [] }],
          streams: [{ agent: "new", id: "chat", kind: "person", unread: 0, waiting: false }],
        },
        result: { ok: true, agent: "new" },
      };
    case "agent_update":
      // Someone else was first, once.
      if (c.version === 1) return { ...one(c.agent, (a) => ({ ...a, version: 2 })), result: { ok: false, error: "changed", code: "changed" } };
      return one(c.agent, (a) => ({ ...a, ...c.spec, version: 3 }));
    case "agent_pause":
      return one(c.agent, (a) => ({ ...a, state: "paused", up: false }));
    case "agent_resume":
      return one(c.agent, (a) => ({ ...a, state: "running", up: true }));
    case "agent_remove": {
      const a = s.agents.find((x) => x.id === c.agent)!;
      return { snapshot: { ...s, agents: s.agents.filter((x) => x !== a), removed: [{ id: a.id, name: a.name, tone: a.tone, removedAt: s.now, purgeAt: s.now + 7 * 86_400_000, export: "/x.tar.gz" }] } };
    }
    default:
      return {};
  }
}

mount(() => <Recorded snapshot={firstRun} apply={apply} />);
