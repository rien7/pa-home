// The whole app: the shell (agents, sections, counts, link state) and the
// screen the sidebar picked. Navigation is one signal; nothing else is global.
// On a phone it is a stack of screens in each tab instead, and whose things
// are shown is one signal; the pages are the same.
import { safeArea, type ScrollRef, signal, Text, token, View } from "nsh";
import { createNavStack, NavStack, type NavStackState } from "nsh/base";

import { Meta, AppShell, Button, Choices, Foot, Glyph, type Item, Meter, num, padX, Page, phone, PhoneScreen, PhoneShell, type PhoneTab, Screens, type ShellSection, type } from "../components";
import type { AgentView, GivenPlugin, Snapshot } from "../../protocol/src/index.ts";
import type { Alerts, AskRef } from "../data/alerts";
import type { Desk } from "../data/desk";
import type { Extended } from "../data/extensions";
import type { Hosts, HostState } from "../data/hosts";
import { awayOf, hostOf, mark } from "../data/ids";
import { moveAgent } from "../data/move";
import type { Updates } from "../data/update";
import { agentOf, agentSub, farWord, troubleWord, linkSaid, moodOf, movedWord, openAsks, partsOff, refusalWord, serversOff, streamLabel, underWay } from "../data/words";
import { AgentHome, AgentSettings } from "./Agent";
import { AgentPage, blankDraft, type Draft, draftOf, likeDraft } from "./AgentForm";
import { BackupsPage } from "./Backups";
import { ChatPage } from "./Chat";
import { ContactsPage } from "./Contacts";
import { DiagnosticsPage, WhyNot } from "./Diagnostics";
import { Home } from "./Home";
import { GrantsPage } from "./Grants";
import { JournalPage } from "./Journal";
import { counted, ExtensionPage } from "./Extensions";
import { HeldBar, heldChange, LeftBehind } from "./hold";
import { MemoryPage } from "./Memory";
import { MorePage } from "./More";
import { inScope, LinkBar, ofExtension, Quiet, type Scope, type Section } from "./parts";
import { ProjectsPage } from "./Projects";
import { RecordsPage } from "./Records";
import { RemindersPage } from "./Reminders";
import { FirstHost, HostsPage } from "./Hosts";
import { type PluginForm, PluginsPage } from "./Plugins";
import { RuntimesPage } from "./Runtimes";
import { SettingsPage } from "./Settings";
import { UpdateLine } from "./Update";
import { TaskPage, TasksPage } from "./Tasks";
import { UsagePage } from "./Usage";
import { Welcome } from "./Welcome";

export type { Section };
export type Nav = { section: Section; scope: Scope; task?: { agent: string; id: string }; /** With `now`: the ask to put first. */ ask?: AskRef; runtime?: string; /** With `journal` or `record`: the turn to open. */ turn?: { agent: string; id: string }; /** With `streams`: the conversation to open, and the message in it. */ stream?: { agent: string; id: string; seq?: number }; /** With `contacts`: what is open at first. */ contacts?: Parameters<typeof ContactsPage>[0]["open"]; /** With `journal`: what the owner did. */ mine?: boolean; /** With `plugins`: the one whose page is open. */ given?: GivenPlugin; /** With `plugins`: the form of a server being added, at first; on its page, the value open (`NAME@place`) and the connection being changed. */ plugin?: PluginForm; value?: string; connecting?: boolean | string; /** With `projects`: the one to open; `making`: the form of a new one, at first. */ project?: string; making?: Parameters<typeof ProjectsPage>[0]["form"]; /** With `project`: where it stands is being written, at first. */ writing?: boolean; /** With `project`: the item of its 待办 that is being changed, at first. */ todo?: string; /** With `agent`: whose settings. */ edit?: string; /** With `agent`: a new one like this one, at first. */ like?: string; /** With `runtimes`: the form led here. */ back?: boolean; /** With `record`: the view and the filter shown at first (a design frame). */ records?: { view?: number; filter?: string }; /** What came of changes whose page was left, at first (a design frame). */ behind?: Parameters<typeof LeftBehind>[0]["first"] };

/** On a phone: the sections opened many times a day, each a tab; the rest is behind 更多. */
const TABS = ["now", "streams", "tasks", "reminders", "more"] as const;
type TabId = (typeof TABS)[number];
const isTab = (x: Section): x is TabId => (TABS as readonly string[]).includes(x);
/** It names a thing in its section, not the section: on a phone, a screen over the list. */
const names = (n: Partial<Nav>) => !!(n.task || n.turn || n.stream || n.project || n.given);
/** A phone's screen: a page, with whose things when that is its own; or an item opened from a list. */
type Shown = { page: Nav; own?: boolean } | { item: Item };
/** The pages of one agent: its own, its settings, its record. */
const OWN: Section[] = ["now", "self", "record"];

