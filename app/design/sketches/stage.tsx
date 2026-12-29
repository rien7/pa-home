// A plain stage for Library frames: the app background, padding, children laid out in a row or column.
import { token, View } from "nsh";

export function Stage(props: { children: any; row?: boolean; gap?: number; card?: boolean }) {
  return (
    <View class="flex-1" style={{ backgroundColor: token(props.card ? "card" : "background"), padding: 16 }}>
      <View style={{ flexDirection: props.row ? "row" : "column", flexWrap: props.row ? "wrap" : "nowrap", alignItems: props.row ? "center" : "stretch", gap: props.gap ?? 12 }}>{props.children}</View>
    </View>
  );
}
