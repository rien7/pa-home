import { AgentRoster, type RosterAgent } from "../../components/agent/AgentRoster";
import { type DayMark } from "../../components/status/DayStrip";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

const m = (...at: [string, DayMark["status"]][]): DayMark[] => at.map(([a, s]) => ({ at: a, status: s }));
const agents: RosterAgent[] = [
  { id: "work", name: "工作 PA", group: "这台电脑", tone: "blue", mood: "working", status: "回复 飞书 · Ann：问报价进度", waiting: 3, marks: m(["09:12", "done"], ["13:50", "waiting"], ["15:00", "planned"]) },
  { id: "life", name: "生活 PA", group: "家里的 Mac mini", tone: "green", mood: "idle", status: "没在回复谁 · 后台 1 件事", waiting: 2, marks: m(["08:10", "failed"], ["12:00", "done"], ["18:30", "planned"]) },
  { id: "home", name: "家务 PA", group: "家里的 Mac mini", tone: "violet", mood: "parked", status: "空闲", marks: m(["07:20", "done"]) },
];

export default definePage({
  title: "AgentRoster",
  frames: [
    { id: "default", title: "Default: three agents", titleZh: "默认：三个 agent", category: "state", size: [1000, 240], render: () => <Stage><AgentRoster agents={agents} now="14:20" since="07:40" /></Stage> },
    { id: "offline", title: "One offline", titleZh: "一个离线", category: "state", size: [1000, 240], render: () => <Stage><AgentRoster agents={agents.map((a) => (a.id === "life" ? { ...a, mood: "offline", status: "家里的 Mac mini · 离线" } : a))} now="14:20" since="07:40" /></Stage> },
    { id: "narrow", title: "Below 900pt: no strips", titleZh: "窄于 900pt：不画时间条", category: "state", size: [600, 240], render: () => <Stage><AgentRoster agents={agents} now="14:20" since="07:40" /></Stage> },
    {
      id: "worst-case",
      title: "Worst case",
      titleZh: "极端内容",
      category: "content",
      size: [1000, 420],
      render: () => (
        <Stage>
          <AgentRoster
            agents={[...agents, ...["读书", "健身", "旅行", "理财"].map((n, i) => ({ id: `x${i}`, name: `${n}和${n}相关的一切 PA`, group: "云端", tone: (["green", "blue", "violet"] as const)[i % 3], mood: "idle" as const, status: "等你授权：读取邮箱里上个月「报销」标签下的全部邮件", waiting: i * 7, marks: [] }))]}
            now="14:20"
            since="07:40"
          />
        </Stage>
      ),
    },
  ],
});
