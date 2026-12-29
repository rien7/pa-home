import { DayStrip, type DayMark } from "../../components/status/DayStrip";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const marks: DayMark[] = [
  { at: "08:10", status: "done" },
  { at: "09:30", status: "done" },
  { at: "11:40", status: "live" },
  { at: "13:05", status: "failed" },
  { at: "14:20", status: "waiting" },
  { at: "18:00", status: "planned" },
  { at: "21:30", status: "planned" },
];
const params = defineParams({
  now: { type: "text", default: "14:30" },
  since: { type: "text", default: "" },
  labels: { type: "boolean", default: true },
});

export default definePage({
  title: "DayStrip",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [480, 100], ...params.frame((p) => <Stage card><DayStrip marks={marks} now={p.now} since={p.since || undefined} labels={p.labels} /></Stage>) },
    { id: "offline", title: "Offline since", titleZh: "从某时起离线", category: "state", size: [480, 100], render: () => <Stage card><DayStrip marks={marks.slice(0, 4)} now="14:30" since="13:10" /></Stage> },
    { id: "empty", title: "Nothing today", titleZh: "今天什么都没有", category: "state", size: [480, 100], render: () => <Stage card><DayStrip marks={[]} now="07:15" /></Stage> },
    {
      id: "worst-case",
      title: "Worst case",
      titleZh: "极端内容",
      category: "content",
      size: [320, 100],
      render: () => <Stage card><DayStrip marks={Array.from({ length: 40 }, (_, i) => ({ at: `${String(6 + Math.floor(i / 2.4)).padStart(2, "0")}:${String((i * 17) % 60).padStart(2, "0")}`, status: (["done", "failed", "done", "live"] as const)[i % 4] }))} now="22:40" /></Stage>,
    },
  ],
});
