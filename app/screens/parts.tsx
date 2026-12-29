// Small pieces every screen uses: where a row came from (the plugin's icon,
// and the agent's face when the scope is all agents), a time with its glyph,
// an empty card line, and the bar that says the daemon cannot be reached.
import { Text, token, View } from "nsh";

import { Face, Glyph, Icon, type IconName, num, type Status, type, type Tone } from "../components";
import type { Desk } from "../data/desk";

export type Scope = "all" | string;

export const inScope = (scope: Scope, agent: string) => scope === "all" || scope === agent;

export function Source(props: { icon: IconName; tone?: Tone; scope: Scope }) {
  return (
    <View class="flex-row items-center gap-2">
      <Icon name={props.icon} size={14} color={token("muted-foreground")} />
      <If when={props.scope === "all" && props.tone}>
        <Face tone={props.tone!} mood="idle" size={16} />
      </If>
    </View>
  );
}

export function TimeLead(props: { status: Status; at: string }) {
  return (
    <View class="flex-row items-center gap-2">
      <Glyph status={props.status} size={10} />
      <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{props.at}</Text>
    </View>
  );
}

export function Quiet(props: { text: string }) {
  return <Text style={{ ...type.body, color: token("muted-foreground"), paddingTop: 8 }}>{props.text}</Text>;
}

/** Shown over every screen while the daemon cannot be reached; what is on screen is its last word. */
export function LinkBar(props: { desk: Desk }) {
  return (
    <If when={props.desk.link() !== "live"}>
      <View class="flex-row items-center gap-2 px-4" style={{ height: 32, backgroundColor: token("muted"), borderBottomWidth: 1, borderColor: token("border") }} accessibilityLiveRegion="polite">
        <Glyph status={props.desk.link() === "down" ? "held" : "planned"} size={10} />
        <Text style={{ ...type.caption, color: token("foreground") }}>
          {props.desk.link() === "down" ? `连不上 daemon（${props.desk.url}），下面是最后一次看到的样子；在重连` : `正在连接 daemon（${props.desk.url}）`}
        </Text>
      </View>
    </If>
  );
}
