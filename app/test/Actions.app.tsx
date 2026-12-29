// A test entry: the owner's own log, on a daemon that takes back a change of
// the notes, and refuses to take back the agent's settings.
import { mount, signal, View } from "nsh";

import type { ActionView, Command } from "../../protocol/src/index.ts";
import { fixedDesk } from "../data/desk";
import { actions, usual } from "../data/fixture";
import { Root } from "../screens/Root";

const log = signal<ActionView[]>(actions);
const snapshot = signal(usual);
const desk = {
  ...fixedDesk(usual),
  snapshot: () => snapshot(),
  actions: async () => log(),
  async command(c: Command) {
    if (c.kind !== "action_undo") return { ok: true as const };
    if (c.id === 17) return { ok: false as const, error: "action 17 cannot be undone", code: "changed" as const };
    log.set(log().map((a) => (a.id === c.id ? { ...a, undo: undefined, undoneAt: usual.now } : a)));
    snapshot.set({ ...usual, actions: usual.actions + 1 });
    return { ok: true as const };
  },
};

mount(() => (
  <View class="flex-1">
    <Root desk={desk} />
  </View>
));
