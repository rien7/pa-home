// A file that came or went with a message, or waits to go with the next: its
// kind as a small tile (there is no file icon) and its name; picked and not yet
// sent, how it is going and the way to take it out.
import { Text, token, View } from "nsh";

import { type } from "../theme";
import { Action } from "../base/Button";

export function FileChip(props: { name: string; note?: string; failed?: boolean; onRemove?: () => void }) {
  const ext = () => (props.name.includes(".") ? props.name.split(".").pop()!.toUpperCase().slice(0, 4) : "");
  return (
    <View class="flex-row items-center gap-2" style={{ padding: 6, paddingRight: props.onRemove ? 4 : 10, borderRadius: token("radius-row"), backgroundColor: token("card"), borderWidth: 1, borderColor: token("border"), maxWidth: 280, flexShrink: 1, minWidth: 0 }}>
      <View class="items-center justify-center" style={{ width: 28, height: 32, borderRadius: 4, backgroundColor: token("muted") }}>
        <Text style={{ fontFamily: token("font-mono"), fontSize: 8, lineHeight: 10, fontWeight: "600", color: token("foreground-secondary") }}>{ext()}</Text>
      </View>
      <View style={{ flexShrink: 1, minWidth: 0 }}>
        <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{props.name}</Text>
        <If when={props.note}>
          <Text style={{ ...type.micro, color: props.failed ? token("destructive") : token("muted-foreground") }}>{props.note}</Text>
        </If>
      </View>
      <If when={props.onRemove}>
        <Action label="移除" name={`移除${props.name}`} onPress={props.onRemove} />
      </If>
    </View>
  );
}
