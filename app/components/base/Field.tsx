// A form field: its name above, the control, then one line under it — a hint,
// or what is wrong with it in the hint's place.
import { Text, token, View } from "nsh";

import { type } from "../theme";

export function Field(props: { label: string; hint?: string; error?: string | null; children: any }) {
  return (
    <View class="gap-2">
      <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground-secondary") }}>{props.label}</Text>
      {props.children}
      <If when={props.error || props.hint}>
        <Text style={{ ...type.caption, color: props.error ? token("destructive") : token("muted-foreground") }} accessibilityLiveRegion={props.error ? "polite" : undefined}>
          {props.error || props.hint}
        </Text>
      </If>
    </View>
  );
}
