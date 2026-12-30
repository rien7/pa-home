// An action written as text, for where a button would be too loud: "全部",
// "撤回", "改时间". Plain is the default; strong is the one thing to do in a
// quiet block; danger stops or removes.
import { Text, token } from "nsh";

import { phone, type } from "../theme";

export type TextLinkTone = "plain" | "strong" | "danger";

export function TextLink(props: { label: string; /** What a screen reader says, where several say the same. */ name?: string; tone?: TextLinkTone; /** In a line of small text: as small on a phone too. */ inline?: boolean; onPress?: () => void }) {
  const t = () => props.tone ?? "plain";
  const color = () => (t() === "danger" ? token("destructive") : t() === "strong" ? token("foreground") : token("foreground-secondary"));
  return (
    <Text
      role="button"
      accessibilityLabel={props.name}
      onPress={props.onPress}
      hitSlop={phone() ? 12 : 10}
      style={{ ...(phone() && !props.inline ? type.body : type.caption), color: color(), fontWeight: t() === "strong" ? "600" : "400", numberOfLines: 1, flexShrink: 1 }}
      hoverStyle={{ color: t() === "danger" ? token("destructive") : token("foreground"), textDecorationLine: "underline" }}
      focusVisibleStyle={{ color: t() === "danger" ? token("destructive") : token("foreground"), textDecorationLine: "underline" }}
    >
      {props.label}
    </Text>
  );
}
