// The icons: one family, Kubai Line's (`icon-paths.ts`), on a 24pt grid,
// stroked so that at 16pt the line is 1.5pt, as every other mark here. The
// plugins' marks, and the controls' own (chevron, back, check, plus, send's
// up, down to the newest): drawn, never typed as `›` or `✓`.
import { Canvas, Path2D, token, type CanvasRenderingContext2D } from "nsh";

import { paths } from "./icon-paths";

export type IconName = "now" | "tasks" | "reminders" | "memory" | "contacts" | "grants" | "streams" | "journal" | "runtimes" | "bridges" | "plugins" | "usage" | "settings" | "add" | "projects" | "todos" | "more" | "chevron" | "back" | "check" | "plus" | "up" | "down";

/** Each icon's parts, made once. */
const made = new Map<IconName, [string, Path2D][]>();
const partsOf = (n: IconName) => {
  let p = made.get(n);
  if (!p) made.set(n, (p = paths[n].map(([how, d]) => [how, new Path2D(d)] as [string, Path2D])));
  return p;
};

export function Icon(props: { name: IconName; size?: number; color?: string }) {
  const s = () => props.size ?? 16;
  return <Canvas accessible={false} style={{ width: s(), height: s(), flexShrink: 0 }} draw={(cx) => drawIcon(cx, props.name, s(), props.color ?? token("foreground-secondary"))} />;
}

function drawIcon(cx: CanvasRenderingContext2D, n: IconName, s: number, col: string) {
  cx.save();
  cx.scale(s / 24, s / 24);
  cx.strokeStyle = col;
  cx.fillStyle = col;
  // 1.5pt at 16pt, in the grid's units.
  cx.lineWidth = 2.25;
  cx.lineCap = "round";
  cx.lineJoin = "round";
  for (const [how, p] of partsOf(n)) {
    if (how.includes("f")) cx.fill(p);
    if (how.includes("s")) cx.stroke(p);
  }
  cx.restore();
}
