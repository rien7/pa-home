// A row in a master list that opens something on the right (or, on a phone, a
// screen of its own). Selected reads as lifted: a card on a pane, a tint inside
// a card. Fixed rows keep one height so a list of people or turns scans as a
// grid; free rows grow with their text.
import { token, View } from "nsh";

export function ListRow(props: { children: any; selected?: boolean; inCard?: boolean; fixed?: boolean; onPress?: () => void }) {
  const lifted = () => props.selected && !props.inCard;
  return (
    <View
      role="button"
      onPress={props.onPress}
      accessibilityState={{ selected: !!props.selected }}
      class={props.fixed ? "flex-row items-center gap-3 px-2" : "flex-row items-start gap-3 px-2"}
      style={{
        height: props.fixed ? token("height-row") : undefined,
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
    </View>
  );
}
