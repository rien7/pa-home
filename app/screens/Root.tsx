// The whole app: the shell (agents, sections, counts, link state) and the
// screen the sidebar picked. Navigation is one signal; nothing else is global.
import { signal, Text, token, View } from "nsh";

import { AppShell, Glyph, type ShellSection, type } from "../components";
import type { Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentSub, linkWord, moodOf, openAsks, underWay } from "../data/words";
import { ChatPage } from "./Chat";
import { Home } from "./Home";
import { GrantsPage } from "./Grants";
import { JournalPage } from "./Journal";
import { MemoryPage } from "./Memory";
import { inScope, LinkBar, type Scope } from "./parts";
import { RemindersPage } from "./Reminders";
import { RuntimesPage } from "./Runtimes";
import { TaskPage, TasksPage } from "./Tasks";

export type Section = "now" | "tasks" | "reminders" | "streams" | "memory" | "grants" | "journal" | "runtimes";
export type Nav = { section: Section; scope: Scope; task?: { agent: string; id: string }; runtime?: string };

export function Root(props: { desk: Desk; nav?: Nav }) {
  const nav = signal<Nav>(props.nav ?? { section: "now", scope: "all" });
  const s = () => props.desk.snapshot();
  const go = (n: Partial<Nav>) => nav.set({ ...nav(), task: undefined, runtime: undefined, ...n });
  const sections = (snap: Snapshot): ShellSection[] => {
    const scope = nav().scope;
    return [
      { id: "now", label: "现在", icon: "now", count: openAsks(snap).filter((a) => inScope(scope, a.agent)).length, urgent: true },
      { id: "tasks", label: "任务", icon: "tasks", count: snap.tasks.filter((t) => inScope(scope, t.agent) && underWay(t)).length },
      { id: "reminders", label: "提醒", icon: "reminders", count: snap.reminders.filter((r) => inScope(scope, r.agent) && r.at > snap.now).length },
      { id: "streams", label: "对话", icon: "streams", count: snap.streams.filter((x) => inScope(scope, x.agent)).reduce((n, x) => n + x.unread, 0) },
      { id: "memory", label: "记忆", icon: "memory", count: snap.memory.filter((m) => inScope(scope, m.agent)).reduce((n, m) => n + m.findings, 0) },
      { id: "grants", label: "授权", icon: "grants" },
      { id: "journal", label: "日志", icon: "journal" },
      { id: "runtimes", label: "运行时", icon: "runtimes" },
    ];
  };
  return (
    <If when={s()} else={<Waiting desk={props.desk} />}>
      {(snap) => (
        <View class="flex-1">
          <LinkBar desk={props.desk} />
          <AppShell
            agents={snap().agents.map((a) => ({ id: a.id, name: a.name, sub: agentSub(a, snap()), tone: a.tone, mood: moodOf(a, snap()), badge: openAsks(snap(), a.id).length > 0 }))}
            sections={sections(snap())}
            scope={nav().scope}
            section={nav().section}
            footer={linkWord(props.desk.link(), props.desk.protocol()).title}
            onScope={(id) => go({ scope: id })}
            onSection={(id) => go({ section: id as Section })}
          >
            <If when={nav().section === "now"}>
              <Home desk={props.desk} scope={nav().scope} onFix={(runtime) => go({ section: "runtimes", runtime })} onTask={(agent, id) => nav.set({ ...nav(), section: "tasks", task: { agent, id } })} />
            </If>
            <If when={nav().section === "tasks"}>
              <If when={nav().task} else={<TasksPage desk={props.desk} scope={nav().scope} onOpen={(agent, id) => nav.set({ ...nav(), task: { agent, id } })} />}>
                {(t) => <TaskPage desk={props.desk} agent={t().agent} id={t().id} onBack={() => go({})} />}
              </If>
            </If>
            <If when={nav().section === "reminders"}>
              <RemindersPage desk={props.desk} scope={nav().scope} />
            </If>
            <If when={nav().section === "streams"}>
              <ChatPage desk={props.desk} scope={nav().scope} onFix={(runtime) => go({ section: "runtimes", runtime })} />
            </If>
            <If when={nav().section === "memory"}>
              <MemoryPage desk={props.desk} scope={nav().scope} onScope={(id) => go({ scope: id })} />
            </If>
            <If when={nav().section === "grants"}>
              <GrantsPage desk={props.desk} scope={nav().scope} />
            </If>
            <If when={nav().section === "journal"}>
              <JournalPage desk={props.desk} scope={nav().scope} />
            </If>
            <If when={nav().section === "runtimes"}>
              <RuntimesPage desk={props.desk} first={nav().runtime} />
            </If>
          </AppShell>
        </View>
      )}
    </If>
  );
}

/** Before the first snapshot: what is being reached, and what to do when it cannot be. */
function Waiting(props: { desk: Desk }) {
  const word = () => linkWord(props.desk.link(), props.desk.protocol());
  return (
    <View class="flex-1 items-center justify-center gap-3" style={{ backgroundColor: token("background"), padding: 32 }} accessibilityLiveRegion="polite">
      <View class="flex-row items-center gap-2">
        <Glyph status={props.desk.link() === "connecting" ? "planned" : "held"} />
        <Text style={{ ...type.title, color: token("foreground") }}>{word().title}</Text>
      </View>
      <Text style={{ ...type.body, color: token("muted-foreground"), textAlign: "center", maxWidth: 440 }}>{word().body}</Text>
      <Text style={{ ...type.caption, color: token("muted-foreground") }}>{props.desk.url()}</Text>
    </View>
  );
}
