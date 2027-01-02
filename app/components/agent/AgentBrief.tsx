// An agent in a phone's list: face, name and what it is doing on one line, the
// running call under it, and the day as a strip without labels.
import { Text, token, View } from "nsh";

import { CallLine } from "../activity/CallLine";
import { DayStrip, type DayMark } from "../status/DayStrip";
import { type, type Mood, type Tone, type Look } from "../theme";
import { type AgentCall } from "./AgentCard";
import { Face } from "./Face";

export function AgentBrief(props: { name: string; tone: Tone; look?: Look; mood: Mood; status: string; waiting?: number; call?: AgentCall; marks: DayMark[]; now: string; since?: string; first?: boolean }) {
  return (
    <View class="gap-2" style={{ borderTopWidth: props.first ? 0 : 1, borderColor: token("border"), paddingTop: props.first ? 0 : 10 }}>
      <View class="flex-row items-center gap-2">
        <Face tone={props.tone} look={props.look} mood={props.mood} size={20} badge={(props.waiting ?? 0) > 0} />
        <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1, flexShrink: 0, maxWidth: "50%" }}>{props.name}</Text>
        <Text class="flex-1" style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>
          {props.status}
        </Text>
      </View>
      <If when={props.call && props.mood !== "offline"}>
        <CallLine tool={props.call!.tool} title={props.call!.title} since={props.call!.since} live />
      </If>
      <DayStrip marks={props.marks} now={props.now} since={props.since} labels={false} />
    </View>
  );
}