/** The pages about one computer at a time: with several, which is picked at the top. 设置 is the owner's and the app's first, and then one computer's (`SettingsPage`). */
const OF_ONE = ["diagnostics", "backups", "runtimes"];

/** Where the pages go, and back: the desktop's one page changes; a phone's opens a screen over this one, or goes to its tab. */
type Way = { go: (n: Partial<Nav>) => void; /** Out of a page that was led to: to `to`, where nothing is under it. */ back: (to?: Partial<Nav>) => void };

export function Root(props: { desk: Desk; hosts?: Hosts; alerts?: Alerts; extended?: Extended; updates?: Updates; nav?: Nav }) {
  const nav = signal<Nav>(props.nav ?? { section: "now", scope: "all" });
  const s = () => props.desk.snapshot();
  const screens = phone() ? phoneScreens(props.nav) : null;
  const scope = () => (screens ? screens.scope() : nav().scope);
  const desktop: Way = {
    go: (n) => nav.set({ ...nav(), task: undefined, ask: undefined, runtime: undefined, turn: undefined, stream: undefined, project: undefined, given: undefined, edit: undefined, back: undefined, ...n }),
    back: (to) => desktop.go(to ?? {}),
  };
  const { go: way, back } = screens?.way ?? desktop;
  /** Whose settings, runtimes, backups are open, by the host's key. */
  const setting = signal("");
  /** A runtime is on one computer: its page opens there. */
  const go = (n: Partial<Nav>) => {
    if (n.runtime) setting.set(hostOf(n.runtime)[0]);
    way(n);
  };
  const extension = (section: Section) => props.extended?.sections().find((x) => ofExtension(x.id) === section);
  /** An extension's page that is gone, or not there yet, leaves 现在. */
  const section = (): Section => (nav().section.startsWith("x:") && !extension(nav().section) ? "now" : nav().section);
  /** One agent's things: on a phone a screen of its own, over what is open; whose things the other screens show stays as it is. */
  const ofAgent = (agent: string, n: Partial<Nav> & { section: Section }) => (screens ? screens.of(n.section, agent, n) : go({ ...n, scope: agent }));
  props.extended?.onOpen((id, whose) => (whose ? ofAgent(whose, { section: ofExtension(id) }) : go({ section: ofExtension(id), scope: "all" })));
  props.alerts?.onOpen((to) => (to === "usage" ? go({ section: "usage", scope: "all" }) : ofAgent(to.agent, { section: "now", ask: to })));
  // What is filled in stays while you go and fix a runtime.
  const draft = signal<Draft | null>(props.nav?.edit && s() ? draftOf(s()!, props.nav.edit) : props.nav?.like && s() ? likeDraft(s()!, blankDraft(s()!), { agent: props.nav.like }) : null);
  const add = () => {
    if (draft()?.agent) draft.set(null);
    go({ section: "agent" });
  };
  const edit = (id: string) => {
    draft.set(draftOf(s()!, id));
    go({ section: "agent", edit: id });
  };
  let form: ScrollRef | undefined;
  /** From its settings: the form of a new one like it. */
  const likeFrom = (id: string) => {
    draft.set(likeDraft(s()!, blankDraft(s()!), { agent: id }));
    go({ section: "agent" });
  };
  const like = (id: string) => {
    draft.set(likeDraft(s()!, blankDraft(s()!), { agent: id }));
    // On a phone its screen is the one that is open: it is a new one's from here on.
    if (!screens) go({ section: "agent" });
    form?.scrollTo({ y: 0, animated: false });
  };
  const made = (id: string) => {
    const wasNew = !draft()?.agent;
    draft.set(null);
    screens?.leave();
    if (wasNew) go({ section: "streams", scope: "all", stream: { agent: id, id: "chat" } });
    else ofAgent(id, { section: "now" });
  };
  const toRuntime = (runtime?: string) => go({ section: "runtimes", runtime, back: true });
  const several = () => (props.hosts?.all().length ?? 1) > 1;
  const picked = () => props.hosts?.all().find((h) => h.key === setting()) ?? props.hosts?.all()[0];
  /** One computer's own desk, when there are several; else the one there is. */
  const one = () => (several() ? picked()!.desk : props.desk);
  /** Above the first agent of a computer, and that it is out of reach. */
  const groupOf = (id: string) => {
    if (!several()) return undefined;
    const h = props.hosts!.all().find((x) => x.key === hostOf(id)[0]);
    return h && `${h.name}${h.desk.link() === "live" || h.desk.link() === "connecting" ? "" : " · 连不上"}`;
  };
  /** The computer an agent is on, by its name, where there are several. */
  const nameOn = (id: string) => (several() ? props.hosts!.all().find((x) => x.key === hostOf(id)[0])?.name : undefined);
  /** What the heading above it says already is not said again. */
  const subOf = (a: AgentView, snap: Snapshot) => (several() && awayOf(a) ? undefined : agentSub(a, snap));
  /** The page of the computers, where there is one. */
  const toHosts = () => (props.hosts ? go({ section: "hosts" }) : undefined);
  /** What a time zone left to each computer says it follows. */
  const ownZone = () => (several() ? "各台电脑自己的" : nowhere() ? `跟着「${props.hosts!.all()[0]?.name ?? ""}」` : "跟着这台电脑");
  const away = () => (props.hosts?.all() ?? []).filter((h) => h.desk.link() !== "live").length;
  const footer = () => (several() ? (away() ? `${props.hosts!.all().length} 台电脑，${away()} 台连不上` : `连着 ${props.hosts!.all().length} 台电脑`) : linkSaid(props.desk).title);
  /** Nothing of an agent that is not here any more stays open. */
  const leave = (id: string) => {
    if (screens) {
      screens.leave();
      if (scope() === id) screens.scope.set("all");
    } else if (nav().scope === id) nav.set({ ...nav(), scope: "all", section: ["agent", ...OWN].includes(nav().section) ? "now" : nav().section, task: undefined, turn: undefined });
  };
  const held = heldChange();
  const remove = (id: string, name: string) =>
    held.start(`移除「${name}」`, async () => {
      const r = await props.desk.command({ kind: "agent_remove", agent: id });
      if (!r.ok) return { failed: `没移除「${name}」：${refusalWord(r)}` };
      leave(id);
      return `移除了「${name}」。${s()!.settings.keepRemoved} 天内能在「新 agent」那里拿回来`;
    });
  /** How much of an agent on its way to another computer is there. */
  const moving = signal<{ name: string; to: string; share: number } | null>(null);
  const move = (id: string, to: HostState) => {
    const a = s()?.agents.find((x) => x.id === id);
    const from = props.hosts?.all().find((h) => h.key === hostOf(id)[0]);
    if (!a || !from) return;
    const { name, state } = a;
    held.start(`把「${name}」搬到「${to.name}」`, async () => {
      // Its page goes with it.
      if (scope() === id || draft()?.agent === id || nav().edit === id) {
        draft.set(null);
        screens?.leave();
        go({ section: "now", scope: "all" });
      }
      moving.set({ name, to: to.name, share: 0 });
      const r = await moveAgent(from, to, { id: hostOf(id)[1], state }, (share) => moving.set({ name, to: to.name, share }));
      moving.set(null);
      if (r.ok) ofAgent(mark(to.key, r.id), { section: "now" });
      const word = movedWord(r, name, to.name, from.name);
      return r.ok ? word : { failed: word };
    });
  };
  const sections = (snap: Snapshot): ShellSection[] => {
    // The faces at the top lead to each agent's page; they pick nothing: the sidebar counts all of them.
    const whose: Scope = "all";
    return [
      // What is opened many times a day: no heading.
      { id: "now", label: "现在", icon: "now", count: openAsks(snap).filter((a) => inScope(whose, a.agent)).length, urgent: true },
      { id: "streams", label: "对话", icon: "streams", count: snap.streams.filter((x) => inScope(whose, x.agent)).reduce((n, x) => n + x.unread, 0) },
      { id: "tasks", label: "任务", icon: "tasks", count: snap.tasks.filter((t) => inScope(whose, t.agent) && underWay(t)).length },
      { id: "reminders", label: "提醒", icon: "reminders", count: snap.reminders.filter((r) => inScope(whose, r.agent) && r.at > snap.now).length },
      { id: "projects", label: "项目", icon: "projects", group: "它记着的" },
      { id: "memory", label: "记忆", icon: "memory", count: snap.memory.filter((m) => inScope(whose, m.agent)).reduce((n, m) => n + m.findings, 0), group: "它记着的" },
      { id: "contacts", label: "联系人", icon: "contacts", count: snap.strangers.filter((x) => inScope(whose, x.agent)).length + snap.bridges.filter((b) => inScope(whose, b.agent) && b.state === "expired").length, group: "它记着的" },
      { id: "grants", label: "授权", icon: "grants", group: "它记着的" },
      ...(props.extended?.sections() ?? []).map((x): ShellSection => ({ id: ofExtension(x.id), label: x.label, icon: x.icon ?? "plugins", count: counted(x.count && (() => x.count!(whose))), urgent: x.urgent, group: "扩展" })),
      { id: "plugins", label: "插件", icon: "plugins", count: serversOff(snap, (a) => inScope(whose, a)).length + partsOff(snap, (a) => inScope(whose, a)).length, foot: true },
      { id: "runtimes", label: "运行时", icon: "runtimes", foot: true },
      { id: "settings", label: "设置", icon: "settings", foot: true },
    ];
  };
  /** A phone runs no daemon: what it follows is all there is. */
  const nowhere = () => !!props.hosts && !props.hosts.all().some((h) => !h.key);
  /** What is told over every page: a change to an agent that is held, and what came of those whose page was left. */
  const told = () => (
    <>
      <If when={held.pending() || held.note()}>
        <View style={{ paddingHorizontal: padX(), paddingTop: 16 }}>
          <HeldBar held={held} />
        </View>
      </If>
      <LeftBehind first={props.nav?.behind} />
      <If when={moving()}>
        {(m) => (
          <View style={{ paddingHorizontal: padX(), paddingTop: 16 }}>
            <Moving {...m()} />
          </View>
        )}
      </If>
    </>
  );
  /** From a page of 设置 to it. On a phone the system's bar has the way back. */
  const up = screens ? undefined : () => go({ section: "settings" });
  /** The page `at` names. On a desktop that changes; on a phone each is a screen that stays what it is. */
  const pages = (snap: () => Snapshot, nav: () => Nav, section: () => Section) => (
    <>
      <If when={section() === "agent" || (section() === "now" && !snap().agents.length)}>
        <Page onScroller={(r) => (form = r)}>
          <View class="gap-6" style={{ width: "100%", maxWidth: 640 }}>
            <If when={section() === "agent"} else={<Welcome desk={props.desk} draft={draft() ?? blankDraft(snap())} onDraft={(d) => draft.set(d)} onDone={made} onRuntime={toRuntime} />}>
              <AgentPage
                desk={props.desk}
                draft={draft() ?? blankDraft(snap())}
                onDraft={(d) => draft.set(d)}
                onDone={made}
                onCancel={() => {
                  const was = draft()?.agent;
                  draft.set(null);
                  if (was && !screens) go({ section: "self", scope: was });
                  else back({ section: "now" });
                }}
                onRuntime={toRuntime}
                onLike={like}
                hosts={several() ? props.hosts : undefined}
                onMove={move}
              />
            </If>
          </View>
        </Page>
      </If>
      <If when={section() === "now" && snap().agents.length > 0 && nav().scope === "all"}>
        <Home desk={props.desk} updates={props.updates} alerts={props.alerts} extended={props.extended} onSection={(id) => go({ section: id })} ask={nav().ask} scope="all" onAgent={screens ? (id) => ofAgent(id, { section: "now" }) : undefined} onUsage={() => go({ section: "usage" })} onContacts={() => go({ section: "contacts" })} onFix={(runtime) => go({ section: "runtimes", runtime })} onTask={(agent, id) => go({ section: "tasks", task: { agent, id } })} onProject={(project) => go({ section: "projects", project })} groupOf={groupOf} nameOn={nameOn} />
      </If>
      {/* One agent's own pages: a page each, so what is picked on one is not another's. */}
      <Each of={OWN.includes(section()) && nav().scope !== "all" ? [`${section()}/${nav().scope}`] : []} key={(k) => k}>
        {() => {
          const id = nav().scope;
          const toOwn = !screens ? () => go({ section: "now", scope: id }) : undefined;
          return (
            <>
              <If when={section() === "now"}>
                <AgentHome
                  desk={props.desk}
                  agent={id}
                  ask={nav().ask}
                  extended={props.extended}
                  on={nameOn(id)}
                  onSection={(to) => ofAgent(id, { section: to })}
                  onRecord={() => ofAgent(id, { section: "record" })}
                  onSettings={() => ofAgent(id, { section: "self" })}
                  onTask={(agent, task) => go({ section: "tasks", task: { agent, id: task } })}
                  onFix={(runtime) => go({ section: "runtimes", runtime })}
                  onUsage={() => go({ section: "usage", scope: "all" })}
                />
              </If>
              <If when={section() === "self"}>
                <AgentSettings
                  desk={props.desk}
                  agent={id}
                  hosts={several() ? props.hosts : undefined}
                  onBack={toOwn}
                  onSection={(to) => ofAgent(id, { section: to })}
                  onProject={(project) => ofAgent(id, { section: "projects", project })}
                  onForm={() => edit(id)}
                  onLike={likeFrom}
                  onRemove={remove}
                />
              </If>
              <If when={section() === "record"}>
                <RecordsPage desk={props.desk} agent={id} open={nav().turn?.id} view={nav().records?.view} filter={nav().records?.filter} onBack={toOwn} onUsage={() => go({ section: "usage", scope: "all" })} onOpen={screens ? (turn) => ofAgent(id, { section: "record", turn: { agent: id, id: turn } }) : undefined} onStream={(agent, stream, seq) => go({ section: "streams", stream: { agent, id: stream, seq } })} />
              </If>
            </>
          );
        }}
      </Each>
      <If when={section() === "tasks"}>
        <If when={nav().task} else={<TasksPage desk={props.desk} scope={nav().scope} onOpen={(agent, id) => go({ section: "tasks", task: { agent, id } })} />}>
          {(t) => <TaskPage desk={props.desk} agent={t().agent} id={t().id} onBack={() => back()} />}
        </If>
      </If>
      <If when={section() === "reminders"}>
        <RemindersPage desk={props.desk} scope={nav().scope} />
      </If>
      <If when={section() === "streams"}>
        <ChatPage desk={props.desk} scope={nav().scope} open={nav().stream} onOpen={screens ? (agent, id, seq) => go({ section: "streams", stream: { agent, id, ...(seq !== undefined ? { seq } : {}) } }) : undefined} onTurn={(agent, id) => ofAgent(agent, { section: "record", turn: { agent, id } })} onFix={(runtime) => go({ section: "runtimes", runtime })} />
      </If>
      <If when={section() === "contacts"}>
        <ContactsPage desk={props.desk} scope={nav().scope} open={props.nav?.contacts} />
      </If>
      <If when={section() === "memory"}>
        <MemoryPage desk={props.desk} scope={nav().scope} onScope={(id) => (screens ? screens.of("memory", id) : go({ scope: id }))} />
      </If>
      <If when={section() === "projects"}>
        <ProjectsPage desk={props.desk} hosts={several() ? props.hosts : undefined} scope={nav().scope} open={nav().project} form={props.nav?.making} writing={props.nav?.writing} editing={props.nav?.todo} onOpen={(project) => (project ? go({ section: "projects", project }) : back())} onPlugin={(given) => go({ section: "plugins", given })} />
      </If>
      <If when={section() === "grants"}>
        <GrantsPage desk={props.desk} scope={nav().scope} />
      </If>
      <If when={section() === "journal"}>
        <JournalPage desk={props.desk} scope={nav().scope} mine={props.nav?.mine} open={nav().turn} onOpen={screens ? (agent, id) => go({ section: "journal", turn: { agent, id } }) : undefined} onStream={(agent, id, seq) => go({ section: "streams", stream: { agent, id, seq } })} />
      </If>
      <If when={section() === "plugins"}>
        <PluginsPage desk={props.desk} hosts={props.hosts} extended={props.extended} scope={nav().scope} open={nav().given} onOpen={(given) => (given ? go({ section: "plugins", given }) : back())} form={props.nav?.plugin} value={props.nav?.value} connecting={props.nav?.connecting} />
      </If>
      <Each of={extension(section()) ? [extension(section())!] : []} key={(x) => x.n}>
        {(x) => <ExtensionPage section={x()} scope={nav().scope} />}
      </Each>
      {/* A phone's screen of one that is gone since stays till it is left. */}
      <If when={section().startsWith("x:") && !extension(section())}>
        <Page>
          <Quiet text="这一页的扩展不在了" />
        </Page>
      </If>
      <If when={section() === "more"}>
        <MorePage sections={sections(snap()).filter((x) => !isTab(x.id as Section))} footer={footer()} onSection={(id) => go({ section: id as Section })} />
      </If>
      <If when={section() === "usage"}>
        <UsagePage desk={props.desk} scope={nav().scope} />
      </If>
      <If when={several() && OF_ONE.includes(section())}>
        <View style={{ paddingHorizontal: padX(), paddingTop: phone() ? 12 : 24, paddingBottom: phone() ? 8 : 0 }}>
          <ComputerPick hosts={props.hosts!} on={picked()!.key} onPick={(key) => setting.set(key)} />
        </View>
      </If>
      <If when={section() === "settings"}>
        <SettingsPage
          desk={props.desk}
          one={one()}
          which={setting()}
          zone={ownZone()}
          pick={several() ? <ComputerPick hosts={props.hosts!} on={picked()!.key} onPick={(key) => setting.set(key)} /> : undefined}
          away={several() && !one().snapshot() ? <Waiting updates={props.updates} desk={one()} far={picked()!.key ? picked()!.name : undefined} /> : undefined}
          alerts={props.alerts}
          updates={props.updates}
          onEdit={(id) => edit(mark(several() ? picked()!.key : "", id))}
          onDiagnostics={() => go({ section: "diagnostics" })}
          onBackups={() => go({ section: "backups" })}
          onHosts={props.hosts ? () => go({ section: "hosts" }) : undefined}
        />
      </If>
      {/* A page each: what is typed and read for one is not the other's. */}
      <Each of={OF_ONE.includes(section()) ? [setting()] : []} key={(k) => k}>
        {() => (
          <If when={one().snapshot()} else={<Waiting updates={props.updates} desk={one()} far={several() && picked()!.key ? picked()!.name : undefined} />}>
            <If when={section() === "runtimes"}>
              <RuntimesPage desk={one()} first={nav().runtime && hostOf(nav().runtime!)[1]} back={nav().back && !screens ? { label: draft()?.agent ? "接着改设置" : "接着建 agent", press: () => (snap().agents.length ? go({ section: "agent", edit: draft()?.agent }) : go({ section: "now" })) } : undefined} />
            </If>
            <If when={section() === "backups"}>
              <BackupsPage desk={one()} onBack={up} />
            </If>
            <If when={section() === "diagnostics"}>
              <DiagnosticsPage desk={one()} scope={several() ? "all" : nav().scope} onBack={up} />
            </If>
          </If>
        )}
      </Each>
      <If when={section() === "hosts" ? props.hosts : undefined}>{(h) => <HostsPage hosts={h()} onBack={up} />}</If>
    </>
  );
  /** On a phone, the computer it follows first; else the daemon of this one. */
  const reached = () => (nowhere() ? props.hosts!.all()[0] : undefined);
  return (
    <If when={!nowhere() || props.hosts!.all().length} else={<First hosts={props.hosts!} />}>
      <If when={s()} else={screens ? <Before hosts={props.hosts} updates={props.updates} desk={reached()?.desk ?? props.desk} far={reached()?.name} /> : <Waiting updates={props.updates} desk={props.desk} />}>
        {(snap) => (
          <If
            when={screens}
            else={
              <View class="flex-1">
                <LinkBar desk={props.desk} hosts={several() || nowhere() ? props.hosts : undefined} onHosts={toHosts} />
                <AppShell
                  agents={snap().agents.map((a) => ({ id: a.id, name: a.name, sub: subOf(a, snap()), tone: a.tone, look: a.look, mood: moodOf(a, snap()), badge: openAsks(snap(), a.id).length > 0, group: groupOf(a.id) }))}
                  sections={sections(snap())}
                  all={false}
                  title={nav().scope !== "all" && OWN.includes(section()) ? titleOf(snap(), nav(), [], false) : section() === "agent" ? titleOf(snap(), nav(), [], !!draft()?.agent) : undefined}
                  scope={nav().scope}
                  section={["diagnostics", "backups", "hosts"].includes(section()) ? "settings" : OWN.includes(section()) && nav().scope !== "all" ? "" : section()}
                  footer={footer()}
                  onFooter={props.hosts ? toHosts : undefined}
                  onAdd={add}
                  adding={section() === "agent" && !draft()?.agent}
                  onScope={(id) => go({ section: "now", scope: id })}
                  onSection={(id) => go({ section: id as Section, scope: "all" })}
                >
                  {told()}
                  {pages(snap, nav, section)}
                </AppShell>
              </View>
            }
          >
            {(at) => {
              const tabs = (): PhoneTab[] => [...sections(snap()).filter((x) => isTab(x.id as Section)).map((x) => ({ id: x.id, label: x.label, icon: x.id as TabId, count: x.id === "reminders" ? undefined : x.count })), { id: "more", label: "更多", icon: "more" }];
              return (
                <PhoneShell
                  tabs={tabs()}
                  on={at().tab()}
                  onTab={(id) => at().open(id as TabId)}
                  deep={at().stack().routes().length > 1}
                  top={
                    <Top shown={(several() || nowhere() ? props.hosts!.all().some((h) => h.desk.link() !== "live" && h.desk.link() !== "connecting") : props.desk.link() !== "live") || !!held.pending() || !!held.note() || !!moving()}>
                      <LinkBar desk={props.desk} hosts={several() || nowhere() ? props.hosts : undefined} onHosts={toHosts} />
                      {told()}
                    </Top>
                  }
                >
                  {(tab) => (
                    <NavStack state={at().stacks[tab as TabId]} style={{ flex: 1 }}>
                      {(route, depth) => (
                        <Screens.Provider value={at().screens}>
                          {"item" in route ? (
                            <PhoneScreen title={route.item.title} onBack={back}>
                              <ItemScreen item={route.item} onDone={back} />
                            </PhoneScreen>
                          ) : (
                            <PhoneScreen
                              title={titleOf(snap(), route.page, sections(snap()), !!draft()?.agent)}
                              root={depth() === 0}
                              large={!names(route.page) && !(several() && OF_ONE.includes(route.page.section)) && !(route.own && route.page.section === "now")}
                              onBack={back}
                            >
                              {pages(
                                snap,
                                () => ({ ...route.page, ...(route.own ? {} : { scope: scope() }), ...(route.page.section === "now" && !route.own ? { ask: at().ask() } : {}) }),
                                () => route.page.section,
                              )}
                            </PhoneScreen>
                          )}
                        </Screens.Provider>
                      )}
                    </NavStack>
                  )}
                </PhoneShell>
              );
            }}
          </If>
        )}
      </If>
    </If>
  );
}

