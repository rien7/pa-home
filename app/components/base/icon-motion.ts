// How Kubai Line's icons move when the pointer comes over them, as kubai-icons
// (0.40.0, MIT) has it in Rust: each effect puts some layers somewhere at a
// moment, and the canvas draws the layers there. Only the effects the app's
// icons have are here; times are milliseconds.

/** A path of a layer: stroked (`s`), filled (`f`), its width `a·w + b` for the
 * icon's width `w`, the layers whose drawing on draws it on, and the layer
 * whose stretching bends its points (`bend`). */
export type Part = { d: string; s?: 1; f?: 1; w?: [number, number]; dash?: [string[], number]; bend?: string };
export type Layer = { l: string; kids: (Layer | Part)[] };
type Track = number | number[];
export type Effect = {
  t: "bounce" | "wiggle" | "rotate" | "draw" | "variable" | "keys";
  on?: string | (string | string[])[];
  by?: boolean;
  o?: number[];
  stagger?: number;
  delay?: number;
  ms?: number;
  x?: Track;
  y?: Track;
  r?: Track;
  s?: Track;
  sx?: Track;
  sy?: Track;
  gx?: Track;
  gy?: Track;
  a?: Track;
  amp?: number;
  deg?: number;
  dip?: number;
  dir?: string;
  hz?: number;
  step?: number;
  mode?: string;
  ghost?: boolean;
};
export type KubaiIcon = { svg: Layer; fx: Effect[]; ghost: string[] };

/** Where one layer is, turned and scaled about its origin. */
export type Pose = {
  x: number;
  y: number;
  rotate: number;
  scale: number;
  scaleX: number;
  scaleY: number;
  /** Scales the path's points instead, so the stroke keeps its width. */
  bendX: number;
  bendY: number;
  alpha?: number;
  /** How much of the stroke is drawn, from 0 to 1. */
  drawn?: number;
  origin: [number, number];
};
export type Poses = Map<string, Pose>;

const pose = (): Pose => ({ x: 0, y: 0, rotate: 0, scale: 1, scaleX: 1, scaleY: 1, bendX: 1, bendY: 1, origin: [12, 12] });
const least = (a?: number, b?: number) => (a !== undefined && b !== undefined ? Math.min(a, b) : (a ?? b));
const compose = (p: Pose, o: Pose, origin?: number[]) => {
  p.x += o.x;
  p.y += o.y;
  p.rotate += o.rotate;
  p.scale *= o.scale;
  p.scaleX *= o.scaleX;
  p.scaleY *= o.scaleY;
  p.bendX *= o.bendX;
  p.bendY *= o.bendY;
  p.alpha = p.alpha !== undefined && o.alpha !== undefined ? p.alpha * o.alpha : (p.alpha ?? o.alpha);
  p.drawn = least(p.drawn, o.drawn);
  if (origin) p.origin = [origin[0]!, origin[1]!];
};
/** It is somewhere else than at rest: drawn turned, moved or scaled. */
export const moves = (p: Pose) => p.x !== 0 || p.y !== 0 || p.rotate !== 0 || p.scale * p.scaleX !== 1 || p.scale * p.scaleY !== 1;

const TAU = 2 * Math.PI;
const unit = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - (1 - unit(x)) ** 3;
const smooth = (x: number) => {
  const u = unit(x);
  return u < 0.5 ? 4 * u * u * u : 1 - (2 - 2 * u) ** 3 / 2;
};
/** A spring struck at rest, scaled so that its first peak is 1. */
const kick = (t: number, hz: number, damping: number) => {
  if (t <= 0) return 0;
  const omega = TAU * hz;
  const damped = omega * Math.sqrt(1 - damping * damping);
  const swing = (t: number) => Math.exp(-damping * omega * t) * Math.sin(damped * t);
  return swing(t) / swing(Math.atan(damped / (damping * omega)) / damped);
};
/** What is left of a displacement of 1 after a spring is let go. */
const release = (t: number, hz: number, damping: number) => {
  if (t <= 0) return 1;
  const omega = TAU * hz;
  const damped = omega * Math.sqrt(1 - damping * damping);
  return Math.exp(-damping * omega * t) * (Math.cos(damped * t) + ((damping * omega) / damped) * Math.sin(damped * t));
};
/** `u` of the way from `rest` through `keys`; stretches that go the same way are one movement. */
const along = (rest: number, keys: number[], u: number) => {
  const point = (i: number) => (i === 0 ? rest : keys[i - 1]!);
  const count = keys.length;
  const position = Math.min(Math.max(u * count, 0), count - 1e-9);
  let start = Math.floor(position);
  let end = start + 1;
  const way = point(end) - point(start);
  while (start > 0 && (point(start) - point(start - 1)) * way > 0) start--;
  while (end < count && (point(end + 1) - point(end)) * way > 0) end++;
  const done = count === 1 ? u : (position - start) / (end - start);
  return point(start) + (point(end) - point(start)) * (start === 0 ? easeOut(done) : smooth(done));
};
const values = (t?: Track) => (t === undefined ? [] : Array.isArray(t) ? t : [t]);

