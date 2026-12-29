// The one thin bar every plugin measures with: a turn budget in a list row, a
// held call's time left, how long a turn took. 4pt high, round ends; the tone
// is the status palette, never a new colour. Without a track it is a length
// (compare rows), with one it is a share (how full).
import { token, View } from "nsh";

export type MeterTone = "plain" | "muted" | "live" | "wait" | "failed";

const fill = (t: MeterTone) =>
  t === "live" ? token("live") : t === "wait" ? token("wait-mark") : t === "failed" ? token("destructive") : t === "muted" ? token("muted-foreground") : token("foreground-secondary");

export function Meter(props: { value: number; width?: number; tone?: MeterTone; track?: boolean; label?: string }) {
  const w = () => props.width ?? 40;
  const v = () => Math.max(0, Math.min(1, props.value));
  return (
    <View
      accessibilityLabel={props.label}
      role={props.label ? "progressbar" : undefined}
      accessibilityValue={props.label ? { min: 0, max: 100, now: Math.round(v() * 100) } : undefined}
      style={{ width: w(), maxWidth: "100%", height: 4, borderRadius: 2, backgroundColor: props.track === false ? "transparent" : token("border") }}
    >
      <View style={{ width: Math.max(3, w() * v()), height: 4, borderRadius: 2, backgroundColor: fill(props.tone ?? "plain") }} />
    </View>
  );
}
