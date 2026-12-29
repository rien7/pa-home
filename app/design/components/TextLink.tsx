import { TextLink } from "../../components/base/TextLink";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  label: { type: "text", default: "全部" },
  tone: { type: "select", default: "plain", options: ["plain", "strong", "danger"] },
});

export default definePage({
  title: "TextLink",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [240, 90], ...params.frame((p) => <Stage row card><TextLink label={p.label} tone={p.tone as any} /></Stage>) },
    {
      id: "tones",
      title: "Tones",
      titleZh: "三种语气",
      category: "style",
      size: [360, 90],
      render: () => (
        <Stage row card gap={20}>
          <TextLink label="还有 4 件" />
          <TextLink tone="strong" label="改时间" />
          <TextLink tone="danger" label="停止" />
        </Stage>
      ),
    },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [200, 90], render: () => <Stage row card><TextLink tone="strong" label="改成只在工作日提醒我" /></Stage> },
  ],
});
