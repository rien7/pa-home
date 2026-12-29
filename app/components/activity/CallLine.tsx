// A tool call written quietly: glyph, tool name in mono, what it does, how long.
import { Text, token, View } from "nsh";

import { Glyph } from "../status/Glyph";
import { num, type } from "../theme";

/** A tool call written quietly: name in mono, what it does, how long. */
export function CallLine(props: { tool: string; title: string; since?: string; live?: boolean }) {
  return (
    <View class="flex-row items-center gap-2" style={{ minWidth: 0 }}>
      <Glyph status={props.live ? "live" : "done"} size={10} />
      <Text style={{ ...type.caption, ...num, color: token("foreground-secondary"), maxWidth: "40%", numberOfLines: 1 }}>{props.tool}</Text>
      <Text style={{ ...type.caption, color: token("muted-foreground"), flexShrink: 1, numberOfLines: 1 }}>{props.title}</Text>
      <If when={props.since}>
        <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), maxWidth: "30%", numberOfLines: 1 }}>{props.since}</Text>
      </If>
    </View>
  );
}
