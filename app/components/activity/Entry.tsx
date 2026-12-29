// One entry from a plugin, in the shape every overview uses: a lead (time or
// glyph) in a fixed column, the thing and a line under it, and a tail (the
// source plugin's icon, an action). Entries in a list are split by hairlines.
import { Text, token, View } from "nsh";

import { Row } from "../base/Row";
import { type } from "../theme";

export function Entry(props: { lead: any; title: string; sub?: string; dim?: boolean; tail?: any; first?: boolean; children?: any }) {
  return (
    <Row top first={props.first}>
      <View style={{ width: 44, paddingTop: 2 }}>{props.lead}</View>
      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
        <Text style={{ ...type.body, color: props.dim ? token("muted-foreground") : token("foreground") }}>{props.title}</Text>
        <If when={props.sub}>
          <Text style={{ ...type.caption, color: token("muted-foreground") }}>{props.sub}</Text>
        </If>
        {props.children}
      </View>
      <View style={{ paddingTop: 2 }}>{props.tail}</View>
    </Row>
  );
}
