// A plugin page's head: title, one line of what is in it, actions at the end.
// Actions wrap under the title when the row is narrow.
import { Text, token, View } from "nsh";

import { type } from "../theme";

export function PageHead(props: { title: string; sub: string; children?: any }) {
  return (
    <View class="flex-row flex-wrap items-center gap-3">
      <View class="gap-1" style={{ flexGrow: 1, flexBasis: 240 }}>
        <Text style={{ ...type.title, color: token("foreground") }}>{props.title}</Text>
        <Text style={{ ...type.body, color: token("muted-foreground") }}>{props.sub}</Text>
      </View>
      {props.children}
    </View>
  );
}
