// A row in a master list that opens something on the right (or, on a phone, a
// screen of its own). Selected reads as lifted: a card on a pane, a tint inside
// a card. Fixed rows keep one height so a list of people or turns scans as a
// grid; free rows grow with their text. On a phone one in a card says at its
// end that it opens; a whole page of them (the conversations) does not have to.
import { token, View } from "nsh";

import { phone } from "../theme";
import { Chevron } from "./Chevron";

/** `label`: what a screen reader says of it, when its texts alone would say less. */
export function ListRow(props: { children: any; label?: string; selected?: boolean; inCard?: boolean; fixed?: boolean; onPress?: () => void }) {
  const lifted = () => props.selected && !props.inCard;
  return (
    <View
      role="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      hitSlop={phone() ? { left: 8, right: 8 } : undefined}
      activeStyle={phone() ? { backgroundColor: token("muted") } : undefined}
      accessibilityState={{ selected: !!props.selected }}
      class={props.fixed ? "flex-row items-center gap-3 px-2" : "flex-row items-start gap-3 px-2"}
      style={{
        height: props.fixed ? token("height-row") : undefined,
        minHeight: phone() ? token("height-row") : undefined,
        paddingVertical: props.fixed ? 0 : 10,
        // In a card its text keeps the card's edge; the tint reaches past it by its own padding.
        marginHorizontal: props.inCard ? -8 : 0,
        borderRadius: token("radius-row"),
        backgroundColor: lifted() ? token("card") : props.selected ? token("accent") : "transparent",
        borderWidth: lifted() ? 1 : 0,
        borderColor: token("border"),
      }}
      hoverStyle={{ backgroundColor: lifted() ? token("card") : props.selected ? token("accent") : token("muted") }}
      focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
    >
      {props.children}
      <If when={phone() && props.inCard}>
        <Chevron />
      </If>
    </View>
  );
}