/** Where a phone is: a stack of screens in each tab, and whose things all of them show. */
function phoneScreens(first?: Nav) {
  /** One agent's own pages open over 现在. */
  const ownFirst = !!first && first.scope !== "all" && OWN.includes(first.section);
  const at: TabId = ownFirst ? "now" : first && isTab(first.section) ? first.section : first ? "more" : "now";
  const scope = signal<Scope>(ownFirst ? "all" : (first?.scope ?? "all"));
  const tab = signal<TabId>(at);
  /** The ask 现在 puts first: a notice led to it. */
  const ask = signal<AskRef | undefined>(first?.ask);
  const stacks = Object.fromEntries(TABS.map((t) => [t, createNavStack<Shown>([{ page: { section: t, scope: "all" } }])])) as Record<TabId, NavStackState<Shown>>;
  const stack = () => stacks[tab()];
  if (first && ownFirst) {
    if (first.section !== "now") stacks.now.push({ page: { section: "now", scope: first.scope }, own: true });
    stacks.now.push({ page: first, own: true });
  } else if (first && (!isTab(first.section) || names(first))) {
    if (["diagnostics", "backups", "hosts"].includes(first.section)) stacks[at].push({ page: { section: "settings", scope: "all" } });
    stacks[at].push({ page: first });
  }
  /** A tab, as it was left; the one that is open already, from its first screen. */
  const open = (to: TabId) => {
    if (to === tab()) stack().popToRoot();
    tab.set(to);
  };
  const back = () => stack().pop();
  const way: Way = {
    go: (n) => {
      if (n.scope !== undefined) scope.set(n.scope);
      const page = n.section && { ...n, section: n.section, scope: scope() };
      if (!page) return;
      if (!isTab(page.section) || names(page)) return stack().push({ page });
      if (page.section === "now") ask.set(n.ask);
      stacks[page.section].popToRoot();
      tab.set(page.section);
    },
    back,
  };
  const screens: Screens = { open: (item) => stack().push({ item }), close: back };
  return { scope, tab, ask, stacks, stack, open, way, screens, /** Back to the tab's first screen. */ leave: () => stack().popToRoot(), /** One agent's page, whoever else is shown. */ of: (section: Section, agent: string, more?: Partial<Nav>) => stack().push({ page: { ...more, section, scope: agent }, own: true }) };
}

