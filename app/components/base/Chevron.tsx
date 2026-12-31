// The way in at a row's end: the row opens what it names. Drawn, never typed.
import { token, View } from "nsh";

import { Icon } from "./Icon";

export function Chevron(props: { lit?: boolean }) {
  return (
    <View accessible={false} style={{ alignSelf: "center", flexShrink: 0 }}>
      <Icon name="chevron" color={props.lit ? token("foreground") : token("muted-foreground")} />
    </View>
  );
}
