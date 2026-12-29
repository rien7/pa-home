import { Meter } from "../../components/status/Meter";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  value: { type: "number", default: 0.6, min: 0, max: 1, step: 0.05 },
  width: { type: "number", default: 40, min: 24, max: 240 },
  tone: { type: "select", default: "plain", options: ["plain", "muted", "live", "wait", "failed"] },
  track: { type: "boolean", default: true },
  label: { type: "text", default: "剩 60%" },
});
const tones = ["plain", "muted", "live", "wait", "failed"] as const;

export default definePage({
  title: "Meter",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [240, 80], ...params.frame((p) => <Stage row card><Meter value={p.value} width={p.width} tone={p.tone as any} track={p.track} label={p.label || undefined} /></Stage>) },
    {
      id: "tones",
      title: "Tones: a share (track) and a length (no track)",
      titleZh: "语气：占比（有底）和长度（无底）",
      category: "style",
      size: [320, 200],
      render: () => (
        <Stage card>
          <Each of={[...tones]}>{(t, i) => <Stage row gap={24}><Meter value={0.2 + i() * 0.18} width={96} tone={t()} /><Meter value={0.2 + i() * 0.18} width={96} tone={t()} track={false} /></Stage>}</Each>
        </Stage>
      ),
    },
    {
      id: "lead",
      title: "A length with a lead: waited, then worked",
      titleZh: "长度带前段：先等，再做",
      category: "style",
      size: [320, 120],
      render: () => (
        <Stage card>
          <Meter value={1} width={240} tone="muted" track={false} lead={0.12} />
          <Meter value={0.5} width={240} tone="muted" track={false} lead={0.7} />
          <Meter value={0.3} width={240} tone="failed" track={false} lead={1} />
        </Stage>
      ),
    },
    {
      id: "ends",
      title: "Empty, full, over",
      titleZh: "空、满、超出",
      category: "state",
      size: [240, 120],
      render: () => (
        <Stage card>
          <Meter value={0} width={96} />
          <Meter value={1} width={96} tone="wait" />
          <Meter value={1.6} width={96} tone="wait" />
        </Stage>
      ),
    },
  ],
});
