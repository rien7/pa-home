// The one container: card fill, hairline border, the one elevation, one inset (20;
// 16 on a phone).
import { token, View } from "nsh";

import { cardShadow, phone } from "../theme";

export function Card(props: { children: any; pad?: number; gap?: number; grow?: number; clip?: boolean }) {
  return (
    <View style={{ backgroundColor: token("card"), borderRadius: token("radius"), borderWidth: 1, borderColor: token("border"), boxShadow: cardShadow, padding: props.pad ?? (phone() ? 16 : 20), gap: props.gap ?? 12, flexGrow: props.grow ?? 0, flexBasis: props.grow ? 0 : undefined, minWidth: 0, overflow: props.clip ? "hidden" : undefined }}>
      {props.children}
    </View>
  );
}