/** What the bar calls a page. */
function titleOf(snap: Snapshot, n: Nav, sections: ShellSection[], editing: boolean): string {
  if (n.stream) {
    const st = snap.streams.find((x) => x.agent === n.stream!.agent && x.id === n.stream!.id);
    const agent = agentOf(snap, n.stream.agent);
    // As a messenger says someone is typing: in the bar, while the agent answers in your chat.
    if (st?.id === "chat" && agent?.turn?.focus.includes("chat")) return "正在回复…";
    return !st || st.id === "chat" ? (agent?.name ?? "") : streamLabel(st);
  }
  if (n.task) return "任务";
  if (n.turn) return "这一轮";
  if (n.section === "now" && n.scope !== "all") return agentOf(snap, n.scope)?.name ?? "";
  if (n.section === "self") return "设置";
  if (n.section === "record") return "记录";
  if (n.project) return "项目";
  if (n.given) return n.given.name;
  if (n.section === "agent") return editing ? "基本设置" : "新 agent";
  const own: Partial<Record<Section, string>> = { more: "更多", hosts: "电脑", backups: "备份", diagnostics: "诊断" };
  return own[n.section] ?? sections.find((x) => x.id === n.section)?.label ?? "";
}

/** An item opened from a list: what it is, and what can be done with it. Doing one goes back to the list, which says what comes of it. */
function ItemScreen(props: { item: Item; onDone: () => void }) {
  return (
    <Page
      foot={(props.item.acts?.() ?? []).map((a) => ({
        ...a,
        onPress: () => {
          a.onPress();
          if (!a.stay) props.onDone();
        },
      }))}
    >
      {props.item.body()}
    </Page>
  );
}

