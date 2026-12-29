// Someone who is not one of our agents. Shape says what: a circle is a person,
// a rounded square (the face's shape, drawn as an outline) is someone else's agent.
import { Text, token, View } from "nsh";

export function Mark(props: { name: string; agent?: boolean; size?: number }) {
  const s = () => props.size ?? 28;
  return (
    <View
      class="items-center justify-center"
      style={{ width: s(), height: s(), borderRadius: props.agent ? s() * 0.34 : s(), backgroundColor: props.agent ? "transparent" : token("muted"), borderWidth: props.agent ? 1.5 : 0, borderColor: token("muted-foreground") }}
    >
      <Text style={{ fontFamily: token("font-sans"), fontSize: s() * 0.42, lineHeight: s() * 0.5, color: token("foreground-secondary"), fontWeight: "600" }}>{props.name.slice(0, 1)}</Text>
    </View>
  );
}
