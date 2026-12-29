import { CardHead } from "../../components/base/CardHead";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  icon: { type: "select", default: "tasks", options: ["now", "tasks", "reminders", "memory", "contacts", "grants", "streams", "journal", "bridges"] },
  title: { type: "text", default: "任务" },
  count: { type: "text", default: "3" },
  more: { type: "text", default: "" },
});

export default definePage({
  title: "CardHead",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [360, 90], ...params.frame((p) => <Stage card><CardHead icon={p.icon as any} title={p.title} count={p.count} more={p.more || undefined} /></Stage>) },
    {
      id: "parts",
      title: "With and without parts",
      titleZh: "有无图标、计数和更多",
      category: "state",
      size: [360, 180],
      render: () => (
        <Stage card gap={16}>
          <CardHead title="刚才" />
          <CardHead icon="reminders" title="提醒" count={4} />
          <CardHead icon="journal" title="日志" count="128" more="全部" />
        </Stage>
      ),
    },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [280, 90], render: () => <Stage card><CardHead icon="contacts" title="代表你和别人的 agent 打交道的往来" count="1,204" more="全部" /></Stage> },
  ],
});
