// A phone's list: rows on one card, what they are said small above it.
import { Text, token, View } from "nsh";

import { num, type } from "../theme";
import { Card } from "./Card";

export function Group(props: { title?: string; count?: number; children: any }) {
  return (
    <View class="gap-2">
      <If when={props.title}>
        <View class="flex-row items-center gap-2" style={{ paddingHorizontal: 16 }}>
          <Text accessibilityLevel={2} style={{ ...type.caption, fontWeight: "600", color: token("muted-foreground") }}>{props.title}</Text>
          <If when={props.count}>
            <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{props.count}</Text>
          </If>
        </View>
      </If>
      <Card pad={0} gap={0}>
        <View style={{ paddingHorizontal: 16 }}>{props.children}</View>
      </Card>
    </View>
  );
}
