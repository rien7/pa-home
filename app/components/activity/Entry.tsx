// One entry from a plugin, in the shape every overview uses: a lead (a glyph or
// a face), the thing and a line under it, its time quiet at the end of the
// first line, and a tail (the source plugin's icon, an action). Entries in a
// list are split by hairlines.
import { Text, token, View } from "nsh";

import { Row } from "../base/Row";
import { num, type } from "../theme";

export function Entry(props: { lead?: any; title: string; sub?: string; /** When, said small after the title, never a column of its own. */ at?: string; dim?: boolean; tail?: any; first?: boolean; /** Opens what it names. */ onPress?: () => void; children?: any }) {
  return (
    <Row top first={props.first} onPress={props.onPress}>
      <If when={props.lead}>
        <View style={{ paddingTop: 3 }}>{props.lead}</View>
      </If>
      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
        <View class="flex-row items-start gap-3">
          <Text class="flex-1" style={{ ...type.body, color: props.dim ? token("muted-foreground") : token("foreground") }}>{props.title}</Text>
          <If when={props.at}>
            <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), paddingTop: 1 }}>{props.at}</Text>
          </If>
        </View>
        <If when={props.sub}>
          <Text style={{ ...type.caption, color: token("muted-foreground") }}>{props.sub}</Text>
        </If>
        {props.children}
      </View>
      <View style={{ paddingTop: 2 }}>{props.tail}</View>
    </Row>
  );
}
