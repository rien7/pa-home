// Something that is off, said above an overview, with one way to where it is
// settled: a limit running out, a messenger nothing comes through.
import { Text, token, View } from "nsh";

import { Glyph } from "../status/Glyph";
import { type, type Status } from "../theme";
import { Button } from "./Button";

export function Notice(props: { status: Status; text: string; act?: { label: string; press: () => void } }) {
  return (
    <View class="flex-row items-center gap-3" style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: token("radius-row"), backgroundColor: token("muted") }} accessibilityLiveRegion="polite">
      <Glyph status={props.status} />
      <Text class="flex-1" style={{ ...type.body, color: token("foreground") }}>{props.text}</Text>
      <If when={props.act}>{(a) => <Button small label={a().label} onPress={() => a().press()} />}</If>
    </View>
  );
}
