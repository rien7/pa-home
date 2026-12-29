// What one remembered thing said over time, newest first: the current line in
// full, each line it replaced struck through, who changed it and when.
import { Text, token, View } from "nsh";

import { type } from "../theme";
import { Rail } from "./Rail";

export type Version = { text: string; by: string; at: string };

export function Versions(props: { items: Version[] }) {
  return (
    <View>
      <Each of={props.items}>
        {(v, i) => (
          <View class="flex-row gap-3">
            <Rail node={i() === 0 ? "current" : "past"} top={i() > 0} bottom={i() < props.items.length - 1} lead={4} />
            <View class="flex-1 gap-1" style={{ minWidth: 0, paddingBottom: 14 }}>
              <Text style={{ ...type.body, color: i() === 0 ? token("foreground") : token("muted-foreground"), textDecorationLine: i() === 0 ? "none" : "line-through" }}>{v().text}</Text>
              <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`${v().by} · ${v().at}`}</Text>
            </View>
          </View>
        )}
      </Each>
    </View>
  );
}