/** Over the screens, while there is something: it keeps clear of the status bar, which they do by themselves when it is not there. */
function Top(props: { shown: boolean; children: any }) {
  return <View style={{ paddingTop: props.shown ? safeArea().top : 0 }}>{props.children}</View>;
}

/** A phone's first screen, before it follows any computer. */
function First(props: { hosts: Hosts }) {
  const only = createNavStack(["first"]);
  return (
    <NavStack state={only} style={{ flex: 1 }}>
      {() => (
        <PhoneScreen title="连上你的电脑" large root bare>
          <FirstHost hosts={props.hosts} />
        </PhoneScreen>
      )}
    </NavStack>
  );
}

/** A phone while no computer has answered yet: which, why, and the list of them. */
function Before(props: { hosts?: Hosts; updates?: Updates; desk: Desk; far?: string }) {
  const way = createNavStack<"waiting" | "hosts" | Item>(["waiting"]);
  const screens: Screens = { open: (item) => way.push(item), close: () => way.pop() };
  return (
    <NavStack state={way} style={{ flex: 1 }}>
      {(route) => (
        <Screens.Provider value={screens}>
          {typeof route === "object" ? (
            <PhoneScreen title={route.title} onBack={() => way.pop()}>
              <ItemScreen item={route} onDone={() => way.pop()} />
            </PhoneScreen>
          ) : route === "hosts" ? (
            <PhoneScreen title="电脑" large onBack={() => way.pop()}>
              <HostsPage hosts={props.hosts!} />
            </PhoneScreen>
          ) : (
            <PhoneScreen title="" root bare>
              <Waiting updates={props.updates} desk={props.desk} far={props.far} onHosts={props.far ? () => way.push("hosts") : undefined} />
            </PhoneScreen>
          )}
        </Screens.Provider>
      )}
    </NavStack>
  );
}

