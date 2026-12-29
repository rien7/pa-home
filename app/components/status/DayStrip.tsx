// One agent's day on one line: past turns as ticks in the status colours, what
// comes next as rings, now as a line, the stretch since you last looked shaded.
import { Canvas, Text, token, View, type CanvasRenderingContext2D } from "nsh";

import { num, type, type Status } from "../theme";

export type DayMark = { at: string; status: Status };

const toH = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h + m / 60;
};

export function DayStrip(props: { marks: DayMark[]; now: string; since?: string; from?: number; to?: number; labels?: boolean }) {
  const from = () => props.from ?? 6;
  const to = () => props.to ?? 24;
  return (
    <View class="gap-1" style={{ alignSelf: "stretch" }}>
      <Canvas accessibilityLabel="今天的时间线" style={{ height: 20, alignSelf: "stretch" }} draw={(cx, size) => drawDay(cx, size.width, props.marks, props.now, props.since, from(), to())} />
      <If when={props.labels !== false}>
        <View class="flex-row justify-between">
          <Each of={[from(), from() + (to() - from()) / 3, from() + ((to() - from()) * 2) / 3, to()]}>
            {(h) => <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{`${String(Math.round(h())).padStart(2, "0")}:00`}</Text>}
          </Each>
        </View>
      </If>
    </View>
  );
}

function drawDay(cx: CanvasRenderingContext2D, w: number, marks: DayMark[], now: string, since: string | undefined, from: number, to: number) {
  const x = (t: string) => 4 + ((toH(t) - from) / (to - from)) * (w - 8);
  const mid = 10;
  if (since) {
    cx.fillStyle = token("muted");
    cx.fillRect(x(since), 2, x(now) - x(since), 16);
  }
  cx.strokeStyle = token("border");
  cx.lineWidth = 1;
  cx.beginPath();
  cx.moveTo(4, mid);
  cx.lineTo(w - 4, mid);
  cx.stroke();
  cx.lineWidth = 2;
  cx.lineCap = "round";
  for (const m of marks) {
    const px = x(m.at);
    if (m.status === "planned") {
      cx.fillStyle = token("card");
      cx.strokeStyle = token("muted-foreground");
      cx.lineWidth = 1.5;
      cx.beginPath();
      cx.arc(px, mid, 3.5, 0, Math.PI * 2);
      cx.fill();
      cx.stroke();
      continue;
    }
    cx.strokeStyle = m.status === "failed" ? token("destructive") : m.status === "waiting" ? token("wait-mark") : m.status === "live" ? token("live") : token("foreground-secondary");
    cx.lineWidth = 2;
    cx.beginPath();
    cx.moveTo(px, mid - 6);
    cx.lineTo(px, mid + 6);
    cx.stroke();
  }
  cx.strokeStyle = token("foreground");
  cx.lineWidth = 1.5;
  cx.beginPath();
  cx.moveTo(x(now), 0);
  cx.lineTo(x(now), 20);
  cx.stroke();
}
