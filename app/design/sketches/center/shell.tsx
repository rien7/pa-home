// The sketches' host side of the shell: works out the sidebar from the
// synthetic state (agents, counts, bridges) and hands it to AppShell. Hosts
// stay separate; the app aggregates.
import { AppShell, type IconName, type ShellSection } from "../../../components";
import { activity, type AgentId, agents, answeredScene, bridges, reminders, roster, type Scene, streams, toneOf, usual } from "./state";

export { Back, padX } from "../../../components";

export type Scope = "all" | AgentId;
export type Section = "now" | "tasks" | "reminders" | "memory" | "contacts" | "grants" | "streams" | "journal";

const sections: { id: Section; label: string; icon: IconName }[] = [
  { id: "now", label: "现在", icon: "now" },
  { id: "tasks", label: "任务", icon: "tasks" },
  { id: "reminders", label: "提醒", icon: "reminders" },
  { id: "memory", label: "记忆", icon: "memory" },
  { id: "contacts", label: "联系人", icon: "contacts" },
  { id: "grants", label: "授权", icon: "grants" },
  { id: "streams", label: "对话", icon: "streams" },
  { id: "journal", label: "日志", icon: "journal" },
];

export function Shell(props: { scope: Scope; section: Section; offline?: AgentId | null; ids?: AgentId[]; answered?: boolean; scene?: Scene; children: any }) {
  const sc = () => props.scene ?? usual;
  const inScope = (a: AgentId) => props.scope === "all" || props.scope === a;
  const count = (s: Section) => {
    if (s === "now") return sc().asks.filter((x) => inScope(x.agent) && !(props.answered && answeredScene[x.id]?.answer)).length;
    if (s === "tasks") return sc().runs.filter((t) => inScope(t.agent) && (t.status === "live" || t.status === "waiting")).length;
    if (s === "reminders") return reminders.filter((r) => inScope(r.agent) && r.status === "planned").length;
    if (s === "streams") return streams.filter((x) => inScope(x.agent) && x.unread).length;
    return 0;
  };
  const shellAgents = () =>
    (props.ids ?? roster).map((a) => ({
      id: a,
      name: agents[a].name,
      sub: props.offline === a ? "离线 25 分钟" : agents[a].host,
      tone: toneOf(a),
      mood: props.offline === a ? ("offline" as const) : activity[a].mood,
      badge: sc().asks.some((x) => x.agent === a),
    }));
  const shellSections = (): ShellSection[] => sections.map((s) => ({ ...s, count: count(s.id), urgent: s.id === "now" }));
  const footer = () =>
    `${bridges
      .filter((b) => inScope(b.agent))
      .map((b) => b.name)
      .join(" · ")} 已连接`;
  return (
    <AppShell agents={shellAgents()} sections={shellSections()} scope={props.scope} section={props.section} footer={footer()}>
      {props.children}
    </AppShell>
  );
}
