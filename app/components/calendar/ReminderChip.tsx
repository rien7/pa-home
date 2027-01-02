// A reminder in a week's column: the face of the agent that keeps it (never
// colour alone), the time, what, the
// project it is for, and how it repeats. Done ones lose their fill
// and gain a check.
import { Text, token, View } from "nsh";

import { Face } from "../agent/Face";
import { Glyph } from "../status/Glyph";
import { num, type, type Tone, type Look } from "../theme";

export type WeekItem = { at: string; title: string; tone: Tone; look?: Look; done?: boolean; repeat?: string; /** Which project it is for. */ project?: string };

export function ReminderChip(props: WeekItem) {
  const ink = () => (props.done ? token("muted-foreground") : token("foreground"));
  return (
    <View class="gap-1" style={{ padding: 8, borderRadius: token("radius-row"), backgroundColor: props.done ? "transparent" : token("muted"), borderWidth: props.done ? 1 : 0, borderColor: token("border") }}>
      <View class="flex-row items-center gap-1">
        <Face tone={props.tone} look={props.look} mood="idle" size={14} />
        <If when={props.done}>
          <Glyph status="done" size={10} />
        </If>
        <Text style={{ ...type.caption, ...num, color: ink(), fontWeight: "600", numberOfLines: 1, flexShrink: 1 }}>{props.at}</Text>
      </View>
      <Text style={{ ...type.caption, color: ink() }}>{props.title}</Text>
      <If when={props.project}>
        <Text style={{ ...type.micro, color: token("foreground-secondary") }}>{props.project}</Text>
      </If>
      <If when={props.repeat}>
        <Text style={{ ...type.micro, color: token("foreground-secondary") }}>{props.repeat}</Text>
      </If>
    </View>
  );
}
