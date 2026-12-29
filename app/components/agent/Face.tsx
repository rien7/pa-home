// The agent's face: the one decoration, and it always means something. Its
// expression is the agent's activity — eyes when idle, three dots while it
// thinks, eyes turned aside while a tool runs, closed when its host is offline,
// half shut when parked — a badge when something waits on you, and a numbered
// chip on a worker it runs. A new state is a new part, never a new picture.
import { Text, token, View } from "nsh";

import { toneFace, toneFill, type Mood, type Tone } from "../theme";

export function moodLabel(m: Mood) {
  return { idle: "空闲", thinking: "在想", working: "在用工具", offline: "离线", parked: "已暂停" }[m];
}

export function Face(props: { tone: Tone; mood: Mood; size?: number; badge?: boolean; worker?: number }) {
  const s = () => props.size ?? 32;
  const fill = () => toneFill(props.mood === "offline" ? "off" : props.tone);
  const eye = () => toneFace(props.mood === "offline" ? "off" : props.tone);
  const eyeW = () => Math.max(2, Math.round(s() * 0.12));
  const eyeH = () => (props.mood === "offline" ? Math.max(1.5, s() * 0.05) : props.mood === "parked" ? s() * 0.1 : s() * 0.22);
  const shift = () => (props.mood === "working" ? s() * 0.08 : 0);
  return (
    <View accessibilityLabel={moodLabel(props.mood)} style={{ width: s(), height: s() }}>
      <View class="items-center justify-center" style={{ width: s(), height: s(), borderRadius: s() * 0.34, backgroundColor: fill() }}>
        <If
          when={props.mood === "thinking"}
          else={
            <View class="flex-row items-center" style={{ gap: s() * 0.12, transform: [{ translateX: shift() }], marginTop: props.mood === "offline" ? s() * 0.06 : 0 }}>
              <View style={{ width: eyeW(), height: eyeH(), borderRadius: eyeW(), backgroundColor: eye() }} />
              <View style={{ width: eyeW(), height: eyeH(), borderRadius: eyeW(), backgroundColor: eye() }} />
            </View>
          }
        >
          <View class="flex-row items-center" style={{ gap: s() * 0.07 }}>
            <Each of={[0, 1, 2]}>
              {(i) => <View class="animate-pulse" style={{ width: s() * 0.1, height: s() * 0.1, borderRadius: s(), backgroundColor: eye(), opacity: 0.5 + i() * 0.25 }} />}
            </Each>
          </View>
        </If>
      </View>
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
