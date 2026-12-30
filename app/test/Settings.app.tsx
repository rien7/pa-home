// A test entry: the settings on a daemon that applies them; the zone "Mars/Base"
// is none, and the one agent with a mode of its own is there.
import { mount } from "nsh";

import type { Settings } from "../../protocol/src/index.ts";
import { usual } from "../data/fixture";
import { Recorded } from "./recorded";

const start = { ...usual, agents: usual.agents.map((a) => (a.id === "life" ? { ...a, approvals: "allow" as const } : a)) };

mount(() => (
  <Recorded
    snapshot={start}
    apply={(c, s) => {
      if (c.kind === "settings_update") {
        if (c.settings.timeZone === "Mars/Base") return { result: { ok: false, error: "no such zone", code: "invalid", field: "timeZone" } };
        if (c.settings.quiet && c.settings.quiet.to < 0) return { result: { ok: false, error: "two times", code: "invalid", field: "quiet" } };
        const next = Object.fromEntries(Object.entries({ ...s.settings, ...c.settings }).filter(([, v]) => v !== null)) as unknown as Settings;
        return { snapshot: { ...s, settings: { ...next, approvals: next.approvals ?? "ask" } } };
      }
      if (c.kind === "service_set") return { snapshot: { ...s, host: { ...s.host, service: { kind: "systemd", on: c.on } } } };
      if (c.kind === "owner_update") return { snapshot: { ...s, owner: { ...s.owner, name: c.name } } };
      if (c.kind === "judge_set") {
        const { judge: _, ...rest } = s;
        return { snapshot: c.judge ? { ...rest, judge: { provider: c.judge.provider, ...(c.judge.model ? { model: c.judge.model } : {}) } } : rest };
      }
      return {};
    }}
  />
));
