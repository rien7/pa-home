// A card's head: an optional plugin icon, the name, a count, and where "all" goes.
import { Text, token, View } from "nsh";

import { num, type } from "../theme";
import { Icon, type IconName } from "./Icon";

export function CardHead(props: { icon?: IconName; title: string; count?: string | number; /** Leads to where all of it is. */ more?: string; onMore?: () => void }) {
  return (
    <View class="flex-row items-center gap-2" style={{ height: 20 }}>
      <If when={props.icon}>
        <Icon name={props.icon!} />
      </If>
      <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), flexShrink: 1, numberOfLines: 1 }}>{props.title}</Text>
      <If when={props.count !== undefined && props.count !== ""}>
        <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), flexShrink: 0, maxWidth: "30%", numberOfLines: 1 }}>{props.count}</Text>
      </If>
      <View class="flex-1" style={{ minWidth: 8 }} />
      <If when={props.more}>
        <Text role="button" onPress={props.onMore} hitSlop={8} accessibilityLabel={`${props.title}：${props.more}`} hoverStyle={{ color: token("foreground"), textDecorationLine: "underline" }} focusVisibleStyle={{ color: token("foreground"), textDecorationLine: "underline" }} style={{ ...type.caption, color: token("foreground-secondary"), maxWidth: "40%", numberOfLines: 1 }}>
          {props.more}
        </Text>
      </If>
    </View>
  );
}
