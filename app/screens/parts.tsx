// Small pieces every screen uses: where a row came from (the plugin's icon,
// and the agent's face when the scope is all agents), a time with its glyph,
// an empty card line, and the bar that says the daemon cannot be reached.
import { Text, token, View } from "nsh";

import { Face, Glyph, Icon, type IconName, num, type Status, TextLink, type, type Tone } from "../components";
import type { Desk } from "../data/desk";
import { linkSaid } from "../data/words";

export type Scope = "all" | string;

/** `agent`: a new one, or one's settings; it has no place among the plugins. `diagnostics`, `backups` and `hosts` are pages of 设置. `x:…`: an extension's. */
export type Section = "agent" | "now" | "tasks" | "reminders" | "streams" | "contacts" | "memory" | "projects" | "grants" | "journal" | "plugins" | "usage" | "runtimes" | "settings" | "diagnostics" | "backups" | "hosts" | `x:${string}`;
export const ofExtension = (id: string): Section => `x:${id}`;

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

/** What did not go out, and why; read out when it appears. */
export function Failed(props: { text: string | null }) {
  return (
    <If when={props.text}>
      <Text style={{ ...type.caption, color: token("destructive") }} accessibilityLiveRegion="polite">
        {props.text}
      </Text>
    </If>
  );
}

/** Shown over every screen while the daemon is not followed; what is on screen is its last word. */
export function LinkBar(props: { desk: Desk }) {
  return (
    <If when={props.desk.link() !== "live"}>
      <View class="flex-row items-center gap-2 px-4" style={{ minHeight: 32, paddingVertical: 6, backgroundColor: token("muted"), borderBottomWidth: 1, borderColor: token("border") }} accessibilityLiveRegion="polite">
        <Glyph status={props.desk.link() === "connecting" ? "planned" : "held"} size={10} />
        <Text class="flex-1" style={{ ...type.caption, color: token("foreground") }}>
          {`${linkSaid(props.desk).title}（${props.desk.url()}），下面是最后一次看到的样子`}
        </Text>
        <If when={props.desk.link() === "down" && props.desk.starting() !== "now" && props.desk.replacing() !== "now" ? props.desk.start() : null}>{(start) => <TextLink label="启动它" tone="strong" onPress={() => start()()} />}</If>
      </View>
    </If>
  );
}
