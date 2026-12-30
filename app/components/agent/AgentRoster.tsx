// More than two agents: one row each, their day strips on one shared axis, so a
// glance down the rows compares their days. Given less than a table needs, the
// strips go (they would be too short to read) and the rows keep who, what and what waits.
import { Text, token, View } from "nsh";

import { Card } from "../base/Card";
import { Fitted } from "../base/Fitted";
import { Tag } from "../base/Tag";
import { TextLink } from "../base/TextLink";
import { DayStrip, type DayMark } from "../status/DayStrip";
import { num, type, type Mood, type Tone } from "../theme";
import type { AgentFix } from "./AgentCard";
import { Face } from "./Face";

export type RosterAgent = { id: string; name: string; host: string; tone: Tone; mood: Mood; status: string; waiting?: number; fix?: AgentFix; marks: DayMark[] };

const STRIP = 300;

export function AgentRoster(props: { agents: RosterAgent[]; now: string; since?: string; from?: number; to?: number }) {
  const from = () => props.from ?? 6;
  const to = () => props.to ?? 24;
  const ticks = () => [0, 1 / 3, 2 / 3, 1].map((f) => `${String(Math.round(from() + f * (to() - from()))).padStart(2, "0")}:00`);
  return (
    <Fitted>
      {(strips) => (
        <Card gap={0}>
          <Each of={props.agents}>
            {(a, i) => (
              <View class="flex-row items-center gap-3" style={{ minHeight: 56, borderTopWidth: i() ? 1 : 0, borderColor: token("border") }}>
                <Face tone={a().tone} mood={a().mood} size={32} badge={(a().waiting ?? 0) > 0} />
                <View style={{ width: strips() ? 132 : undefined, flexShrink: 1, minWidth: 0, flexGrow: strips() ? 0 : 1 }}>
                  <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{a().name}</Text>
                  <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{strips() ? a().host : a().status}</Text>
                </View>
                <If when={strips()}>
                  <Text class="flex-1" style={{ ...type.body, color: token("foreground-secondary"), numberOfLines: 1 }}>
                    {a().status}
                  </Text>
                </If>
                <View style={{ minWidth: 72, alignItems: "flex-end" }}>
                  <If when={a().fix} else={<If when={a().waiting}><Tag text={`${a().waiting} 件等你`} tone="wait" /></If>}>
                    {(f) => <TextLink label={f().label} tone="strong" onPress={f().onPress} />}
                  </If>
                </View>
                <If when={strips()}>
                  <View style={{ width: STRIP }}>
                    <DayStrip marks={a().marks} now={props.now} since={props.since} from={from()} to={to()} labels={false} />
                  </View>
                </If>
              </View>
            )}
          </Each>
          <If when={strips()}>
            <View class="flex-row px-2" style={{ paddingVertical: 4 }}>
              <View class="flex-1" />
              <View class="flex-row justify-between" style={{ width: STRIP }}>
                <Each of={ticks()}>{(t) => <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{t()}</Text>}</Each>
              </View>
            </View>
          </If>
        </Card>
      )}
    </Fitted>
  );
}
