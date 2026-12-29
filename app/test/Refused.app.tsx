// A test entry: one agent down, and a daemon that refuses every command, as
// for an agent that stopped a moment ago.
import { mount, View } from "nsh";

import { fixedDesk } from "../data/desk";
import { lifeDown, memory, messages } from "../data/fixture";
import { Root } from "../screens/Root";

const desk = { ...fixedDesk(lifeDown, messages, memory), command: async () => ({ ok: false as const, error: "agent work is not running", code: "not_running" as const }) };

mount(() => (
  <View class="flex-1">
    <Root desk={desk} />
  </View>
));