/** An agent between two computers: it runs on neither. */
export function Moving(props: { name: string; to: string; share: number }) {
  return (
    <View class="flex-row items-center gap-3" style={{ paddingHorizontal: 14, height: 44, borderRadius: token("radius-row"), backgroundColor: token("muted") }}>
      <Meter value={props.share} width={64} tone="live" label={`搬「${props.name}」`} track />
      <Text class="flex-1" style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{props.share < 1 ? `正在把「${props.name}」搬到「${props.to}」，先别关应用` : `「${props.name}」到了「${props.to}」，正在那边启动`}</Text>
    </View>
  );
}

/** This machine, among the choices. */
const HERE = "here";

/** Which computer a page is about, at its top, where there are several. */
export function ComputerPick(props: { hosts: Hosts; on: string; onPick: (key: string) => void }) {
  return <Choices label="哪台电脑" items={props.hosts.all().map((h) => ({ id: h.key || HERE, label: h.name, ...(h.desk.link() === "live" || h.desk.link() === "connecting" ? {} : { note: "连不上" }) }))} value={props.on || HERE} onChange={(id) => props.onPick(id === HERE ? "" : id)} />;
}

/** Before the first snapshot: what is being reached, and what to do when it cannot be. `far`: another computer, by name. */
function Waiting(props: { desk: Desk; updates?: Updates; far?: string; /** A phone's: the computers it follows, while none answers. */ onHosts?: () => void }) {
  const word = (): ReturnType<typeof linkSaid> => (props.far ? { title: props.far, body: (props.desk.link() === "down" && props.desk.trouble?.() ? troubleWord[props.desk.trouble()!] : null) ?? farWord[props.desk.link()] } : linkSaid(props.desk));
  const busy = () => props.desk.link() === "connecting" || props.desk.starting() === "now" || props.desk.replacing() === "now";
  return (
    <View class="flex-1">
      <View class="flex-1 items-center justify-center gap-3" style={{ backgroundColor: token("background"), padding: 32 }} accessibilityLiveRegion="polite">
        <View class="flex-row items-center gap-2">
          <Glyph status={busy() ? "planned" : "held"} />
          <Text style={{ ...type.title, color: token("foreground") }}>{word().title}</Text>
        </View>
        <Text style={{ ...type.body, color: token("muted-foreground"), textAlign: "center", maxWidth: 440 }}>{word().body}</Text>
        <If when={word().detail}>
          <View selectable style={{ maxWidth: 440 }}>
            <Text style={{ ...type.caption, ...num, color: token("foreground-secondary") }}>{word().detail}</Text>
          </View>
        </If>
        <If when={word().detail}>
          <WhyNot desk={props.desk} />
        </If>
        <If when={props.desk.link() === "down" && !busy() ? props.desk.start() : null}>{(start) => <Button kind="primary" label="启动 daemon" onPress={() => start()()} />}</If>
        <If when={props.desk.link() === "daemon_old" && !busy() ? props.desk.replace() : null}>{(replace) => <Button kind="primary" label="换成新的" onPress={() => replace()()} />}</If>
        <If when={props.desk.link() === "app_old" && props.updates?.on ? props.updates : null}>
          {(u) => (
            <View style={{ width: "100%", maxWidth: 440, paddingVertical: 8 }}>
              <UpdateLine updates={u()} />
            </View>
          )}
        </If>
        <Meta>{props.desk.url()}</Meta>
      </View>
      <If when={props.onHosts}>{(open) => <Foot acts={[{ label: "看连着的电脑", onPress: () => open()() }]} />}</If>
    </View>
  );
}
