// One yes or no of its own inside a form (kept for its Save): nsh/base's
// Checkbox, a drawn check in an ink box.
import { Text, token } from "nsh";
import { Checkbox as Base } from "nsh/base";

import { ring, type } from "../theme";
import { Icon } from "./Icon";

export function Checkbox(props: { label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <Base
      checked={props.on}
      disabled={props.disabled}
      onChange={(e) => props.onChange(e.checked)}
      hitSlop={4}
      class="flex-row items-center gap-2 self-start"
      style={{ minHeight: 24 }}
      indicatorStyle={{ width: 16, height: 16, borderRadius: 4, borderWidth: 1.5, borderColor: props.on ? token("foreground") : token("muted-foreground"), backgroundColor: props.on ? token("foreground") : "transparent", alignItems: "center", justifyContent: "center" }}
      indicator={props.on ? <Icon name="check" size={12} color={token("card")} /> : undefined}
      focusVisibleStyle={ring()}
      disabledStyle={{ opacity: 0.45 }}
    >
      <Text style={{ ...type.body, color: token("foreground"), flexShrink: 1 }}>{props.label}</Text>
    </Base>
  );
}
