// The owner's chat with 工作 PA, long: 200 messages, a minute apart, fetched a page at a time.
import { View } from "nsh";

import type { Message } from "../../protocol/src/index.ts";
import { fixedDesk } from "../data/desk";
import { memory, messages, usual } from "../data/fixture";
import { Root } from "../screens/Root";

const start = usual.now - 200 * 60_000;
const long: Message[] = Array.from({ length: 200 }, (_, i) => ({ seq: i + 1, at: start + i * 60_000, author: i % 2 ? "work" : "owner", person: i % 2 === 0, text: `第 ${i + 1} 条` }));

/** `at`: opened at that message, as from the journal. */
export function LongChat(props: { at?: number }) {
  const desk = fixedDesk(usual, { ...messages, "work/chat": long }, memory);
  return (
    <View class="flex-1">
      <Root desk={desk} nav={props.at ? { section: "streams", scope: "work", stream: { agent: "work", id: "chat", seq: props.at } } : undefined} />
    </View>
  );
}
