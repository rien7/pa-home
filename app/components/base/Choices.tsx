// Pick exactly one of a few, all in view: pills that wrap, each with a face or
// a word after its label; the one picked is outlined in ink and bold. Arrow
// keys move between them. Views of a list are Views; on or off at once, Switch.
import { Text, token, View } from "nsh";
import { Radio, RadioGroup } from "nsh/base";

import { ring, type } from "../theme";
import { Meta } from "./Words";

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
            style={{ minHeight: token("height-control"), maxWidth: "100%", borderRadius: token("radius-pill"), borderWidth: props.value === c().id ? 1.5 : 1, borderColor: props.value === c().id ? token("foreground") : token("border"), backgroundColor: token("card") }}
            hoverStyle={{ backgroundColor: token("muted") }}
            focusVisibleStyle={ring()}
          >
            {c().lead}
            <Text style={{ ...type.body, color: token("foreground"), fontWeight: props.value === c().id ? "600" : "400", flexShrink: 1, numberOfLines: 1 }}>{c().label}</Text>
            <If when={c().note}>
              <Meta one>{c().note}</Meta>
            </If>
          </Radio>
        )}
      </Each>
    </RadioGroup>
  );
}
