// A row in a card's list: a hairline above every row but the first. Rows that
// carry controls centre them; rows of text align to the top. Dense is for
// logs read line by line. A pressable row opens what it names; on a phone it
// is a finger high, is pressed from edge to edge of its card, and says at its
// end that it opens.
import { token, View } from "nsh";

import { phone } from "../theme";
import { Chevron } from "./Chevron";

export function Row(props: { children: any; first?: boolean; top?: boolean; dense?: boolean; gap?: number; onPress?: () => void; pressable?: boolean }) {
  const press = () => props.pressable || !!props.onPress;
  return (
    <View
      role={press() ? "button" : undefined}
      onPress={props.onPress}
      hitSlop={phone() ? { left: 16, right: 16 } : undefined}
      activeStyle={press() && phone() ? { opacity: 0.6 } : undefined}
      style={{
        flexDirection: "row",
        alignItems: props.top ? "flex-start" : "center",
        gap: props.gap ?? 12,
        paddingVertical: props.dense ? 8 : 10,
        minHeight: phone() && !props.dense ? token("height-row") : undefined,
        borderTopWidth: props.first ? 0 : 1,
        borderColor: token("border"),
      }}
      focusVisibleStyle={press() ? { borderWidth: 2, borderColor: token("ring"), borderRadius: 8 } : undefined}
    >
      {props.children}
      <If when={press() && phone()}>
        <Chevron />
      </If>
    </View>
  );
}
