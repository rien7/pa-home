// Narrow windows open a detail as its own screen; this row goes back to the list.
import { Text, token, View } from "nsh";

import { type } from "../theme";

export function Back(props: { label: string; onPress?: () => void }) {
  return (
    <View role="button" onPress={props.onPress} class="flex-row items-center gap-2 px-4" style={{ height: 44, borderBottomWidth: 1, borderColor: token("border") }} focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}>
      <Text style={{ ...type.read, color: token("foreground-secondary") }}>‹</Text>
      <Text style={{ ...type.body, color: token("foreground-secondary"), flexShrink: 1, numberOfLines: 1 }}>{props.label}</Text>
    </View>
  );
}
