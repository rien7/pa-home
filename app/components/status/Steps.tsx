// A plan as segments, in the status colours: done steps filled, the current one
// live or waiting, the rest empty.
import { token, View } from "nsh";

import { type Status } from "../theme";

export function Steps(props: { n: number; done: number; status: Status; width?: number }) {
  return (
    <View class="flex-row gap-1" style={{ width: props.width ?? 56, maxWidth: "100%" }}>
      <Each of={Array.from({ length: props.n }, (_, i) => i)}>
        {(i) => (
          <View
            class="flex-1"
            style={{
              height: 4,
              borderRadius: 2,
              backgroundColor:
                i() < props.done ? token("foreground-secondary") : i() === props.done && props.status === "live" ? token("live") : i() === props.done && props.status === "waiting" ? token("wait-mark") : token("border"),
            }}
          />
        )}
      </Each>
    </View>
  );
}
