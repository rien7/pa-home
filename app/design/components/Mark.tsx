import { Mark } from "../../components/agent/Mark";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  name: { type: "text", default: "林" },
  agent: { type: "boolean", default: false },
  size: { type: "number", default: 28, min: 16, max: 64 },
});

export default definePage({
  title: "Mark",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [200, 100], ...params.frame((p) => <Stage row card><Mark name={p.name} agent={p.agent} size={p.size} /></Stage>) },
    {
      id: "kinds",
      title: "Person and their agent",
      titleZh: "本人和对方的 agent",
      category: "state",
      size: [320, 100],
      render: () => (
        <Stage row card gap={16}>
          <Mark name="林夏" />
          <Mark name="林夏的助理" agent />
          <Mark name="Ada" size={40} />
          <Mark name="Ada" agent size={40} />
        </Stage>
      ),
    },
  ],
});
