// What the three shells have in common: the real screens (app/screens) for a
// section, and the counts the real sidebar shows. Only the shell around them
// differs from one direction to the next.
import { Text, token, View } from "nsh";

import type { Snapshot } from "../../../../../../protocol/src/index.ts";
import { Face, Icon, type IconName, num, type, type Tone } from "../../../../../components";
import type { Desk } from "../../../../../data/desk";
import { quotaWarnings } from "../../../../../data/usage";
import { moodOf, openAsks, partsOff, serversOff, underWay } from "../../../../../data/words";
import { ContactsPage } from "../../../../../screens/Contacts";
import { GrantsPage } from "../../../../../screens/Grants";
import { Home } from "../../../../../screens/Home";
import { JournalPage } from "../../../../../screens/Journal";
import { MemoryPage } from "../../../../../screens/Memory";
import { ChatPage } from "../../../../../screens/Chat";
import { inScope, type Scope } from "../../../../../screens/parts";
import { PluginsPage } from "../../../../../screens/Plugins";
import { ProjectsPage } from "../../../../../screens/Projects";
import { RemindersPage } from "../../../../../screens/Reminders";
import { RuntimesPage } from "../../../../../screens/Runtimes";
import { SettingsPage } from "../../../../../screens/Settings";
import { TaskPage, TasksPage } from "../../../../../screens/Tasks";
import { UsagePage } from "../../../../../screens/Usage";

export type Where = { section: string; scope: Scope; task?: { agent: string; id: string } };
export type Section = { id: string; label: string; icon: IconName; count?: number; urgent?: boolean };

/** The sections of the real sidebar, with its counts, by id. */
export function sectionsOf(snap: Snapshot, scope: Scope): Record<string, Section> {
  const list: Section[] = [
    { id: "now", label: "现在", icon: "now", count: openAsks(snap).filter((a) => inScope(scope, a.agent)).length, urgent: true },
    { id: "tasks", label: "任务", icon: "tasks", count: snap.tasks.filter((t) => inScope(scope, t.agent) && underWay(t)).length },
    { id: "reminders", label: "提醒", icon: "reminders", count: snap.reminders.filter((r) => inScope(scope, r.agent) && r.at > snap.now).length },
    { id: "streams", label: "对话", icon: "streams", count: snap.streams.filter((x) => inScope(scope, x.agent)).reduce((n, x) => n + x.unread, 0) },
    { id: "contacts", label: "联系人", icon: "contacts", count: snap.strangers.filter((x) => inScope(scope, x.agent)).length },
    { id: "projects", label: "项目", icon: "projects" },
    { id: "memory", label: "记忆", icon: "memory", count: snap.memory.filter((m) => inScope(scope, m.agent)).reduce((n, m) => n + m.findings, 0) },
    { id: "grants", label: "授权", icon: "grants" },
    { id: "journal", label: "日志", icon: "journal" },
    { id: "plugins", label: "插件", icon: "plugins", count: serversOff(snap, (a) => inScope(scope, a)).length + partsOff(snap, (a) => inScope(scope, a)).length },
    { id: "usage", label: "用量", icon: "usage", count: quotaWarnings(snap, (a) => inScope(scope, a)).length },
    { id: "runtimes", label: "运行时", icon: "runtimes" },
    { id: "settings", label: "设置", icon: "settings" },
  ];
  return Object.fromEntries(list.map((s) => [s.id, s]));
}

export const agentsOf = (snap: Snapshot) => snap.agents.map((a) => ({ id: a.id, name: a.name, tone: a.tone as Tone, mood: moodOf(a, snap), badge: openAsks(snap, a.id).length > 0, state: a.state }));

