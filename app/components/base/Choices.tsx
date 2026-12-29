// Pick exactly one of a few, all in view: pills that wrap, each with a face or
// a word after its label. Arrow keys move between them. For two or three views
// of a list, use Segmented.
import { Text, token, View } from "nsh";
import { Radio, RadioGroup } from "nsh/base";

import { type } from "../theme";

export type Choice = { id: string; label: string; note?: string; lead?: any };

export function Choices(props: { label: string; items: Choice[]; value: string | null; onChange: (id: string) => void }) {
  return (
    <RadioGroup accessibilityLabel={props.label} class="flex-row flex-wrap gap-2">
      <Each of={props.items} key={(c) => c.id}>
        {(c) => (
          <Radio
            checked={props.value === c().id}
            onChange={() => props.onChange(c().id)}
            accessibilityLabel={c().note ? `${c().label}，${c().note}` : c().label}
            class="flex-row items-center gap-2 px-3"
            style={{ minHeight: token("height-control"), maxWidth: "100%", borderRadius: token("radius-pill"), borderWidth: 1, borderColor: props.value === c().id ? token("foreground") : token("border"), backgroundColor: props.value === c().id ? token("accent") : "transparent" }}
            hoverStyle={{ backgroundColor: props.value === c().id ? token("accent") : token("muted") }}
            focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
          >
            {c().lead}
            <Text style={{ ...type.body, color: token("foreground"), fontWeight: props.value === c().id ? "600" : "400", flexShrink: 1, numberOfLines: 1 }}>{c().label}</Text>
            <If when={c().note}>
              <Text style={{ ...type.caption, color: token("muted-foreground"), flexShrink: 1, numberOfLines: 1 }}>{c().note}</Text>
            </If>
          </Radio>
        )}
      </Each>
    </RadioGroup>
  );
}
