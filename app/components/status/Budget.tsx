// A turn budget: one cell per turn, a notch where you get told, the end where
// the talk is parked. Below 480pt cells would read as texture, so the same
// budget draws as one bar with the notch.
import { Canvas, Text, token, View, type CanvasRenderingContext2D } from "nsh";

import { num, type } from "../theme";

function draw(cx: CanvasRenderingContext2D, w: number, used: number, limit: number, notice: number) {
  const full = used >= limit;
  const fill = full ? token("wait-mark") : token("foreground-secondary");
  if (w < 480) {
    cx.fillStyle = token("border");
    cx.fillRect(0, 4, w, 8);
    cx.fillStyle = fill;
    cx.fillRect(0, 4, (w * Math.min(used, limit)) / limit, 8);
    cx.fillStyle = token("foreground");
    cx.fillRect((w * notice) / limit - 1, 0, 2, 16);
    return;
  }
  const notch = 4;
  const gap = 2;
  const cell = (w - notch - gap * (limit - 1)) / limit;
  for (let i = 0; i < limit; i++) {
    const x = i * (cell + gap) + (i >= notice ? notch : 0);
    cx.fillStyle = i < used ? fill : token("border");
    cx.fillRect(x, 0, cell, 16);
  }
}

export function Budget(props: { used: number; limit: number; notice: number; labels?: boolean }) {
  return (
    <View class="gap-2">
      <Canvas
        accessibilityLabel={`今天 ${props.used}/${props.limit} 轮，${props.notice} 轮时告诉你`}
        style={{ height: 16, alignSelf: "stretch" }}
        draw={(cx, size) => draw(cx, size.width, props.used, Math.max(1, props.limit), props.notice)}
      />
      <If when={props.labels !== false}>
        <View class="flex-row justify-between gap-2">
          <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>0</Text>
          <Text style={{ ...type.micro, color: token("muted-foreground"), numberOfLines: 1, flexShrink: 1 }}>{`${props.notice} 轮时告诉你`}</Text>
          <Text style={{ ...type.micro, color: token("muted-foreground"), numberOfLines: 1 }}>{`${props.limit} 轮暂停`}</Text>
        </View>
      </If>
    </View>
  );
}
