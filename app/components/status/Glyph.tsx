// The one status vocabulary, everywhere a thing has a state: a live dot, a
// waiting ring with a dot, a planned circle, a done check, a failed cross, a
// held pause. Each is one mark; a state never gets a second look elsewhere.
import { Canvas, token, type CanvasRenderingContext2D } from "nsh";

import { type Status } from "../theme";

export function Glyph(props: { status: Status; size?: number }) {
  const s = () => props.size ?? 12;
  return (
    <Canvas
      accessibilityLabel={{ live: "进行中", waiting: "等你", planned: "计划中", done: "完成", failed: "失败", held: "被 hold" }[props.status]}
      class={props.status === "live" ? "animate-pulse" : undefined}
      style={{ width: s(), height: s() }}
      draw={(cx) => drawGlyph(cx, props.status, s())}
    />
  );
}

function drawGlyph(cx: CanvasRenderingContext2D, st: Status, s: number) {
  const m = s / 2;
  cx.lineWidth = 1.5;
  cx.lineCap = "round";
  cx.lineJoin = "round";
  if (st === "live") {
    cx.fillStyle = token("live");
    cx.beginPath();
    cx.arc(m, m, s * 0.3, 0, Math.PI * 2);
    cx.fill();
  } else if (st === "waiting") {
    cx.strokeStyle = token("wait-mark");
    cx.beginPath();
    cx.arc(m, m, s * 0.36, 0, Math.PI * 2);
    cx.stroke();
    cx.fillStyle = token("wait-mark");
    cx.beginPath();
    cx.arc(m, m, s * 0.14, 0, Math.PI * 2);
    cx.fill();
  } else if (st === "planned") {
    cx.strokeStyle = token("muted-foreground");
    cx.beginPath();
    cx.arc(m, m, s * 0.34, 0, Math.PI * 2);
    cx.stroke();
  } else if (st === "done") {
    cx.strokeStyle = token("foreground-secondary");
    cx.beginPath();
    cx.moveTo(s * 0.18, s * 0.52);
    cx.lineTo(s * 0.42, s * 0.74);
    cx.lineTo(s * 0.82, s * 0.28);
    cx.stroke();
  } else if (st === "failed") {
    cx.strokeStyle = token("destructive");
    cx.beginPath();
    cx.moveTo(s * 0.24, s * 0.24);
    cx.lineTo(s * 0.76, s * 0.76);
    cx.moveTo(s * 0.76, s * 0.24);
    cx.lineTo(s * 0.24, s * 0.76);
    cx.stroke();
  } else {
    // Two full-height bars with round caps: tall and level, so it reads as pause, not quotes.
    cx.strokeStyle = token("foreground-secondary");
    cx.lineWidth = Math.max(2, s * 0.2);
    cx.beginPath();
    cx.moveTo(s * 0.32, s * 0.2);
    cx.lineTo(s * 0.32, s * 0.8);
    cx.moveTo(s * 0.68, s * 0.2);
    cx.lineTo(s * 0.68, s * 0.8);
    cx.stroke();
  }
}