/** The real screen for a section. `chat: false`: 对话 is drawn by the shell, not here. */
export function Screen(props: { desk: Desk; at: Where; go: (w: Partial<Where>) => void }) {
  const scope = () => props.at.scope;
  return (
    <View class="flex-1">
      <If when={props.at.section === "now"}>
        <Home desk={props.desk} scope={scope()} onSection={(id) => props.go({ section: id })} onTask={(agent, id) => props.go({ section: "tasks", task: { agent, id } })} />
      </If>
      <If when={props.at.section === "tasks"}>
        <If when={props.at.task} else={<TasksPage desk={props.desk} scope={scope()} onOpen={(agent, id) => props.go({ task: { agent, id } })} />}>
          {(t) => <TaskPage desk={props.desk} agent={t().agent} id={t().id} onBack={() => props.go({ task: undefined })} />}
        </If>
      </If>
      <If when={props.at.section === "reminders"}>
        <RemindersPage desk={props.desk} scope={scope()} />
      </If>
      <If when={props.at.section === "streams"}>
        <ChatPage desk={props.desk} scope={scope()} />
      </If>
      <If when={props.at.section === "contacts"}>
        <ContactsPage desk={props.desk} scope={scope()} />
      </If>
      <If when={props.at.section === "memory"}>
        <MemoryPage desk={props.desk} scope={scope()} onScope={(id) => props.go({ scope: id })} />
      </If>
      <If when={props.at.section === "projects"}>
        <ProjectsPage desk={props.desk} scope={scope()} onOpen={() => {}} />
      </If>
      <If when={props.at.section === "grants"}>
        <GrantsPage desk={props.desk} scope={scope()} />
      </If>
      <If when={props.at.section === "journal"}>
        <JournalPage desk={props.desk} scope={scope()} />
      </If>
      <If when={props.at.section === "plugins"}>
        <PluginsPage desk={props.desk} scope={scope()} />
      </If>
      <If when={props.at.section === "usage"}>
        <UsagePage desk={props.desk} scope={scope()} />
      </If>
      <If when={props.at.section === "runtimes"}>
        <RuntimesPage desk={props.desk} />
      </If>
      <If when={props.at.section === "settings"}>
        <SettingsPage desk={props.desk} zone="跟着这台电脑" onEdit={() => {}} onDiagnostics={() => {}} onBackups={() => {}} />
      </If>
    </View>
  );
}

/** A row that picks a section: icon, label, count. The real sidebar's row, for the shells that keep one. */
export function SectionRow(props: { s: Section; selected: boolean; onPress: () => void; quiet?: boolean }) {
  return (
    <View
      role="button"
      onPress={props.onPress}
      accessibilityState={{ selected: props.selected }}
      class="flex-row items-center gap-3 px-2"
      style={{ height: props.quiet ? 30 : token("height-control"), borderRadius: token("radius-row"), backgroundColor: props.selected ? token("sidebar-accent") : "transparent" }}
      hoverStyle={{ backgroundColor: token("sidebar-accent") }}
      focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
    >
      <Icon name={props.s.icon} size={props.quiet ? 14 : 16} color={props.selected ? token("sidebar-foreground") : props.quiet ? token("muted-foreground") : token("foreground-secondary")} />
      <Text class="flex-1" style={{ ...(props.quiet ? type.caption : type.body), color: props.selected ? token("sidebar-foreground") : props.quiet ? token("muted-foreground") : token("foreground-secondary"), fontWeight: props.selected ? "600" : "400", numberOfLines: 1 }}>
        {props.s.label}
      </Text>
      <If when={props.s.count}>
        <Text style={{ ...type.caption, ...num, color: props.s.urgent ? token("wait") : token("muted-foreground"), fontWeight: props.s.urgent ? "600" : "400" }}>{props.s.count}</Text>
      </If>
    </View>
  );
}

/** An agent to pick: its face and name, as the real sidebar shows it. */
export function AgentPick(props: { name: string; sub?: string; tone: Tone; mood: any; badge?: boolean; selected: boolean; onPress: () => void }) {
  return (
    <View
      role="button"
      onPress={props.onPress}
      accessibilityState={{ selected: props.selected }}
      class="flex-row items-center gap-3 px-2"
      style={{ height: props.sub ? 44 : 36, borderRadius: token("radius-row"), backgroundColor: props.selected ? token("card") : "transparent", borderWidth: props.selected ? 1 : 0, borderColor: token("border") }}
      hoverStyle={{ backgroundColor: props.selected ? token("card") : token("sidebar-accent") }}
      focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
    >
      <Face tone={props.tone} mood={props.mood} size={24} badge={props.badge} />
      <View class="flex-1" style={{ minWidth: 0 }}>
        <Text style={{ ...type.body, color: token("sidebar-foreground"), fontWeight: props.selected ? "600" : "400", numberOfLines: 1 }}>{props.name}</Text>
        <If when={props.sub}>
          <Text style={{ ...type.micro, color: token("muted-foreground"), numberOfLines: 1 }}>{props.sub}</Text>
        </If>
      </View>
    </View>
  );
}
