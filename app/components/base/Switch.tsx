// On or off, and it takes effect at once (a setting): nsh/base's Switch, its
// words after it. A choice of more than two, or one kept for a Save, is Choices.
import { Text, token } from "nsh";
import { Switch as Base } from "nsh/base";

import { ring, type } from "../theme";

export function Switch(props: { label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <Base
      checked={props.on}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      onChange={(e) => props.onChange(e.checked)}
      hitSlop={4}
      class="flex-row items-center gap-3 self-start"
      style={{ minHeight: 24 }}
      trackStyle={{ width: 32, height: 18, padding: 2, borderRadius: 9, justifyContent: "center", alignItems: props.on ? "flex-end" : "flex-start", backgroundColor: props.on ? token("foreground") : token("muted-foreground") }}
      thumbStyle={{ width: 14, height: 14, borderRadius: 7, backgroundColor: token("card"), boxShadow: "0 1px 2px rgba(0,0,0,0.2)" }}
      focusVisibleStyle={ring()}
      disabledStyle={{ opacity: 0.45 }}
    >
      <Text style={{ ...type.body, color: token("foreground"), flexShrink: 1 }}>{props.label}</Text>
    </Base>
  );
}
