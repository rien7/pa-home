import { Tag } from "../../components/base/Tag";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  text: { type: "text", default: "常用" },
  tone: { type: "select", default: "plain", options: ["plain", "live", "wait"] },
});

export default definePage({
  title: "Tag",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [240, 100], ...params.frame((p) => <Stage row card><Tag text={p.text} tone={p.tone as any} /></Stage>) },
    {
      id: "tones",
      title: "Tones",
      titleZh: "三种语气",
      category: "style",
      size: [360, 100],
      render: () => (
        <Stage row card gap={16}>
          <Tag text="常用" />
          <Tag text="进行中" tone="live" />
          <Tag text="等你" tone="wait" />
        </Stage>
      ),
    },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [240, 100], render: () => <Stage card><Tag text="只在工作日的 9:00–18:00 之间可以替我回复" tone="wait" /></Stage> },
  ],
});
