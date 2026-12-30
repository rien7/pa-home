import { Text, token, View } from "nsh";
import { AppShell, type ShellAgent, type ShellSection } from "../../components/shell/AppShell";
import { type } from "../../components/theme";
import { definePage } from "../seji";

const agents: ShellAgent[] = [
  { id: "life", name: "生活 PA", sub: "在订周五的晚饭", tone: "green", mood: "working" },
  { id: "work", name: "工作 PA", sub: "等你授权", tone: "blue", mood: "idle", badge: true },
  { id: "home", name: "家务 PA", sub: "空闲", tone: "violet", mood: "parked" },
];
const sections: ShellSection[] = [
  { id: "now", label: "现在", icon: "now", count: 2, urgent: true },
  { id: "streams", label: "对话", icon: "streams" },
  { id: "tasks", label: "任务", icon: "tasks", count: 4 },
  { id: "reminders", label: "提醒", icon: "reminders", count: 3 },
  { id: "memory", label: "记忆", icon: "memory", group: "它记着的" },
  { id: "contacts", label: "联系人", icon: "contacts", group: "它记着的" },
  { id: "grants", label: "授权", icon: "grants", group: "它记着的" },
  { id: "journal", label: "日志", icon: "journal", group: "回头看" },
  { id: "plugins", label: "插件", icon: "plugins", foot: true },
  { id: "settings", label: "设置", icon: "settings", foot: true },
];
const body = <View class="flex-1 p-8"><Text style={{ ...type.body, color: token("muted-foreground") }}>页面内容</Text></View>;
const many: ShellAgent[] = [...agents, ...["读书", "健身", "旅行", "理财"].map((n, i) => ({ id: `x${i}`, name: `${n} PA`, sub: "空闲", tone: (["green", "blue", "violet"] as const)[i % 3], mood: "idle" as const }))];

export default definePage({
  title: "AppShell",
  frames: [
    { id: "default", title: "Default (wide)", titleZh: "默认（宽）", category: "state", size: [1024, 640], render: () => <AppShell agents={agents} sections={sections} scope="all" section="now" footer="3 个 agent 在线">{body}</AppShell> },
    { id: "one-agent", title: "Scoped to one agent", titleZh: "只看一个 agent", category: "state", size: [1024, 640], render: () => <AppShell agents={agents} sections={sections} scope="work" section="tasks" footer="3 个 agent 在线">{body}</AppShell> },
    { id: "no-agents", title: "No agent yet", titleZh: "还没有 agent", category: "state", size: [1024, 640], render: () => <AppShell agents={[]} sections={sections} scope="all" section="now" footer="已连上 daemon" onAdd={() => {}}>{body}</AppShell> },
    { id: "narrow", title: "Narrow: top bar", titleZh: "窄屏：顶栏", category: "state", size: [390, 640], render: () => <AppShell agents={agents} sections={sections} scope="all" section="now">{body}</AppShell> },
    { id: "worst-case", title: "Worst case: many agents", titleZh: "极端内容：很多 agent", category: "content", size: [1024, 640], render: () => <AppShell agents={many.map((a, i) => (i === 1 ? { ...a, sub: "等你授权：读取邮箱里上个月「报销」标签下的全部邮件" } : a))} sections={sections} scope="all" section="now" footer="7 个 agent，1 个离线">{body}</AppShell> },
  ],
});
