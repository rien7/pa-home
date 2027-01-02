import { AgentBrief } from "../../components/agent/AgentBrief";
import { Card } from "../../components/base/Card";
import { type DayMark } from "../../components/status/DayStrip";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const marks: DayMark[] = [
  { at: "09:12", status: "done" },
  { at: "13:50", status: "waiting" },
  { at: "15:00", status: "planned" },
];
const params = defineParams({
  name: { type: "text", default: "工作 PA" },
  tone: { type: "select", default: "blue", options: ["green", "blue", "violet", "teal", "rose"] },
  mood: { type: "select", default: "working", options: ["idle", "thinking", "working", "offline", "parked"] },
  status: { type: "text", default: "正在回复 飞书 · Ann" },
  waiting: { type: "number", default: 0, min: 0, max: 20 },
  first: { type: "boolean", default: true },
});

export default definePage({
  title: "AgentBrief",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [390, 140], ...params.frame((p) => <Stage><Card pad={12}><AgentBrief {...(p as any)} call={{ tool: "read_mail", title: "读取第 15 封", since: "8s" }} marks={marks} now="14:20" since="07:40" /></Card></Stage>) },
    {
      id: "list",
      title: "A phone's list",
      titleZh: "手机上的一列",
      category: "usage",
      size: [390, 220],
      render: () => (
        <Stage>
          <Card pad={12} gap={10}>
            <AgentBrief first name="工作 PA" tone="blue" mood="working" status="正在回复 飞书 · Ann" waiting={3} call={{ tool: "read_mail", title: "读取第 15 封", since: "8s" }} marks={marks} now="14:20" since="07:40" />
            <AgentBrief name="生活 PA" tone="green" mood="offline" status="25 分钟前离线" marks={marks.slice(0, 1)} now="14:20" since="07:40" />
          </Card>
        </Stage>
      ),
    },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [320, 160], render: () => <Stage><Card pad={12}><AgentBrief first name="家里所有设备和账单的管家 PA" tone="violet" mood="working" status="正在回复 Telegram · 房东的助手：问下季度房租" call={{ tool: "files.read_many_documents", title: "读取全部合同和补充协议", since: "1 分 40 秒" }} marks={marks} now="14:20" /></Card></Stage> },
  ],
});
