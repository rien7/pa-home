// The icons: one family, 1.5pt strokes on a 16pt grid. The plugins' marks, and
// the controls' own (chevron, back, check, plus): drawn, never typed as `›` or `✓`.
import { Canvas, token, type CanvasRenderingContext2D } from "nsh";

export type IconName = "now" | "tasks" | "reminders" | "memory" | "contacts" | "grants" | "streams" | "journal" | "runtimes" | "bridges" | "plugins" | "usage" | "settings" | "add" | "projects" | "todos" | "more" | "chevron" | "back" | "check" | "plus";

export function Icon(props: { name: IconName; size?: number; color?: string }) {
  const s = () => props.size ?? 16;
  return <Canvas accessible={false} style={{ width: s(), height: s(), flexShrink: 0 }} draw={(cx) => drawIcon(cx, props.name, s(), props.color ?? token("foreground-secondary"))} />;
}

function drawIcon(cx: CanvasRenderingContext2D, n: IconName, s: number, col: string) {
  const k = s / 16;
  cx.save();
  cx.scale(k, k);
  cx.strokeStyle = col;
  cx.fillStyle = col;
  cx.lineWidth = 1.5;
  cx.lineCap = "round";
  cx.lineJoin = "round";
  const rr = (x: number, y: number, w: number, h: number, r: number) => {
    cx.beginPath();
    cx.moveTo(x + r, y);
    cx.arcTo(x + w, y, x + w, y + h, r);
    cx.arcTo(x + w, y + h, x, y + h, r);
    cx.arcTo(x, y + h, x, y, r);
    cx.arcTo(x, y, x + w, y, r);
    cx.closePath();
    cx.stroke();
  };
  const line = (pts: number[]) => {
    cx.beginPath();
    cx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) cx.lineTo(pts[i], pts[i + 1]);
    cx.stroke();
  };
  if (n === "now") {
    cx.beginPath();
    cx.arc(8, 8, 6, 0, Math.PI * 2);
    cx.stroke();
    line([8, 4.5, 8, 8, 10.5, 9.5]);
  } else if (n === "tasks") {
    rr(2.5, 6, 11, 7.5, 2);
    line([4.5, 3.5, 11.5, 3.5]);
  } else if (n === "reminders") {
    cx.beginPath();
    cx.moveTo(4, 11);
    cx.lineTo(4, 7.5);
    cx.arc(8, 7.5, 4, Math.PI, 0);
    cx.lineTo(12, 11);
    cx.closePath();
    cx.stroke();
    line([6.5, 13.5, 9.5, 13.5]);
  } else if (n === "memory") {
    rr(3, 2.5, 10, 11, 2);
    line([5.5, 6, 10.5, 6]);
    line([5.5, 9, 9, 9]);
  } else if (n === "todos") {
    line([2.5, 4.5, 3.75, 5.75, 6, 3.25]);
    line([8.5, 4.5, 13.5, 4.5]);
    line([2.5, 11, 3.75, 12.25, 6, 9.75]);
    line([8.5, 11, 13.5, 11]);
  } else if (n === "projects") {
    line([2.5, 12.5, 2.5, 4, 6.5, 4, 8, 6, 13.5, 6, 13.5, 12.5, 2.5, 12.5]);
  } else if (n === "contacts") {
    cx.beginPath();
    cx.arc(8, 5.5, 2.75, 0, Math.PI * 2);
    cx.stroke();
    cx.beginPath();
    cx.moveTo(3, 13.5);
    cx.quadraticCurveTo(8, 7.5, 13, 13.5);
    cx.stroke();
  } else if (n === "grants") {
    cx.beginPath();
    cx.arc(5.5, 8, 3, 0, Math.PI * 2);
    cx.stroke();
    line([8.5, 8, 13.5, 8, 13.5, 10.5]);
    line([11.5, 8, 11.5, 10]);
  } else if (n === "usage") {
    line([3, 13.5, 13, 13.5]);
    line([4.5, 10.5, 4.5, 8]);
    line([8, 10.5, 8, 3]);
    line([11.5, 10.5, 11.5, 5.5]);
  } else if (n === "plugins") {
    rr(2.5, 2.5, 4.5, 4.5, 1.25);
    rr(2.5, 9, 4.5, 4.5, 1.25);
    rr(9, 9, 4.5, 4.5, 1.25);
    line([11.25, 2.5, 11.25, 7]);
    line([9, 4.75, 13.5, 4.75]);
  } else if (n === "streams") {
    cx.beginPath();
    cx.moveTo(4.5, 3);
    cx.lineTo(11.5, 3);
    cx.arcTo(14, 3, 14, 5.5, 2.5);
    cx.lineTo(14, 8.5);
    cx.arcTo(14, 11, 11.5, 11, 2.5);
    cx.lineTo(7, 11);
    cx.lineTo(4, 13.5);
    cx.lineTo(4, 11);
    cx.arcTo(2, 11, 2, 8.5, 2.5);
    cx.lineTo(2, 5.5);
    cx.arcTo(2, 3, 4.5, 3, 2.5);
    cx.closePath();
    cx.stroke();
  } else if (n === "journal") {
    line([5.5, 4, 13, 4]);
    line([5.5, 8, 13, 8]);
    line([5.5, 12, 13, 12]);
    for (const y of [4, 8, 12]) {
      cx.beginPath();
      cx.arc(2.75, y, 0.9, 0, Math.PI * 2);
      cx.fill();
    }
  } else if (n === "more") {
    for (const x of [3.5, 8, 12.5]) {
      cx.beginPath();
      cx.arc(x, 8, 1.25, 0, Math.PI * 2);
      cx.fill();
    }
  } else if (n === "add") {
    line([8, 3.5, 8, 12.5]);
    line([3.5, 8, 12.5, 8]);
  } else if (n === "settings") {
    line([2.5, 5, 13.5, 5]);
    line([2.5, 11, 13.5, 11]);
    for (const [x, y] of [[10, 5], [6, 11]] as const) {
      cx.beginPath();
      cx.arc(x, y, 1.75, 0, Math.PI * 2);
      cx.fill();
    }
  } else if (n === "chevron") {
    line([6.5, 4, 10.5, 8, 6.5, 12]);
  } else if (n === "back") {
    line([9.5, 4, 5.5, 8, 9.5, 12]);
  } else if (n === "check") {
    cx.lineWidth = 2;
    line([4, 8.5, 7, 11.5, 12, 5]);
  } else if (n === "plus") {
    line([8, 4, 8, 12]);
    line([4, 8, 12, 8]);
  } else if (n === "runtimes") {
    rr(2, 3, 12, 10, 2);
    line([5, 6.5, 7, 8.25, 5, 10]);
    line([8.75, 10, 11, 10]);
  } else {
    line([6, 2.5, 6, 5]);
    line([10, 2.5, 10, 5]);
    rr(4, 5, 8, 4.5, 1.5);
    line([8, 9.5, 8, 13.5]);
  }
  cx.restore();
}
