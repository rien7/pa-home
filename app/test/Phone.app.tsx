// A test entry: a phone, which runs no daemon, and another computer's behind a
// relay (relayed.ts); what goes over the wire and what the app keeps are on
// screen.
import { mount, Text, View } from "nsh";

import { hostsOf, mergedDesk } from "../data/hosts";
import { Root } from "../screens/Root";
import { connect, cutIt, how, kept, line, sent, storage } from "./relayed";

const hosts = hostsOf(null, { storage, connect, before: async () => null });
const desk = mergedDesk(hosts);

mount(() => (
  <View class="flex-1">
    <Root desk={desk} hosts={hosts} />
    <Text>{`line: ${line()}`}</Text>
    <Text>{`kept: ${kept()}`}</Text>
    <Text>{`sent: ${sent().join(" | ") || "none"}`}</Text>
    <Text role="button" onPress={cutIt}>cut it</Text>
    <Text role="button" onPress={() => how.set("")}>all is well</Text>
  </View>
));
