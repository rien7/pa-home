// A segmented control: a few views of one list. Never a select.
import { Text, token, View } from "nsh";

import { type } from "../theme";

export function Segmented(props: { items: string[]; on: number; onChange?: (i: number) => void }) {
  return (
    <View class="flex-row" style={{ padding: 2, borderRadius: token("radius-pill"), backgroundColor: token("muted") }}>
      <Each of={props.items}>
        {(x, i) => (
          <View
            role="button"
            accessibilityState={{ selected: i() === props.on }}
            onPress={() => props.onChange?.(i())}
            class="justify-center px-3"
            style={{ height: 26, borderRadius: token("radius-pill"), backgroundColor: i() === props.on ? token("card") : "transparent", borderWidth: i() === props.on ? 1 : 0, borderColor: token("border") }}
            focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
          >
            <Text style={{ ...type.caption, color: i() === props.on ? token("foreground") : token("foreground-secondary"), fontWeight: i() === props.on ? "600" : "400" }}>{x()}</Text>
          </View>
        )}
      </Each>
    </View>
  );
}
