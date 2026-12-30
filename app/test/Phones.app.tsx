// A test entry: the settings on a daemon that keeps where phones are woken, as
// ours does. `center` in the storage: it is let in by one; `refused`: by a token
// that is not good for this, until a phone is removed. Any server but
// "https://wrong/path" will do.
import { mount, signal, Storage } from "nsh";

import type { Snapshot } from "../../protocol/src/index.ts";
import { phones, relayed } from "../data/fixture";
import { Recorded } from "./recorded";

const start = signal<Snapshot | null>(null);
void Storage.getItem("how").then((how) => start.set(how === "none" ? relayed : how === "center" ? { ...phones, pushTargets: [] } : how === "refused" ? { ...phones, pushRefused: true } : phones));

mount(() => (
  <If when={start()}>
    {(s) => (
      <Recorded
        snapshot={s()}
        apply={(c, s) => {
          if (c.kind === "push_target_add") {
            if (c.address.startsWith("https://wrong/")) return { result: { ok: false, error: "address", code: "invalid", field: "address" } };
            return { snapshot: { ...s, pushTargets: [...s.pushTargets, { id: 9, via: "ntfy", address: c.address.toLowerCase(), text: c.text, at: s.now }] } };
          }
          if (c.kind === "push_target_remove") return { snapshot: { ...s, pushTargets: s.pushTargets.filter((t) => t.id !== c.id), pushRefused: undefined } };
          if (c.kind === "settings_update") return { snapshot: { ...s, settings: { ...s.settings, notify: c.settings.notify ?? true } } };
          return {};
        }}
      />
    )}
  </If>
));
