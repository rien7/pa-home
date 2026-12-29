import { Budget } from "../../components/status/Budget";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  used: { type: "number", default: 22, min: 0, max: 60 },
  limit: { type: "number", default: 60, min: 1, max: 120 },
  notice: { type: "number", default: 30, min: 0, max: 120 },
  labels: { type: "boolean", default: true },
});

export default definePage({
  title: "Budget",
  frames: [
    { id: "default", title: "Default (cells)", titleZh: "默认（格子）", category: "state", size: [640, 110], ...params.frame((p) => <Stage card><Budget used={p.used} limit={p.limit} notice={p.notice} labels={p.labels} /></Stage>) },
    { id: "full", title: "Used up: parked", titleZh: "用完：已暂停", category: "state", size: [640, 110], render: () => <Stage card><Budget used={60} limit={60} notice={30} /></Stage> },
    { id: "narrow", title: "Below 480pt: one bar", titleZh: "窄于 480pt：一根条", category: "state", size: [360, 110], render: () => <Stage card><Budget used={40} limit={60} notice={30} /></Stage> },
    { id: "worst-case", title: "Worst case: many turns", titleZh: "极端内容：很多轮", category: "content", size: [640, 110], render: () => <Stage card><Budget used={180} limit={240} notice={200} /></Stage> },
  ],
});
