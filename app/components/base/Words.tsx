// What a line of small words is, so a screen says that and never picks a grey:
// Meta tells about a thing (when, where, how it stands); Label names a field
// or a group. Words that act are buttons (Button, Action), never these.
import { Text, token } from "nsh";

import { type } from "../theme";

export function Meta(props: { children: any; /** What went wrong, in red. */ wrong?: boolean; /** One line, cut at its end. */ one?: boolean }) {
  return <Text style={{ ...type.caption, color: props.wrong ? token("destructive") : token("muted-foreground"), ...(props.one ? { flexShrink: 1, numberOfLines: 1 } : {}) }}>{props.children}</Text>;
}

export function Label(props: { children: any }) {
  return <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground-secondary"), flexShrink: 1 }}>{props.children}</Text>;
}
