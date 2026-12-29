// A clock running down: how much of a held call's time is left, and when it
// lapses. Turns amber in its last fifth.
import { Text, token, View } from "nsh";

import { num, type } from "../theme";
import { Meter } from "./Meter";

export function Expiry(props: { left: number; until: string; width?: number }) {
  const low = () => props.left < 0.2;
  const w = () => props.width ?? 96;
  return (
    <View class="items-end gap-1" style={{ width: w(), maxWidth: "100%", flexShrink: 0 }}>
      <Meter value={props.left} width={w()} tone={low() ? "wait" : "plain"} label={`剩 ${Math.round(props.left * 100)}%`} />
      <Text style={{ ...type.caption, ...num, color: low() ? token("wait") : token("muted-foreground"), numberOfLines: 1 }}>{`${props.until} 过期`}</Text>
    </View>
  );
}
