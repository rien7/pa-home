import { Expiry } from "../../components/status/Expiry";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  left: { type: "number", default: 0.6, min: 0, max: 1, step: 0.05 },
  until: { type: "text", default: "16:00" },
  width: { type: "number", default: 96, min: 64, max: 200 },
});

export default definePage({
  title: "Expiry",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [240, 90], ...params.frame((p) => <Stage row card><Expiry left={p.left} until={p.until} width={p.width} /></Stage>) },
    {
      id: "states",
      title: "Plenty, last fifth, lapsed",
      titleZh: "还早、最后五分之一、到期",
      category: "state",
      size: [400, 90],
      render: () => (
        <Stage row card gap={24}>
          <Expiry left={0.8} until="明天 09:00" />
          <Expiry left={0.12} until="14:30" />
          <Expiry left={0} until="14:20" />
        </Stage>
      ),
    },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [240, 90], render: () => <Stage row card><Expiry left={0.5} until="12 月 31 日 23:59" /></Stage> },
  ],
});
