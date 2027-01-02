// How an agent's face is drawn: its outline, the parts of its look (`Look`),
// its eyes as its mood has them, and where the pointer came over it, the move
// of its look. All in the face's units: x 0..1 across it, y 0..1 down it, the
// parts reaching out of that square. Colours are given: the face's tone, or
// grey when its host is offline, as `Face` picks them.
import type { CanvasRenderingContext2D } from "nsh";

import type { Look } from "../../../protocol/src/index.ts";
import type { Mood } from "../theme";

type Shape = NonNullable<Look["shape"]>;
type Top = NonNullable<Look["top"]>;
type Side = NonNullable<Look["side"]>;
type Skin = NonNullable<Look["skin"]>;
type Eyes = NonNullable<Look["eyes"]>;
type Move = NonNullable<Look["move"]>;

/** Room around the face for what reaches out of it, of its size. */
export const REACH = { x: 0.3, top: 0.32, bottom: 0.2 };
/** How long a move under the pointer takes. */
export const MOVE_MS = 900;

const TAU = Math.PI * 2;

/** The face's outline in its units (0..1 across and down), and where its top is. */
function outline(cx: CanvasRenderingContext2D, shape: Shape) {
  cx.beginPath();
  switch (shape) {
    case "squarer":
      cx.roundRect(0, 0, 1, 1, 0.2);
      return 0;
    case "tall":
      cx.roundRect(0.1, 0, 0.8, 1, 0.34);
      return 0;
    case "wide":
      cx.roundRect(0, 0.1, 1, 0.8, 0.3);
      return 0.1;
    case "ghost": {
      cx.moveTo(0, 0.5);
      cx.arc(0.5, 0.5, 0.5, Math.PI, TAU);
      cx.lineTo(1, 0.92);
      const n = 3;
      for (let i = 0; i < n; i++) {
        const x0 = 1 - i / n;
        const x1 = 1 - (i + 1) / n;
        cx.quadraticCurveTo((x0 + x1) / 2, 1.12, x1, 0.92);
      }
      cx.closePath();
      return 0;
    }
    case "bell":
      cx.moveTo(0.5, 0);
      cx.bezierCurveTo(0.82, 0, 0.88, 0.3, 0.92, 0.62);
      cx.quadraticCurveTo(1, 1, 0.7, 1);
      cx.lineTo(0.3, 1);
      cx.quadraticCurveTo(0, 1, 0.08, 0.62);
      cx.bezierCurveTo(0.12, 0.3, 0.18, 0, 0.5, 0);
      cx.closePath();
      return 0;
    default:
      cx.roundRect(0, 0, 1, 1, 0.34);
      return 0;
  }
}

/** The whole face at `px` points across, `p` of the way into its move (null: still). */
export function drawFace(cx: CanvasRenderingContext2D, look: Look, mood: Mood, fill: string, ink: string, px: number, p: number | null) {
  const shape = look.shape ?? "square";
  const move = look.move ?? "none";
  const wave = (k: number) => (p === null ? 0 : Math.sin(Math.PI * k * p) * (1 - p));
  /** The line of a part, 1.5pt at any size. */
  const line = Math.max(1.5 / px, 0.06);
  cx.fillStyle = fill;
  cx.strokeStyle = ink;
  cx.lineCap = "round";
  cx.lineJoin = "round";
  cx.lineWidth = line;

  // The whole face: hop, tilt, wiggle; the tilted shape is always so.
  cx.save();
  let angle = shape === "tilt" ? -0.14 : 0;
  if (move === "tilt") angle += -0.28 * (p === null ? 0 : Math.sin(Math.PI * p));
  if (move === "wiggle") angle += 0.16 * wave(4);
  const lift = move === "hop" ? -0.16 * (p === null ? 0 : Math.sin(Math.PI * p)) : 0;
  cx.translate(0.5, 0.9 + lift);
  cx.rotate(angle);
  cx.translate(-0.5, -0.9);

  const own = move === "own" ? p : null;
  const top = look.top ?? "none";
  const side = look.side ?? "none";
  const headTop = shape === "wide" ? 0.1 : 0;

  // Behind the face.
  drawTop(cx, top, headTop, ink, line, own);
  drawSide(cx, side, shape, ink, line, own, "behind");

  cx.fillStyle = fill;
  outline(cx, shape);
  cx.fill();

  // On the fill, inside the outline.
  cx.save();
  outline(cx, shape);
  cx.clip();
  drawSkin(cx, look.skin ?? "none", ink);
  cx.restore();

  drawEyes(cx, look.eyes ?? "bar", mood, ink, move, p);
  drawSide(cx, side, shape, ink, line, own, "front");
  cx.restore();
}

