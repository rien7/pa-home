// One number a day as thin columns on a common baseline, in the ink of the
// interface: a length, not a colour, says how much. The picked day is dark and
// is what the text beside the chart tells of. A day with nothing keeps a hair.
import { Text, token, View } from "nsh";
import { Radio, RadioGroup } from "nsh/base";

import { num, type } from "../theme";

export type DayBar = { id: string; label: string; /** Under its column; most days have none. */ tick?: string; value: number; /** Read out: the day and its number in words. */ said: string };

export function DayBars(props: { label: string; days: DayBar[]; picked: string; onPick: (id: string) => void; height?: number }) {
  const h = () => props.height ?? 72;
  const max = () => Math.max(1, ...props.days.map((d) => d.value));
  return (
    <RadioGroup accessibilityLabel={props.label} class="flex-row" style={{ alignSelf: "stretch" }}>
      <Each of={props.days} key={(d) => d.id}>
        {(d) => (
          <Radio
            checked={props.picked === d().id}
            onChange={() => props.onPick(d().id)}
            accessibilityLabel={d().said}
            hitSlop={{ left: 1, right: 1 }}
            style={{ flexGrow: 1, flexBasis: 0, minWidth: 0, borderRadius: 4 }}
            hoverStyle={{ backgroundColor: token("muted") }}
            focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
          >
            <View style={{ height: h(), justifyContent: "flex-end", alignItems: "center", borderBottomWidth: 1, borderColor: token("border") }}>
              <View
                style={{
                  width: "60%",
                  maxWidth: 20,
                  height: d().value ? Math.max(3, Math.round((h() - 4) * (d().value / max()))) : 0,
                  borderTopLeftRadius: 3,
                  borderTopRightRadius: 3,
                  backgroundColor: props.picked === d().id ? token("foreground") : token("muted-foreground"),
                  opacity: props.picked === d().id ? 1 : 0.45,
                }}
              />
            </View>
            <View style={{ height: 18, alignItems: "center", justifyContent: "flex-end", overflow: "visible" }}>
              <Text style={{ ...type.micro, ...num, color: props.picked === d().id ? token("foreground") : token("muted-foreground"), numberOfLines: 1 }}>{d().tick ?? " "}</Text>
            </View>
          </Radio>
        )}
      </Each>
    </RadioGroup>
  );
}
