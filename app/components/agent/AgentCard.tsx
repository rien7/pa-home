// One agent on the overview, when there are one or two: its face (the mood),
// name and what it is doing in a line, how many things wait on you, the tool
// call running now, what else it carries as tags, and its day as a strip.
// Offline keeps the last known state, greyed by the face, with the call gone.
import { Text, token, View } from "nsh";

import { CallLine } from "../activity/CallLine";
import { Button } from "../base/Button";
import { Card } from "../base/Card";
import { Tag } from "../base/Tag";
import { DayStrip, type DayMark } from "../status/DayStrip";
import { ring, type, type Mood, type Tone, type Look } from "../theme";
import { Face } from "./Face";

export type AgentCall = { tool: string; title: string; since?: string };
/** What gets an agent that cannot run going again. */
export type AgentFix = { label: string; onPress?: () => void };
export type AgentTag = { text: string; tone?: "plain" | "live" | "wait" };

export function AgentCard(props: { name: string; tone: Tone; look?: Look; mood: Mood; status: string; waiting?: number; call?: AgentCall; fix?: AgentFix; tags?: AgentTag[]; marks: DayMark[]; now: string; since?: string; /** At the head's end in place of how many wait (said below it on the agent's own page): what the card leads to. */ aside?: any; /** Its face and name lead to its own page. */ onPress?: () => void }) {
  const off = () => props.mood === "offline";
  return (
    <Card grow={1} gap={12}>
      <View class="flex-row items-center gap-3">
        <View
          role={props.onPress ? "button" : undefined}
          accessibilityLabel={props.onPress ? props.name : undefined}
          onPress={props.onPress}
          class="flex-1 flex-row items-center gap-3"
          style={{ minWidth: 0, borderRadius: token("radius-row") }}
          activeStyle={props.onPress ? { opacity: 0.75 } : undefined}
          focusVisibleStyle={props.onPress ? ring() : undefined}
        >
          <Face tone={props.tone} look={props.look} mood={props.mood} size={44} badge={(props.waiting ?? 0) > 0} />
          <View class="flex-1" style={{ minWidth: 0 }}>
            <Text style={{ ...type.read, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{props.name}</Text>
            <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 2 }}>{props.status}</Text>
          </View>
        </View>
        <If when={props.aside} else={<If when={props.waiting}><Tag text={`${props.waiting} 件等你`} tone="wait" /></If>}>
          {props.aside}
        </If>
        <If when={props.fix}>{(f) => <Button small label={f().label} onPress={f().onPress} />}</If>
      </View>
      <If when={props.call && !off()}>
        <CallLine tool={props.call!.tool} title={props.call!.title} since={props.call!.since} live />
      </If>
      <If when={props.tags?.length}>
        <View class="flex-row flex-wrap gap-2">
          <Each of={props.tags!}>{(t) => <Tag text={t().text} tone={off() && t().tone === "live" ? "plain" : t().tone} />}</Each>
        </View>
      </If>
      <View class="flex-1" />
      <DayStrip marks={props.marks} now={props.now} since={props.since} />
    </Card>
  );
}
