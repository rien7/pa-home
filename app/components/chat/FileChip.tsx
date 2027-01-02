// A file that came or went with a message, or waits to go with the next: its
// kind as a small tile (there is no file icon) and its name; picked and not yet
// sent, how it is going and the way to take it out. One that came can be
// opened (`onOpen`): it is a button then. A picture picked shows itself small
// in the tile's place (`image`).
import { Image, Text, token, View } from "nsh";
import { Button as Press } from "nsh/base";

import { phone, ring, type } from "../theme";
import { Action } from "../base/Button";

export function FileChip(props: { name: string; note?: string; failed?: boolean; image?: string; onRemove?: () => void; onOpen?: () => void }) {
  const ext = () => (props.name.includes(".") ? props.name.split(".").pop()!.toUpperCase().slice(0, 4) : "");
  const body = () => (
    <View class="flex-row items-center gap-2" style={{ padding: 6, paddingRight: props.onRemove ? 4 : 10, borderRadius: token("radius-row"), backgroundColor: token("card"), borderWidth: 1, borderColor: token("border"), maxWidth: 280, flexShrink: 1, minWidth: 0 }}>
      <If
        when={props.image}
        else={
          <View class="items-center justify-center" style={{ width: 28, height: 32, borderRadius: 4, backgroundColor: token("muted") }}>
            <Text style={{ fontFamily: token("font-mono"), fontSize: 8, lineHeight: 10, fontWeight: "600", color: token("foreground-secondary") }}>{ext()}</Text>
          </View>
        }
      >
        {(url) => <Image src={url()} accessibilityElementsHidden style={{ width: 32, height: 32, borderRadius: 4, objectFit: "cover", backgroundColor: token("muted") }} />}
      </If>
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
  return (
    <If when={props.onOpen} else={body()}>
      <Press accessibilityLabel={`打开${props.name}`} onPress={props.onOpen} hitSlop={phone() ? 4 : undefined} style={{ borderRadius: token("radius-row"), maxWidth: 280, flexShrink: 1, minWidth: 0 }} hoverStyle={{ opacity: 0.85 }} activeStyle={{ opacity: 0.7 }} focusVisibleStyle={ring()}>
        {body()}
      </Press>
    </If>
  );
}
