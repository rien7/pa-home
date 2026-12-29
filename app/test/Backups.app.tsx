// A test entry: a daemon that takes everything but a restore of an agent whose
// place is taken.
import { mount } from "nsh";

import { usual } from "../data/fixture";
import { Recorded } from "./recorded";

mount(() => (
  <Recorded
    snapshot={usual}
    apply={(c, s) =>
      c.kind === "agent_export" ? { result: { ok: true, path: `/home/owner/.pa-home/exports/${c.agent}-1.tar.gz` } }
      : c.kind === "backup_restore" && c.path.includes("study") ? { result: { ok: false, error: "another agent is study", code: "taken", field: "backup" } }
      : c.kind === "backup_make" ? { snapshot: { ...s, backup: { ...s.backup, making: true } } }
      : c.kind === "settings_update" ? { snapshot: { ...s, settings: { ...s.settings, ...(c.settings as object) } } }
      : {}
    }
  />
));
