// A card's head: an optional plugin icon, the name, a count, and the way to where all of it is.
// It is 20pt high by its words, not by a height: a height given cuts the words of the button in it. The name gives way before the way to all of it.
import { Text, token, View } from "nsh";

import { num, type } from "../theme";
import { Action } from "./Button";
import { Icon, type IconName } from "./Icon";

export function CardHead(props: { icon?: IconName; title: string; count?: string | number; /** Leads to where all of it is. */ more?: string; onMore?: () => void }) {
  return (
    <View class="flex-row items-center gap-2" style={{ minHeight: 20 }}>
      <If when={props.icon}>
        <Icon name={props.icon!} />
      </If>
      <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), flexShrink: 100, numberOfLines: 1 }}>{props.title}</Text>
      <If when={props.count !== undefined && props.count !== ""}>
        <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), flexShrink: 0, maxWidth: "30%", numberOfLines: 1 }}>{props.count}</Text>
      </If>
      <View class="flex-1" style={{ minWidth: 8 }} />
      <If when={props.more}>
        <Action go bleed edge="end" label={props.more!} name={`${props.title}：${props.more}`} onPress={props.onMore} />
      </If>
    </View>
  );
}
