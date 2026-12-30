// Pill buttons. One filled (primary) per block; secondary is outlined; quiet is
// text only; danger is red text, for stopping or removing. Every kind keeps the
// same height and padding, so swapping a kind never moves the row.
import { Text, token, View } from "nsh";

import { phone, type } from "../theme";

export type ButtonKind = "primary" | "secondary" | "quiet" | "danger";

export function Button(props: { label: string; /** What a screen reader says, where several say the same. */ name?: string; kind?: ButtonKind; small?: boolean; /** A phone's, at the foot of a screen: whole-width, a finger high. */ large?: boolean; grow?: boolean; onPress?: () => void }) {
  const k = () => props.kind ?? "secondary";
  return (
    <View
      role="button"
      accessibilityLabel={props.name}
      onPress={props.onPress}
      hitSlop={phone() && !props.large ? 6 : undefined}
      class="items-center justify-center px-3"
      style={{
        height: props.large ? token("height-control-lg") : props.small && !phone() ? token("height-control-sm") : token("height-control"),
        borderRadius: token("radius-pill"),
        flexGrow: props.grow ? 1 : 0,
        flexShrink: 1,
        maxWidth: "100%",
        minWidth: 0,
        backgroundColor: k() === "primary" ? token("primary") : "transparent",
        borderWidth: k() === "secondary" || (props.large && k() === "danger") ? 1 : 0,
        borderColor: token("border"),
      }}
      hoverStyle={{ backgroundColor: k() === "primary" ? token("primary") : token("muted"), opacity: k() === "primary" ? 0.9 : 1 }}
      activeStyle={{ opacity: 0.7 }}
      focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
    >
      <Text style={{ ...(props.small && !phone() ? type.caption : type.body), color: k() === "primary" ? token("primary-foreground") : k() === "danger" ? token("destructive") : token("foreground"), fontWeight: k() === "primary" || props.large ? "600" : "400", maxWidth: "100%", numberOfLines: 1 }}>
        {props.label}
      </Text>
    </View>
  );
}
