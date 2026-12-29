import { Steps } from "../../components/status/Steps";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  n: { type: "number", default: 5, min: 1, max: 12 },
  done: { type: "number", default: 2, min: 0, max: 12 },
  status: { type: "select", default: "live", options: ["live", "waiting", "planned", "done", "failed", "held"] },
  width: { type: "number", default: 56, min: 32, max: 200 },
});

export default definePage({
  title: "Steps",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [240, 80], ...params.frame((p) => <Stage row card><Steps n={p.n} done={p.done} status={p.status as any} width={p.width} /></Stage>) },
    {
      id: "states",
      title: "Running, waiting, done",
      titleZh: "进行中、等你、做完",
      category: "state",
      size: [240, 140],
      render: () => (
        <Stage card>
          <Steps n={5} done={2} status="live" />
          <Steps n={5} done={3} status="waiting" />
          <Steps n={5} done={5} status="done" />
          <Steps n={5} done={0} status="planned" />
        </Stage>
      ),
    },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [240, 80], render: () => <Stage card><Steps n={24} done={11} status="live" width={120} /></Stage> },
  ],
});