/** The layers each part of the effect moves, a group for each that moves on its own. */
const groups = (e: Effect): string[][] => {
  if (e.on === undefined) return [["all"]];
  if (typeof e.on === "string") return [[e.on]];
  const gs = e.on.map((g) => (typeof g === "string" ? [g] : g));
  return e.by || e.t === "draw" || e.t === "variable" || !gs.length ? gs : [gs.flat()];
};
const loops = (e: Effect) => e.t === "variable";
const keysSpan = (e: Effect) => e.ms ?? 190 + 150 * (Math.max(1, ...[e.x, e.y, e.r, e.s, e.sx, e.sy, e.gx, e.gy, e.a].map((t) => values(t).length)) - 1);
const longTurn = (e: Effect) => Math.abs(e.deg ?? 360) >= 180;
const span = (e: Effect) => {
  const count = groups(e).length;
  const staggered = (d: number) => (e.by ? (count - 1) * (e.stagger ?? d) : 0);
  switch (e.t) {
    case "bounce":
      return 720 + staggered(90);
    case "wiggle":
      return 1000 + (e.delay ?? 0);
    case "rotate":
      return longTurn(e) ? 1050 : 820;
    case "draw":
      return 420 + (count - 1) * (e.stagger ?? 150);
    case "variable":
      return 580 + count * (e.step ?? 160);
    case "keys":
      return keysSpan(e) + (e.by && e.ms === undefined ? 490 : 420);
  }
};
const lit = (e: Effect, t0: number, index: number) => {
  const step = e.step ?? 160;
  const all = span(e);
  const t = t0 % all;
  if (t < 120) return 1 - (0.75 * t) / 120;
  const on = t - 120 - index * step;
  let l = unit(on / 120);
  if (e.mode === "iterative") {
    if (on >= step * 1.5) l = 1 - unit((on - step * 1.5) / 120);
    l = Math.max(l, unit((t - all + 140) / 120));
  }
  return 0.25 + 0.75 * l;
};
const TRACKS = [
  ["x", "x"],
  ["y", "y"],
  ["r", "rotate"],
  ["s", "scale"],
  ["sx", "scaleX"],
  ["sy", "scaleY"],
  ["gx", "bendX"],
  ["gy", "bendY"],
] as const;
const poseOf = (e: Effect, t: number, index: number): Pose => {
  const p = pose();
  const late = (d: number) => (e.by ? index * (e.stagger ?? d) : 0);
  switch (e.t) {
    case "bounce": {
      const u = (t - late(90)) / 1000;
      let lift = kick(u - 0.07, 1.9, 0.45);
      if (e.dir !== "down") lift = -Math.max(lift, -0.35);
      const crouch = u > 0 && u < 0.07 ? Math.sin((Math.PI * u) / 0.07) : 0;
      p.y = (e.amp ?? 1.6) * lift;
      p.scaleY = 1 - 0.07 * crouch + 0.03 * Math.max(kick(u - 0.07, 3.8, 0.5), -0.6);
      p.scaleX = 1 + 0.04 * crouch;
      break;
    }
    case "wiggle": {
      const u = Math.max((t - (e.delay ?? 0)) / 1000, 0);
      p.rotate = (e.deg ?? 10) * Math.exp(-u * 3.6) * unit(u / 0.05) * Math.sin(TAU * (e.hz ?? 3) * u);
      break;
    }
    case "rotate": {
      const [hz, damping] = longTurn(e) ? [1.25, 0.62] : [1.9, 0.5];
      p.rotate = (e.deg ?? 360) * (1 - release(t / 1000, hz, damping));
      p.scale = 1 - (e.dip ?? 0) * unit(t / 50) * unit((span(e) - t) / 260);
      break;
    }
    case "draw":
      p.drawn = easeOut((t - index * (e.stagger ?? 150)) / 380);
      break;
    case "variable":
      p.alpha = lit(e, t, index);
      break;
    case "keys": {
      const at = t - late(70);
      const go = keysSpan(e);
      for (const [k, field] of TRACKS) {
        const track = values(e[k]);
        if (!track.length) continue;
        const rest = p[field];
        const last = track[track.length - 1]!;
        p[field] = at < go ? along(rest, track, at / go) : rest + (last - rest) * release((at - go) / 1000, 2.2, 0.55);
      }
      const a = values(e.a);
      if (a.length) {
        const rest = e.ghost ? 0 : 1;
        const last = a[a.length - 1]!;
        p.alpha = at < go ? along(rest, a, at / go) : last + (rest - last) * easeOut((at - go) / 252);
      }
      break;
    }
  }
  return p;
};

