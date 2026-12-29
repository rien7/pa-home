// Holds items that might be one thing (two notes that look like duplicates),
// with what to do about them on the right.
import { token, View } from "nsh";

export function Bracket(props: { children: any; actions?: any }) {
  return (
    <View class="flex-row gap-3">
      <View style={{ width: 8, borderTopWidth: 1.5, borderBottomWidth: 1.5, borderLeftWidth: 1.5, borderColor: token("border"), borderTopLeftRadius: 4, borderBottomLeftRadius: 4 }} />
      <View class="flex-1 gap-3" style={{ minWidth: 0 }}>
        {props.children}
      </View>
      <If when={props.actions}>
        <View class="justify-center gap-2">{props.actions}</View>
      </If>
    </View>
  );
}
