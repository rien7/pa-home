// Pick any of a few, all in view, each on or off by itself: the pills of
// Choices, where more than one may be picked.
import { Text, token, View } from "nsh";
import { Toggle } from "nsh/base";

import { type } from "../theme";
import type { Choice } from "./Choices";

export function Toggles(props: { label: string; items: Choice[]; on: string[]; onChange: (id: string, on: boolean) => void }) {
  return (
    <View accessibilityLabel={props.label} class="flex-row flex-wrap gap-2">
      <Each of={props.items} key={(c) => c.id}>
        {(c) => (
          <Toggle
            pressed={props.on.includes(c().id)}
            onChange={(e: { pressed: boolean }) => props.onChange(c().id, e.pressed)}
            accessibilityLabel={`${props.label}：${c().label}`}
            class="flex-row items-center gap-2 px-3"
            style={{ minHeight: token("height-control"), maxWidth: "100%", borderRadius: token("radius-pill"), borderWidth: 1, borderColor: props.on.includes(c().id) ? token("foreground") : token("border"), backgroundColor: props.on.includes(c().id) ? token("accent") : "transparent" }}
            hoverStyle={{ backgroundColor: props.on.includes(c().id) ? token("accent") : token("muted") }}
            focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
          >
            {c().lead}
            <Text style={{ ...type.body, color: token("foreground"), fontWeight: props.on.includes(c().id) ? "600" : "400", flexShrink: 1, numberOfLines: 1 }}>{c().label}</Text>
          </Toggle>
        )}
      </Each>
    </View>
  );
}