function drawTop(cx: CanvasRenderingContext2D, top: Top, y0: number, ink: string, line: number, p: number | null) {
  if (top === "none") return;
  const w = (k: number) => (p === null ? 0 : Math.sin(Math.PI * k * p) * (1 - p));
  cx.save();
  cx.translate(0, y0);
  cx.fillStyle = ink;
  cx.strokeStyle = ink;
  const dot = (x: number, y: number, r: number) => {
    cx.beginPath();
    cx.arc(x, y, r, 0, TAU);
    cx.fill();
  };
  const tri = (pts: [number, number][]) => {
    cx.beginPath();
    cx.moveTo(pts[0]![0], pts[0]![1]);
    for (const [x, y] of pts.slice(1)) cx.lineTo(x, y);
    cx.closePath();
    cx.fill();
    cx.stroke();
  };
  const stem = (x0: number, x1: number, y1: number) => {
    cx.beginPath();
    cx.moveTo(x0, 0.04);
    cx.lineTo(x1, y1);
    cx.stroke();
  };
  switch (top) {
    case "antenna": {
      const b = -0.06 * w(3);
      stem(0.5, 0.5, -0.12 + b);
      dot(0.5, -0.15 + b, 0.075);
      break;
    }
    case "twin": {
      const b = 0.05 * w(3);
      stem(0.36, 0.26 - b, -0.13);
      stem(0.64, 0.74 + b, -0.13);
      dot(0.26 - b, -0.15, 0.06);
      dot(0.74 + b, -0.15, 0.06);
      break;
    }
    case "ears": {
      const r = 0.3 * w(4);
      cx.save();
      cx.translate(0.25, 0.06);
      cx.rotate(-r);
      tri([[-0.15, 0.06], [-0.05, -0.23], [0.15, -0.01]]);
      cx.restore();
      cx.save();
      cx.translate(0.75, 0.06);
      cx.rotate(r);
      tri([[0.15, 0.06], [0.05, -0.23], [-0.15, -0.01]]);
      cx.restore();
      break;
    }
    case "sprout": {
      cx.save();
      cx.translate(0.5, 0.02);
      cx.rotate(0.5 * w(3));
      cx.beginPath();
      cx.moveTo(0, 0);
      cx.lineTo(0, -0.1);
      cx.stroke();
      cx.beginPath();
      cx.moveTo(0, -0.09);
      cx.bezierCurveTo(0.02, -0.22, 0.16, -0.24, 0.28, -0.22);
      cx.bezierCurveTo(0.22, -0.1, 0.1, -0.07, 0, -0.09);
      cx.fill();
      cx.stroke();
      cx.restore();
      break;
    }
    case "tuft":
      cx.beginPath();
      cx.moveTo(0.3, 0.02);
      cx.quadraticCurveTo(0.34, -0.18, 0.5, -0.12 + 0.04 * w(3));
      cx.quadraticCurveTo(0.6, -0.22, 0.7, 0.02);
      cx.closePath();
      cx.fill();
      cx.stroke();
      break;
    case "horn":
      cx.save();
      cx.translate(0.5, 0.04);
      cx.rotate(0.35 * w(4));
      tri([[-0.1, 0.02], [0, -0.22], [0.1, 0.02]]);
      cx.restore();
      break;
    case "bulb": {
      stem(0.5, 0.5, -0.06);
      cx.beginPath();
      cx.arc(0.5, -0.13, 0.1, 0, TAU);
      cx.globalAlpha = p === null ? 1 : 0.35 + 0.65 * Math.abs(Math.cos(Math.PI * 3 * p));
      cx.fill();
      cx.globalAlpha = 1;
      cx.fillRect(0.43, -0.06, 0.14, 0.06);
      break;
    }
  }
  cx.restore();
}

