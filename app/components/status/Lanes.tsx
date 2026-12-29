// A stretch of the day as lanes: one lane per task, a bar from start to end in
// the status colours: grey done, green running, amber while it waits on you
// (green again if it went on), a cross where it failed, a dashed outline for
// what is queued. Now is one line down every lane; a task started before the window gets an arrow and
// its start time (on a narrow window the arrow alone says it).
import { Canvas, Text, token, View, type CanvasRenderingContext2D } from "nsh";

import { narrow, num, type, type Status } from "../theme";

/** `waitFrom`–`waitTo`: when it waited on you; a running task that waited and went on has both. */
export type LaneRow = { id: string; title: string; lead?: any; start: string; end?: string; waitFrom?: string; waitTo?: string; status: Status };

const hours = (t: string) => {
  const [a, b] = t.split(":").map(Number);
  return a + b / 60;
};
const hhmm = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;

function drawLane(cx: CanvasRenderingContext2D, w: number, ht: number, t: LaneRow, now: string, from: number, to: number, step: number) {
  const x = (s: string) => Math.max(10, ((hours(s) - from) / (to - from)) * w);
  const mid = ht / 2;
  cx.strokeStyle = token("border");
  cx.lineWidth = 1;
  for (let k = from + step; k < to; k += step) {
    const gx = ((k - from) / (to - from)) * w;
    cx.beginPath();
    cx.moveTo(gx, 0);
    cx.lineTo(gx, ht);
    cx.stroke();
  }
  const bar = (a: number, b: number, col: string) => {
    cx.fillStyle = col;
    cx.beginPath();
    const r = 4;
    const ww = Math.max(b - a, 8);
    cx.moveTo(a + r, mid - 4);
    cx.arcTo(a + ww, mid - 4, a + ww, mid + 4, r);
    cx.arcTo(a + ww, mid + 4, a, mid + 4, r);
    cx.arcTo(a, mid + 4, a, mid - 4, r);
    cx.arcTo(a, mid - 4, a + ww, mid - 4, r);
    cx.closePath();
    cx.fill();
  };
  const end = t.end ?? now;
  if (hours(t.start) < from) {
    cx.fillStyle = t.status === "live" ? token("live") : token("foreground-secondary");
    cx.beginPath();
    cx.moveTo(0, mid);
    cx.lineTo(7, mid - 5);
    cx.lineTo(7, mid + 5);
    cx.closePath();
    cx.fill();
  }
  if (t.status === "planned") {
    cx.strokeStyle = token("muted-foreground");
    cx.lineWidth = 1.5;
    cx.setLineDash([3, 3]);
    cx.strokeRect(x(t.start), mid - 4, x(end) - x(t.start), 8);
    cx.setLineDash([]);
  } else if (t.status === "waiting") {
    const from_ = t.waitFrom ?? t.start;
    bar(x(t.start), x(from_), token("live"));
    bar(x(from_), x(end), token("wait-mark"));
  } else if (t.status === "live" && t.waitFrom && t.waitTo) {
    bar(x(t.start), x(t.waitFrom), token("live"));
    bar(x(t.waitFrom), x(t.waitTo), token("wait-mark"));
    bar(x(t.waitTo), x(end), token("live"));
  } else {
    bar(x(t.start), x(end), t.status === "live" ? token("live") : t.status === "failed" ? token("border") : token("foreground-secondary"));
    if (t.status === "failed") {
      const ex = x(end) + 8;
      cx.strokeStyle = token("destructive");
      cx.lineWidth = 1.5;
      cx.beginPath();
      cx.moveTo(ex - 3.5, mid - 3.5);
      cx.lineTo(ex + 3.5, mid + 3.5);
      cx.moveTo(ex + 3.5, mid - 3.5);
      cx.lineTo(ex - 3.5, mid + 3.5);
      cx.stroke();
    }
  }
  cx.strokeStyle = token("foreground");
  cx.lineWidth = 1.5;
  cx.beginPath();
  cx.moveTo(x(now), 0);
  cx.lineTo(x(now), ht);
  cx.stroke();
}

export function Lanes(props: { rows: LaneRow[]; now: string; from: number; to: number; step?: number; labelWidth?: number }) {
  const step = () => props.step ?? 0.5;
  const lw = () => props.labelWidth ?? (narrow() ? 120 : 240);
  const ticks = () => {
    const out: string[] = [];
    // Every other grid line on a narrow window, so labels never touch.
    const every = narrow() ? step() * 2 : step();
    for (let k = props.from; k <= props.to + 1e-6; k += every) out.push(hhmm(k));
    return out;
  };
  return (
    <View>
      <Each of={props.rows}>
        {(t) => (
          <View class="flex-row items-center gap-3" style={{ height: 36 }}>
            <View class="flex-row items-center gap-2" style={{ width: lw() }}>
              {t().lead}
              <Text style={{ ...type.body, color: t().status === "done" ? token("muted-foreground") : token("foreground"), numberOfLines: 1, flexShrink: 1 }}>{t().title}</Text>
              <View class="flex-1" />
              <If when={hours(t().start) < props.from && !narrow()}>
                <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{`${t().start} 起`}</Text>
              </If>
            </View>
            <Canvas
              accessibilityLabel={`${t().title} ${t().start}${t().end ? ` 到 ${t().end}` : " 至今"}`}
              style={{ flex: 1, height: 36 }}
              draw={(cx, size) => drawLane(cx, size.width, size.height, t(), props.now, props.from, props.to, step())}
            />
          </View>
        )}
      </Each>
      <View class="flex-row gap-3" style={{ paddingTop: 4 }}>
        <View style={{ width: lw() }} />
        <View class="flex-1 flex-row justify-between">
          <Each of={ticks()}>{(k) => <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{k()}</Text>}</Each>
        </View>
      </View>
    </View>
  );
}
