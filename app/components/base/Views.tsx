// A few views of one list: tabs, on nsh/base's Tabs, a line under the one shown.
// Never a setting: a value is picked with Choices or a Switch.
import { Text, token } from "nsh";
import { Tab, Tabs } from "nsh/base";

import { ring, type } from "../theme";

export function Views(props: { label?: string; items: string[]; on: number; onChange?: (i: number) => void }) {
  return (
    <Tabs accessibilityLabel={props.label} class="flex-row items-end gap-4" style={{ height: 24 }}>
      <Each of={props.items}>
        {(x, i) => (
          <Tab
            selected={i() === props.on}
            onPress={() => props.onChange?.(i())}
            hitSlop={{ top: 4, bottom: 4 }}
            class="justify-end"
            style={{ height: 24, borderBottomWidth: 2, borderColor: i() === props.on ? token("foreground") : "transparent" }}
            hoverStyle={{ borderColor: i() === props.on ? token("foreground") : token("border") }}
            focusVisibleStyle={ring()}
          >
            <Text style={{ ...type.caption, color: i() === props.on ? token("foreground") : token("muted-foreground"), fontWeight: i() === props.on ? "600" : "400", paddingBottom: 3, numberOfLines: 1 }}>{x()}</Text>
          </Tab>
        )}
      </Each>
    </Tabs>
  );
}