function drawSide(cx: CanvasRenderingContext2D, side: Side, shape: Shape, ink: string, line: number, p: number | null, layer: "behind" | "front") {
  if (side === "none") return;
  const w = (k: number) => (p === null ? 0 : Math.sin(Math.PI * k * p) * (1 - p));
  const x0 = shape === "tall" ? 0.1 : 0;
  const x1 = shape === "tall" ? 0.9 : 1;
  const yb = shape === "wide" ? 0.9 : 1;
  cx.save();
  cx.fillStyle = ink;
  cx.strokeStyle = ink;
  if (layer === "behind") {
    switch (side) {
      case "bolts":
        cx.beginPath();
        cx.roundRect(x0 - 0.1, 0.42, 0.14, 0.18, 0.04);
        cx.roundRect(x1 - 0.04, 0.42, 0.14, 0.18, 0.04);
        cx.fill();
        break;
      case "feelers": {
        const b = 0.06 * w(3);
        cx.beginPath();
        cx.moveTo(x0 + 0.04, 0.4);
        cx.quadraticCurveTo(x0 - 0.12, 0.3, x0 - 0.16, 0.12 - b);
        cx.moveTo(x1 - 0.04, 0.4);
        cx.quadraticCurveTo(x1 + 0.12, 0.3, x1 + 0.16, 0.12 - b);
        cx.stroke();
        cx.beginPath();
        cx.arc(x0 - 0.16, 0.1 - b, 0.055, 0, TAU);
        cx.arc(x1 + 0.16, 0.1 - b, 0.055, 0, TAU);
        cx.fill();
        break;
      }
      case "feet":
        cx.beginPath();
        cx.roundRect(0.2, yb - 0.08, 0.2, 0.18 - 0.05 * Math.abs(w(4)), 0.06);
        cx.roundRect(0.6, yb - 0.08, 0.2, 0.18 - 0.05 * Math.abs(w(4) * -1), 0.06);
        cx.fill();
        break;
      case "wings": {
        const f = 0.4 * w(4);
        for (const [x, d] of [[x0 + 0.04, -1], [x1 - 0.04, 1]] as const) {
          cx.save();
          cx.translate(x, 0.55);
          cx.rotate(d * (0.2 + f));
          cx.beginPath();
          cx.moveTo(0, -0.1);
          cx.quadraticCurveTo(d * 0.28, -0.2, d * 0.24, 0.08);
          cx.quadraticCurveTo(d * 0.12, 0.06, 0, 0.1);
          cx.closePath();
          cx.fill();
          cx.restore();
        }
        break;
      }
    }
  } else {
    switch (side) {
      case "phones":
        cx.lineWidth = Math.max(line, 0.07);
        cx.beginPath();
        cx.arc(0.5, 0.5, 0.58, Math.PI * 1.12, Math.PI * 1.88);
        cx.stroke();
        cx.beginPath();
        cx.roundRect(x0 - 0.1, 0.34 - 0.03 * w(4), 0.18, 0.32, 0.08);
        cx.roundRect(x1 - 0.08, 0.34 + 0.03 * w(4), 0.18, 0.32, 0.08);
        cx.fill();
        break;
      case "bow": {
        const k = 1 + 0.2 * w(4);
        cx.save();
        cx.translate(0.5, yb - 0.02);
        cx.scale(k, 1);
        cx.beginPath();
        cx.moveTo(0, 0);
        cx.lineTo(-0.16, -0.08);
        cx.lineTo(-0.16, 0.08);
        cx.closePath();
        cx.moveTo(0, 0);
        cx.lineTo(0.16, -0.08);
        cx.lineTo(0.16, 0.08);
        cx.closePath();
        cx.fill();
        cx.stroke();
        cx.restore();
        break;
      }
      case "scarf":
        cx.beginPath();
        cx.roundRect(x0 - 0.02, yb - 0.2, x1 - x0 + 0.04, 0.14, 0.07);
        cx.fill();
        cx.save();
        cx.translate(x1 - 0.28, yb - 0.1);
        cx.rotate(0.25 + 0.3 * w(3));
        cx.beginPath();
        cx.roundRect(0, 0, 0.12, 0.24, 0.05);
        cx.fill();
        cx.restore();
        break;
    }
  }
  cx.restore();
}

