// The way in at a row's end, on a phone: the row opens a screen.
import { Text, token } from "nsh";

export function Chevron() {
  return (
    <Text accessible={false} style={{ fontSize: 20, lineHeight: 22, color: token("muted-foreground"), alignSelf: "center", flexShrink: 0 }}>
      ›
    </Text>
  );
}
