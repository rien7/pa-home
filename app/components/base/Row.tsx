// A row in a card's list: a hairline above every row but the first. Rows that
// carry controls centre them; rows of text align to the top. Dense is for
// logs read line by line. A pressable row opens what it names and says so at
// its end with a drawn chevron: on a desktop its wash reaches past the card's
// text edge by its own padding and lights on hover; on a phone it is a finger
// high and is pressed from edge to edge of its card.
import { token, View } from "nsh";

import { phone, ring } from "../theme";
import { Chevron } from "./Chevron";

export function Row(props: { children: any; first?: boolean; top?: boolean; dense?: boolean; gap?: number; onPress?: () => void; pressable?: boolean }) {
  const press = () => props.pressable || !!props.onPress;
  const wash = () => press() && !phone();
  return (
    <View
      role={press() ? "button" : undefined}
      onPress={props.onPress}
      hitSlop={phone() ? { left: 16, right: 16 } : undefined}
      activeStyle={press() && phone() ? { opacity: 0.6 } : undefined}
      hoverStyle={wash() ? { backgroundColor: token("muted") } : undefined}
      style={{
        flexDirection: "row",
        alignItems: props.top ? "flex-start" : "center",
        gap: props.gap ?? 12,
        paddingVertical: props.dense ? 8 : 10,
        paddingHorizontal: wash() ? 8 : 0,
        marginHorizontal: wash() ? -8 : 0,
        borderRadius: wash() ? token("radius-row") : 0,
        minHeight: phone() && !props.dense ? token("height-row") : undefined,
        borderTopWidth: props.first ? 0 : 1,
        borderColor: token("border"),
      }}
      focusVisibleStyle={press() ? ring() : undefined}
    >
      {props.children}
      <If when={press()}>
        <Chevron />
      </If>
    </View>
  );
}
