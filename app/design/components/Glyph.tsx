import { Glyph } from "../../components/status/Glyph";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  status: { type: "select", default: "live", options: ["live", "waiting", "planned", "done", "failed", "held"] },
  size: { type: "number", default: 12, min: 8, max: 32 },
});
const all = ["live", "waiting", "planned", "done", "failed", "held"] as const;

export default definePage({
  title: "Glyph",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [200, 100], ...params.frame((p) => <Stage row><Glyph status={p.status as any} size={p.size} /></Stage>) },
    {
      id: "all",
      title: "Every status at 10, 12, 16",
      titleZh: "全部状态：10、12、16",
      category: "state",
      size: [320, 160],
      render: () => (
        <Stage gap={16}>
          <Each of={[10, 12, 16]}>{(s) => <Stage row gap={20}><Each of={[...all]}>{(st) => <Glyph status={st()} size={s()} />}</Each></Stage>}</Each>
        </Stage>
      ),
    },
  ],
});
