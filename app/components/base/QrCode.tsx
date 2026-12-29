// A QR code to scan with a phone. Dark on white in both modes, with the quiet
// edge a camera needs, so it is the one thing here that keeps its own colours.
import { Canvas, View } from "nsh";

import { qrCode } from "../../data/qr";

export function QrCode(props: { text: string; label: string; size?: number }) {
  const s = () => props.size ?? 176;
  const code = () => qrCode(props.text);
  return (
    <View style={{ padding: 12, borderRadius: 8, backgroundColor: "#FFFFFF", alignSelf: "flex-start" }}>
      <Canvas
        accessibilityLabel={props.label}
        style={{ width: s(), height: s() }}
        draw={(cx) => {
          const q = code();
          if (!q) return;
          const m = s() / q.length;
          cx.fillStyle = "#000000";
          q.forEach((row, y) => {
            // Runs of dark ones as one bar: no hairlines between modules.
            for (let x = 0; x < row.length; x++) {
              if (!row[x]) continue;
              let to = x;
              while (row[to + 1]) to++;
              cx.fillRect(x * m, y * m, (to - x + 1) * m, m + 0.3);
              x = to;
            }
          });
        }}
      />
    </View>
  );
}
