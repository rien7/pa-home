// A fact about a thing, never pressed: small words, after a dot in the live or
// wait tone. No pill, so it never reads as a control.
import { Text, token, View } from "nsh";

import { type } from "../theme";

export function Tag(props: { text: string; tone?: "wait" | "live" | "plain" }) {
  const col = () => (props.tone === "wait" ? token("wait") : props.tone === "live" ? token("live") : token("muted-foreground"));
  return (
    <View class="flex-row items-center gap-1" style={{ height: 20, maxWidth: "100%", flexShrink: 1, minWidth: 0 }}>
      <If when={props.tone && props.tone !== "plain"}>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: props.tone === "wait" ? token("wait-mark") : token("live") }} />
      </If>
      <Text style={{ ...type.micro, color: col(), flexShrink: 1, numberOfLines: 1 }}>{props.text}</Text>
    </View>
  );
}
