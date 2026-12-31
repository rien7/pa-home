// Narrow windows open a detail as its own screen; this row goes back to the list.
import { Text, token, View } from "nsh";

import { Icon } from "../base/Icon";
import { ring, type } from "../theme";

export function Back(props: { label: string; onPress?: () => void }) {
  return (
    <View role="button" accessibilityLabel={`回到${props.label}`} onPress={props.onPress} class="flex-row items-center gap-2 px-4" style={{ height: 44, borderBottomWidth: 1, borderColor: token("border") }} focusVisibleStyle={ring()}>
      <Icon name="back" color={token("foreground-secondary")} />
      <Text style={{ ...type.body, color: token("foreground-secondary"), flexShrink: 1, numberOfLines: 1 }}>{props.label}</Text>
    </View>
  );
}