/** How long its motion takes, and whether it goes round while it is hovered. */
export const spanOf = (icon: KubaiIcon) => Math.max(0, ...icon.fx.map(span));
export const loopsOf = (icon: KubaiIcon) => icon.fx.some(loops);

const hideGhosts = (icon: KubaiIcon, layers: Poses) => {
  for (const g of icon.ghost) {
    const p = layers.get(g) ?? pose();
    p.alpha ??= 0;
    layers.set(g, p);
  }
  return layers;
};
/** Its layers at rest. */
export const rest = (icon: KubaiIcon): Poses => hideGhosts(icon, new Map());
/** Its layers `ms` into its motion; each effect runs on its own clock. */
export const poseAt = (icon: KubaiIcon, ms: number): Poses => {
  if (!loopsOf(icon) && ms >= spanOf(icon)) return rest(icon);
  const layers: Poses = new Map();
  for (const e of icon.fx) {
    const gs = groups(e);
    gs.forEach((group, index) => {
      const p = poseOf(e, ms, index);
      for (const l of group) {
        const at = layers.get(l) ?? pose();
        compose(at, p, e.o);
        layers.set(l, at);
      }
    });
  }
  return hideGhosts(icon, layers);
};

/**
 * The motion of one icon on screen: it plays once from the moment it is
 * hovered and is not cut short when it no longer is; one that goes round
 * repeats while it is, and stops at the end of a round.
 */
export class Player {
  private hovered = false;
  private started: number | null = null;
  private stop: number | null = null;
  constructor(private readonly icon: KubaiIcon) {}

  hover(hovered: boolean, now: number) {
    if (hovered === this.hovered) return;
    this.hovered = hovered;
    const running = this.position(now);
    const round = spanOf(this.icon);
    if (hovered && loopsOf(this.icon) && running !== null) this.stop = null;
    else if (hovered) [this.started, this.stop] = [now, null];
    else if (loopsOf(this.icon)) this.stop = running === null ? null : Math.ceil(Math.max(running, 1) / round) * round;
  }

  /** How far into its motion it is, or null at rest. */
  position(now: number): number | null {
    if (this.started === null) return null;
    const at = Math.max(now - this.started, 0);
    const round = spanOf(this.icon);
    const end = loopsOf(this.icon) ? this.stop : round;
    return round > 0 && (end === null || at < end) ? at : null;
  }
}

/** The points of `d` scaled about the layer's origin; an arc's radii scale with
 * it, and its sweep turns over when exactly one axis is mirrored. */
export const bend = (d: string, p: Pose): string => {
  const [sx, sy] = [p.bendX, p.bendY];
  if (sx === 1 && sy === 1) return d;
  let out = "";
  let command = "m";
  let index = 0;
  for (const token of d.match(/[A-Za-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []) {
    if (/[A-Za-z]/.test(token)) {
      command = token;
      index = 0;
      out += command;
      continue;
    }
    let v = Number(token);
    const arg = index % 7;
    const c = command.toLowerCase();
    const vertical = c === "h" ? false : c === "v" ? true : c === "a" ? arg === 6 : index % 2 === 1;
    if (c === "a" && arg < 5) {
      if (arg === 0) v *= Math.abs(sx);
      else if (arg === 1) v *= Math.abs(sy);
      else if (arg === 4 && sx * sy < 0) v = 1 - v;
    } else {
      const [scale, o] = vertical ? [sy, p.origin[1]] : [sx, p.origin[0]];
      const origin = command === command.toLowerCase() ? 0 : o;
      v = origin + (v - origin) * scale;
    }
    out += (index > 0 ? " " : "") + String(Math.round(v * 1000) / 1000);
    index++;
  }
  return out;
};
