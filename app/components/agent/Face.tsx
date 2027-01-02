// The agent's face: the one decoration, and it always means something. Who it
// is: its tone and its look (`Look`: an outline, parts on top, at the sides or
// under it, something on its fill, the shape and place of its eyes), kept
// whatever it is doing and grey when its host is offline, and a move of its own
// played once when the pointer comes over it (still when less motion is asked
// for). What it is doing: eyes when idle or thinking (that it is answering is
// said by the typing dots in the chat, not on the face), turned aside while a
// tool runs, closed when its host is offline, half shut when parked; a badge
// when something waits on you, and a numbered chip on a worker it runs. A new
// state is a new part, never a new picture.
//
// It takes the room of its size alone: its parts reach out of it, over what is
// around, and take no touches there.
import { Canvas, reduceMotion, signal, Text, token, View } from "nsh";

import { toneFace, toneFill, type Look, type Mood, type Tone } from "../theme";
import { drawFace, MOVE_MS, REACH } from "./face-draw";

export function moodLabel(m: Mood) {
  return { idle: "空闲", thinking: "在想", working: "在用工具", offline: "离线", parked: "已暂停" }[m];
}

export function Face(props: {
  tone: Tone;
  look?: Look;
  mood: Mood;
  size?: number;
  badge?: boolean;
  worker?: number;
  /** For previews: drawn this far into its move, in milliseconds, and still. */
  at?: number;
}) {
  const s = () => props.size ?? 32;
  const off = () => props.mood === "offline";
  const started = signal<number | null>(null);
  const now = signal(0);
  let frame: number | undefined;
  const tick = () => {
    const t = Date.now();
    now.set(t);
    const st = started();
    if (st !== null && t - st < MOVE_MS) frame = requestAnimationFrame(tick);
    else {
      frame = undefined;
      started.set(null);
    }
  };
  const enter = () => {
    if (reduceMotion() || !props.look?.move || frame !== undefined) return;
    started.set(Date.now());
    tick();
  };
  const phase = () => {
    if (props.at !== undefined) return Math.min(1, props.at / MOVE_MS);
    const st = started();
    return st === null ? null : Math.min(1, (now() - st) / MOVE_MS);
  };
  return (
    <View accessibilityLabel={moodLabel(props.mood)} onMouseEnter={enter} style={{ width: s(), height: s() }}>
      <Canvas
        accessible={false}
        style={{ position: "absolute", left: -s() * REACH.x, top: -s() * REACH.top, width: s() * (1 + 2 * REACH.x), height: s() * (1 + REACH.top + REACH.bottom), pointerEvents: "none" }}
        draw={(cx) => {
          cx.save();
          cx.translate(s() * REACH.x, s() * REACH.top);
          cx.scale(s(), s());
          drawFace(cx, props.look ?? {}, props.mood, toneFill(off() ? "off" : props.tone), toneFace(off() ? "off" : props.tone), s(), phase());
          cx.restore();
        }}
      />
      <If when={props.worker}>
        <View
          class="items-center justify-center"
          style={{ position: "absolute", right: -s() * 0.18, bottom: -s() * 0.18, minWidth: Math.max(12, s() * 0.5), height: Math.max(12, s() * 0.5), borderRadius: s(), backgroundColor: token("card"), borderWidth: 1, borderColor: token("border") }}
        >
          <Text style={{ fontFamily: token("font-mono"), fontSize: Math.max(8, s() * 0.32), lineHeight: Math.max(10, s() * 0.4), color: token("foreground-secondary"), fontWeight: "600" }}>{props.worker}</Text>
        </View>
      </If>
      <If when={props.badge}>
        <View style={{ position: "absolute", right: -s() * 0.08, top: -s() * 0.08, width: s() * 0.34, height: s() * 0.34, borderRadius: s(), backgroundColor: token("wait-mark"), borderWidth: Math.max(1.5, s() * 0.06), borderColor: token("card") }} />
      </If>
    </View>
  );
}
