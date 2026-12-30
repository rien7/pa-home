// A plugin page's head: title, one line of what is in it, actions at the end.
// Actions wrap under the title when the row is narrow. On a phone the system's
// bar has the title already: it is not said twice.
import { Text, token, View } from "nsh";

import { type } from "../theme";
import { Around } from "./Stack";

export function PageHead(props: { title: string; sub: string; children?: any }) {
  const around = Around();
  return (
    <View class="flex-row flex-wrap items-center gap-3">
      <View class="gap-1" style={{ flexGrow: 1, flexBasis: 240 }}>
        <If when={props.title !== around?.title}>
          <Text style={{ ...type.title, color: token("foreground") }}>{props.title}</Text>
        </If>
        <Text style={{ ...type.body, color: token("muted-foreground") }}>{props.sub}</Text>
      </View>
      {props.children}
    </View>
  );
}
