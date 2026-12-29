// The spine of a timeline: a hairline above and below one node. The node is a
// status glyph for things that happen (an agent's day), or a dot for versions
// of one thing: filled for the current, hollow for the ones it replaced.
import { token, View } from "nsh";

import { type Status } from "../theme";
import { Glyph } from "./Glyph";

export type RailNode = Status | "current" | "past";

export function Rail(props: { node: RailNode; top?: boolean; bottom?: boolean; lead?: number }) {
  const dot = () => props.node === "current" || props.node === "past";
  return (
    <View class="items-center" style={{ width: 12 }}>
      <View style={{ width: 1, height: props.lead ?? 13, backgroundColor: props.top ? token("border") : "transparent" }} />
      <If when={dot()} else={<Glyph status={props.node as Status} />}>
        <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: props.node === "current" ? token("foreground") : "transparent", borderWidth: 1.5, borderColor: props.node === "current" ? token("foreground") : token("muted-foreground") }} />
      </If>
      <View class="flex-1" style={{ width: 1, minHeight: 4, backgroundColor: props.bottom ? token("border") : "transparent" }} />
    </View>
  );
}