function drawSkin(cx: CanvasRenderingContext2D, skin: Skin, ink: string) {
  if (skin === "none") return;
  cx.save();
  cx.fillStyle = ink;
  cx.globalAlpha = 0.16;
  switch (skin) {
    case "cap":
      cx.beginPath();
      cx.moveTo(0, 0);
      cx.lineTo(1, 0);
      cx.lineTo(1, 0.24);
      cx.quadraticCurveTo(0.75, 0.34, 0.5, 0.26);
      cx.quadraticCurveTo(0.25, 0.34, 0, 0.24);
      cx.closePath();
      cx.fill();
      break;
    case "chin":
      cx.fillRect(0, 0.76, 1, 0.3);
      break;
    case "split":
      cx.beginPath();
      cx.moveTo(1, 0);
      cx.lineTo(1, 1.1);
      cx.lineTo(0, 1.1);
      cx.closePath();
      cx.fill();
      break;
    case "cheeks":
      cx.globalAlpha = 0.28;
      cx.beginPath();
      cx.arc(0.2, 0.68, 0.09, 0, TAU);
      cx.arc(0.8, 0.68, 0.09, 0, TAU);
      cx.fill();
      break;
    case "freckles":
      cx.globalAlpha = 0.45;
      for (const [x, y] of [[0.16, 0.64], [0.24, 0.7], [0.2, 0.76], [0.84, 0.64], [0.76, 0.7], [0.8, 0.76]] as const) {
        cx.beginPath();
        cx.arc(x, y, 0.028, 0, TAU);
        cx.fill();
      }
      break;
    case "stripe":
      cx.fillRect(0, 0.72, 1, 0.08);
      cx.fillRect(0, 0.86, 1, 0.08);
      break;
    case "corner":
      cx.beginPath();
      cx.arc(0, 0, 0.5, 0, TAU);
      cx.fill();
      break;
  }
  cx.restore();
}

function drawEyes(cx: CanvasRenderingContext2D, eyes: Eyes, mood: Mood, ink: string, move: Move, p: number | null) {
  const cy = eyes === "high" ? 0.42 : eyes === "low" ? 0.6 : 0.5;
  const gap = eyes === "apart" ? 0.26 : eyes === "close" ? 0.06 : 0.12;
  let ew = eyes === "dot" ? 0.15 : eyes === "wide" ? 0.2 : 0.12;
  let eh = eyes === "dot" ? 0.15 : eyes === "wide" ? 0.12 : 0.22;
  cx.save();
  cx.fillStyle = ink;
  let dx = mood === "working" ? 0.08 : 0;
  let y = cy;
  if (mood === "offline") {
    eh = 0.05;
    y += 0.06;
    ew = Math.max(ew, 0.12);
  } else if (mood === "parked") eh = Math.min(eh, 0.1);
  if (p !== null && move === "blink" && p > 0.3 && p < 0.55) eh = 0.04;
  if (p !== null && move === "look") dx += 0.16 * Math.sin(TAU * p);
  for (const k of [-1, 1]) {
    const x = 0.5 + dx + k * (gap / 2 + ew / 2);
    cx.beginPath();
    cx.roundRect(x - ew / 2, y - eh / 2, ew, eh, Math.min(ew, eh) / 2);
    cx.fill();
  }
  cx.restore();
}
