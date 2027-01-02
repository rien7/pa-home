// Small pieces every screen uses: where a row came from (the plugin's icon,
// and the agent's face when the scope is all agents),
// an empty card line, and the bar that says the daemon cannot be reached.
import { Text, token, View } from "nsh";

import { Face, Glyph, Icon, type IconName, Action, type, type Tone, type Look } from "../components";
import type { Desk } from "../data/desk";
import type { Hosts } from "../data/hosts";
import { farBar, linkSaid } from "../data/words";

export type Scope = "all" | string;

/** `agent`: a new one, or one's settings; it has no place among the plugins. `diagnostics`, `backups` and `hosts` are pages of 设置. `more`: on a phone, the list of those that are no tab. `x:…`: an extension's. */
export type Section = "agent" | "self" | "record" | "now" | "tasks" | "reminders" | "streams" | "contacts" | "memory" | "projects" | "grants" | "journal" | "plugins" | "usage" | "runtimes" | "settings" | "diagnostics" | "backups" | "hosts" | "more" | `x:${string}`;
export const ofExtension = (id: string): Section => `x:${id}`;

export const inScope = (scope: Scope, agent: string) => scope === "all" || scope === agent;

/** `bare`: the card names its one source already, and whose it is: nothing is drawn. */
export function Source(props: { icon: IconName; tone?: Tone; look?: Look; scope: Scope; bare?: boolean }) {
  return (
    <If when={!props.bare}>
    <View class="flex-row items-center gap-2">
      <Icon name={props.icon} size={14} color={token("muted-foreground")} />
      <If when={props.scope === "all" && props.tone}>
        <Face tone={props.tone!} look={props.look} mood="idle" size={16} />
      </If>
    </View>
    </If>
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
export function LinkBar(props: { desk: Desk; /** The computers, where they are named: several, or a phone's one. */ hosts?: Hosts; onHosts?: () => void }) {
  return (
    <If when={!props.hosts} else={<FarBar hosts={props.hosts!} onHosts={props.onHosts} />}>
      <HereBar desk={props.desk} />
    </If>
  );
}

/** The daemon of the only computer, this one. */
function HereBar(props: { desk: Desk }) {
  return (
    <If when={props.desk.link() !== "live"}>
      <View class="flex-row items-center gap-2 px-4" style={{ minHeight: 32, paddingVertical: 6, backgroundColor: token("muted"), borderBottomWidth: 1, borderColor: token("border") }} accessibilityLiveRegion="polite">
        <Glyph status={props.desk.link() === "connecting" ? "planned" : "held"} size={10} />
        <Text class="flex-1" style={{ ...type.caption, color: token("foreground") }}>
          {`${linkSaid(props.desk).title}（${props.desk.url()}），下面是最后一次看到的样子`}
        </Text>
        <If when={props.desk.link() === "down" && props.desk.starting() !== "now" && props.desk.replacing() !== "now" ? props.desk.start() : null}>{(start) => <Action label="启动它" tone="strong" onPress={() => start()()} />}</If>
      </View>
    </If>
  );
}

/** The computers that are named, by those that cannot be reached; this machine's daemon can be started from here. */
function FarBar(props: { hosts: Hosts; onHosts?: () => void }) {
  const off = () => props.hosts.all().filter((h) => h.desk.link() !== "live" && h.desk.link() !== "connecting");
  const here = () => off().find((h) => !h.key)?.desk;
  return (
    <If when={off().length}>
      <View class="flex-row items-center gap-2 px-4" style={{ minHeight: 32, paddingVertical: 6, backgroundColor: token("muted"), borderBottomWidth: 1, borderColor: token("border") }} accessibilityLiveRegion="polite">
        <Glyph status="held" size={10} />
        <Text class="flex-1" style={{ ...type.caption, color: token("foreground") }}>
          {farBar(off().map((h) => h.name))}
        </Text>
        <If when={here() && here()!.link() === "down" && here()!.starting() !== "now" && here()!.replacing() !== "now" ? here()!.start() : null}>{(start) => <Action label="启动它" tone="strong" onPress={() => start()()} />}</If>
        <If when={props.onHosts}>
          <Action go label="看看" onPress={() => props.onHosts?.()} />
        </If>
      </View>
    </If>
  );
}
