// The icons: one family, Kubai Line's (`icon-paths.ts`), on a 24pt grid,
// stroked so that at 16pt the line is 1.5pt, as every other mark here. The
// plugins' marks, and the controls' own (chevron, back, check, plus, send's
// up, down to the newest): drawn, never typed as `›` or `✓`.
//
// Each has the motion Kubai gives it (`icon-motion.ts`): played once when the
// pointer comes over it, or over the control it is in (`hover`), and still
// when less motion is asked for.
import { Canvas, effect, Path2D, reduceMotion, signal, token, type CanvasRenderingContext2D } from "nsh";

import { icons } from "./icon-paths";
import { bend, moves, Player, poseAt, rest, type KubaiIcon, type Layer, type Pose, type Poses } from "./icon-motion";

export type IconName = "now" | "tasks" | "reminders" | "memory" | "contacts" | "grants" | "streams" | "journal" | "runtimes" | "bridges" | "plugins" | "usage" | "settings" | "add" | "projects" | "todos" | "more" | "chevron" | "back" | "check" | "plus" | "up" | "down";

/** 1.5pt at 16pt, in the grid's units. */
const WIDTH = 2.25;

/** Each path, made once. */
const made = new Map<string, Path2D>();
const path = (d: string) => {
  let p = made.get(d);
  if (!p) made.set(d, (p = new Path2D(d)));
  return p;
};

export function Icon(props: {
  name: IconName;
  size?: number;
  color?: string;
  /** The control it is in is under the pointer: it moves as if it were. Left out, it follows the pointer over the icon itself. */
  hover?: boolean;
  /** For previews: drawn this far into its motion, in milliseconds, and still. */
  at?: number;
}) {
  const s = () => props.size ?? 16;
  const icon = () => icons[props.name] as KubaiIcon;
  const over = signal(false);
  /** The time of the frame on screen. */
  const now = signal(0);
  let player = new Player(icon());
  let frame: number | undefined;
  effect(() => {
    player = new Player(icon());
    return () => cancelAnimationFrame(frame);
  });
  const tick = () => {
    frame = undefined;
    const t = Date.now();
    now.set(t);
    if (player.position(t) !== null) frame = requestAnimationFrame(tick);
  };
  effect(() => {
    const hovered = (props.hover ?? over()) && !reduceMotion();
    player.hover(hovered, Date.now());
    if (frame === undefined) tick();
  });
  return (
    <Canvas
      accessible={false}
      onMouseEnter={() => over.set(true)}
      onMouseLeave={() => over.set(false)}
      style={{ width: s(), height: s(), flexShrink: 0 }}
      draw={(cx) => {
        const at = props.at ?? player.position(now());
        drawIcon(cx, icon(), at === null ? rest(icon()) : poseAt(icon(), at), s(), props.color ?? token("foreground-secondary"));
      }}
    />
  );
}

function drawIcon(cx: CanvasRenderingContext2D, icon: KubaiIcon, poses: Poses, s: number, col: string) {
  cx.save();
  cx.scale(s / 24, s / 24);
  cx.strokeStyle = col;
  cx.fillStyle = col;
  cx.lineCap = "round";
  cx.lineJoin = "round";
  drawLayer(cx, icon.svg, poses, 1, true);
  cx.restore();
}

function drawLayer(cx: CanvasRenderingContext2D, layer: Layer, poses: Poses, alpha: number, strokes: boolean) {
  const p: Pose | undefined = poses.get(layer.l);
  cx.save();
  if (p && moves(p)) {
    const [x, y] = p.origin;
    cx.translate(x + p.x, y + p.y);
    cx.rotate((p.rotate * Math.PI) / 180);
    cx.scale(p.scale * p.scaleX, p.scale * p.scaleY);
    cx.translate(-x, -y);
  }
  const a = alpha * Math.min(1, Math.max(0, p?.alpha ?? 1));
  // A round cap would leave a dot where a stroke has yet to start.
  const stroked = strokes && !(p?.drawn !== undefined && p.drawn < 0.01);
  cx.globalAlpha = a;
  for (const kid of layer.kids) {
    if ("l" in kid) {
      drawLayer(cx, kid, poses, a, stroked);
      cx.globalAlpha = a;
      continue;
    }
    const bent = kid.bend ? poses.get(kid.bend) : undefined;
    const shape = bent ? new Path2D(bend(kid.d, bent)) : path(kid.d);
    if (kid.f) cx.fill(shape);
    if (!kid.s || !stroked) continue;
    cx.lineWidth = kid.w ? kid.w[0] * WIDTH + kid.w[1] : WIDTH;
    const drawn = kid.dash?.[0].map((l) => poses.get(l)?.drawn).find((d) => d !== undefined);
    if (drawn !== undefined && kid.dash) {
      const len = kid.dash[1];
      cx.setLineDash([drawn < 1 ? Math.max(drawn, 0) * len : len + 1, len + 1]);
    }
    cx.stroke(shape);
    if (drawn !== undefined) cx.setLineDash([]);
  }
  cx.restore();
}
