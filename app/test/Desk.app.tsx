// A test entry: the whole app on the synthetic snapshot, with a desk that
// writes every command it gets on screen, so a test can read what was sent.
import { mount, signal, Text, View } from "nsh";

import type { Command } from "../../protocol/src/index.ts";
import { fixedDesk } from "../data/desk";
import { memory, messages, usual } from "../data/fixture";
import { Root } from "../screens/Root";

const sent = signal<Command[]>([]);
const base = fixedDesk(usual, messages, memory);
const desk = {
  ...base,
  async command(c: Command) {
    sent.set([...sent(), c]);
    return { ok: true as const };
  },
};

const line = (c: Command) =>
  c.kind === "revoke_grant" ? `revoke_grant ${c.agent} ${c.principal} ${c.what}` : c.kind === "memory_edit" ? `memory_edit ${c.agent} ${c.edits.map((e) => `${e.key}:${e.index}=${e.text ?? "-"}`).join(",")}` : Object.values(c).join(" ");

mount(() => (
  <View class="flex-1">
    <Root desk={desk} />
    <Text>{sent().length ? `sent: ${sent().map(line).join(" | ")}` : "sent: none"}</Text>
  </View>
));
