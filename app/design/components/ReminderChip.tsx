import { ReminderChip } from "../../components/calendar/ReminderChip";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  at: { type: "text", default: "18:30" },
  title: { type: "text", default: "取干洗的衣服" },
  tone: { type: "select", default: "green", options: ["green", "blue", "violet", "teal", "rose"] },
  done: { type: "boolean", default: false },
  repeat: { type: "text", default: "" },
  project: { type: "text", default: "" },
});

export default definePage({
  title: "ReminderChip",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [200, 170], ...params.frame((p) => <Stage card><ReminderChip at={p.at} title={p.title} tone={p.tone as any} done={p.done} repeat={p.repeat || undefined} project={p.project || undefined} /></Stage>) },
    {
      id: "states",
      title: "Planned, repeating, done",
      titleZh: "待办、重复、已完成",
      category: "state",
      size: [200, 280],
      render: () => (
        <Stage card gap={8}>
          <ReminderChip at="09:00" title="周会：带上报价对比" tone="blue" />
          <ReminderChip at="19:00" title="健身" tone="green" repeat="每周三、六" project="「我」" />
          <ReminderChip at="12:00" title="交房租" tone="green" done repeat="每月 29 日" />
        </Stage>
      ),
    },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [160, 160], render: () => <Stage card><ReminderChip at="17:00" title="把年终总结交给 Ann，附上三家供应商的报价对比表" tone="blue" repeat="每个工作日，节假日顺延" project="「上半年办公用品和设备的供应商年审」" /></Stage> },
  ],
});
