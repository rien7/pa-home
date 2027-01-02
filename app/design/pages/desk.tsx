import { Scroll, signal, token, View } from "nsh";
import type { RelayView, Snapshot, TrustView, UpdateView } from "../../../protocol/src/index.ts";
import { Card, CardHead } from "../../components";
import type { Alerts } from "../../data/alerts";
import { type Desk, fixedDesk, type Link } from "../../data/desk";
import { actions, apartWrong, backups, contactsLinking, contactsNone, contactsWrong, diagnostics, firstAgent, firstRun, fresh, journalWrong, lifeDown, memory, memoryUntouched, messages, mini, models, oneRemoved, ownValues, ownValuesWrong, pairing, pluginsWrong, projectsUntouched, quotaShort, relayed, runtimesBusy, runtimesNone, runtimesWrong, settingsOwn, templated, usual, restarting, codePlugin, phones } from "../../data/fixture";
import { extensionHost } from "../../data/extensions";
import { notesDesk, notesExtended, playedShop, sourced, troubled } from "../../data/field-notes";
import { fixedUpdates, type UpdateState } from "../../data/update";
import { type HostState, type Hosts, mergedDesk } from "../../data/hosts";
import { ui } from "../../screens/Extensions";
import { AddHost, AtRelay } from "../../screens/Hosts";
import { heldChange } from "../../screens/hold";
import { Approve, Packages } from "../../screens/Packages";
import { oneOf, PluginPage } from "../../screens/Plugin";
import { Phones } from "../../screens/Phones";
import { Moving, type Nav, Root } from "../../screens/Root";
import { Extensions } from "../../screens/Shop";
import { HostUpdateLine, UpdateCard } from "../../screens/Update";
import { definePage, defineParams } from "../seji";

const which = defineParams({
  data: {
    type: "select",
    label: "Data",
    labelZh: "数据",
    default: "usual",
    options: [
      { value: "usual", label: "A working day", labelZh: "平常的一天" },
      { value: "fresh", label: "Just started", labelZh: "刚启动" },
      { value: "down", label: "One agent down", labelZh: "一个 agent 没起来" },
      { value: "link", label: "Daemon unreachable", labelZh: "daemon 断了" },
      { value: "never", label: "Never reached", labelZh: "还没连上过" },
      { value: "nodaemon", label: "The daemon did not start", labelZh: "daemon 没能启动" },
      { value: "refused", label: "Token refused", labelZh: "口令不对" },
      { value: "busy", label: "Runtimes at work", labelZh: "运行时忙着" },
      { value: "wrong", label: "Runtimes with problems", labelZh: "运行时出了问题" },
      { value: "none", label: "No runtime", labelZh: "一个运行时都没有" },
      { value: "first", label: "First run", labelZh: "第一次打开" },
      { value: "first_agent", label: "First run, ready for an agent", labelZh: "第一次打开，该建 agent 了" },
      { value: "removed", label: "One agent removed", labelZh: "移除过一个 agent" },
      { value: "templated", label: "Templates", labelZh: "有模板" },
      { value: "linking", label: "Messengers being connected", labelZh: "正在接消息平台" },
      { value: "unlinked", label: "No messenger", labelZh: "没接消息平台" },
      { value: "broken", label: "Messengers with problems", labelZh: "消息平台出了问题" },
      { value: "apart", label: "Conversations with others, in every state", labelZh: "和别人的对话各种状态" },
      { value: "servers", label: "Plugins with problems", labelZh: "插件出了问题" },
      { value: "short", label: "Limits running out", labelZh: "额度快用完" },
      { value: "values", label: "Values of a project's own", labelZh: "项目里单独填了值" },
      { value: "values_wrong", label: "Values of a project's own that do not do", labelZh: "项目里单独的值不管用" },
      { value: "untouched", label: "Projects that may stand elsewhere by now", labelZh: "有项目的现状可能过时" },
      { value: "journal", label: "Turns that went wrong", labelZh: "有些轮没做成" },
      { value: "own", label: "Settings of the owner's own", labelZh: "自己改过的设置" },
      { value: "old", label: "Daemon too old", labelZh: "daemon 版本旧" },
      { value: "renew", label: "Daemon being replaced", labelZh: "正在换 daemon" },
      { value: "stale", label: "Daemon not replaced", labelZh: "daemon 没换成" },
    ],
  },
});

const unmet: Record<string, Link> = { never: "down", nodaemon: "down", refused: "refused", old: "daemon_old", renew: "daemon_old", stale: "daemon_old" };
const data: Record<string, Snapshot> = { usual, fresh, down: lifeDown, link: usual, apart: apartWrong, busy: runtimesBusy, wrong: runtimesWrong, none: runtimesNone, first: firstRun, first_agent: firstAgent, removed: oneRemoved, linking: contactsLinking, unlinked: contactsNone, broken: contactsWrong, servers: pluginsWrong, short: quotaShort, own: settingsOwn, untouched: projectsUntouched, journal: journalWrong, templated, values: ownValues, values_wrong: ownValuesWrong };
const deskOf = (d: string): Desk => {
  const notes = d === "fresh" ? Object.fromEntries(Object.keys(memory).map((a) => [a, { project: a, notes: [], findings: [] }])) : d === "down" ? { "home:work": memory["home:work"]! } : d === "untouched" ? memoryUntouched : memory;
  const desk = fixedDesk(data[d] ?? usual, messages, notes, models, d === "link" ? null : diagnostics, d === "fresh" ? [] : d === "link" ? null : actions, d === "fresh" ? [] : d === "link" ? null : backups);
  if (unmet[d]) return { ...desk, snapshot: () => null, link: () => unmet[d]!, url: () => "http://127.0.0.1:4319", protocol: () => 1, start: () => () => {}, replace: () => () => {}, replacing: () => (d === "renew" ? "now" : d === "stale" ? { ok: false, why: "failed", detail: "the daemon (4242) did not end in 25 seconds" } : null), starting: () => (d === "never" ? "now" : unmet[d] === "daemon_old" ? null : { ok: false, why: "failed", detail: "it did not come up; see /home/owner/.pa-home/daemon.log" }) };
  if (d === "own") return { ...desk, replace: () => () => {} };
  return d === "link" ? { ...desk, link: () => "down", url: () => "http://127.0.0.1:4319", start: () => () => {} } : desk;
};
/** The owner was never asked about notifications. */
const unasked: Alerts = { permission: () => "default", request: () => {}, onOpen: () => {} };
/** Two computers; `down`: the other cannot be reached. */
const two = (here: Snapshot, link: Link, trouble?: "relay" | "away"): Hosts => {
  const all: HostState[] = [
    { key: "", name: "这台电脑", desk: { ...fixedDesk(here, messages, memory, models, diagnostics, actions, backups), url: () => "http://127.0.0.1:4319" } },
    { key: "h1", name: "家里的 Mac mini", desk: { ...fixedDesk(mini, {}, {}, models, null, [], []), link: () => link, url: () => "http://127.0.0.1:4320" } },
    ...(trouble ? [{ key: "h2", name: "书房的台式机", relay: "relay.example.com", desk: { ...fixedDesk(mini), snapshot: () => null, link: () => "down" as const, trouble: () => trouble } }] : []),
  ];
  return { all: () => all, add: async () => ({ ok: false, why: "unreachable" }), addByLine: async () => ({ ok: false, why: "away" }), rename: () => {}, remove: () => {} };
};
const hosted = (nav: Nav, link: Link = "live", here: Snapshot = usual, trouble?: "relay" | "away") => {
  const hosts = two(here, link, trouble);
  return which.frame(() => <Root desk={mergedDesk(hosts)} hosts={hosts} nav={nav} />);
};
const RELAY_STATES = [undefined, "connecting", "open", "unreachable", "key", "replaced", "busy"] as const;
/** Those that read otherwise where a hub lets it in. */
const HUB_STATES = ["open", "unreachable", "key", "taken", "hub_old", "hub_new"] as const;
const RelayStates = (props: { of: readonly (RelayView["state"] | undefined)[]; by: RelayView["by"] }) => (
  <View class="flex-1 gap-4" style={{ padding: 24, backgroundColor: token("background") }}>
    <Each of={[...props.of]}>{(state) => <AtRelay desk={fixedDesk(usual)} s={{ ...usual, ...(state() ? { relay: { ...relayed.relay!, by: props.by, state: state()! } } : {}) }} />}</Each>
  </View>
);
/** A phone that rings, in every state: no hub, none yet, the form, how each kind of phone comes to it, and none that rings now. */
const PHONE_STATES: { s: Snapshot; open?: Parameters<typeof Phones>[0]["open"] }[] = [
  { s: relayed },
  { s: { ...phones, pushTargets: [] } },
  { s: { ...phones, pushTargets: [] }, open: { form: true } },
  { s: phones, open: { shown: 1 } },
  { s: phones, open: { shown: 2, phone: "iphone" } },
  { s: { ...phones, relay: { ...phones.relay!, state: "unreachable" } } },
  { s: { ...phones, pushRefused: true } },
  { s: { ...phones, pushTargets: [], pushRefused: true } },
  { s: { ...phones, relay: relayed.relay } },
];
const PhoneStates = () => (
  <View class="flex-1 gap-4" style={{ padding: 24, backgroundColor: token("background") }}>
    <Each of={PHONE_STATES}>{(x) => <Phones desk={fixedDesk(x().s)} s={x().s} onHosts={() => {}} open={x().open} />}</Each>
  </View>
);
const RelayForms = () => {
  const hosts = two(relayed, "live");
  return (
    <View class="flex-1 gap-4" style={{ padding: 24, backgroundColor: token("background") }}>
      <Card pad={20}>
        <AddHost hosts={hosts} relayed onDone={() => {}} />
      </Card>
      <AtRelay desk={fixedDesk(relayed)} s={relayed} open="" />
      <AtRelay desk={fixedDesk(relayed)} s={relayed} open="pac_synthetic" />
    </View>
  );
};
/** With the example extension; `more`: and others that do not do well. */
const extended = (nav: Nav, d = "usual", more: Parameters<typeof notesExtended>[1] = []) =>
  which.frame(() => {
    const desk = notesDesk(deskOf(d));
    return <Root desk={desk} extended={notesExtended(desk, more)} nav={nav} />;
  });
const newer = { version: "1.1.0", notes: "提醒可以按周重复了\n搬 agent 时能看到传了多少\n修好了窄窗口里日志挤在一起", url: "https://example.com/pa-home-1.1.0-linux-x86_64.tar.gz", canInstall: true };
const UPDATES: (UpdateState | null)[] = [
  { at: "found", to: newer },
  { at: "getting", to: newer, share: 0.42 },
  { at: "got", to: newer },
  { at: "onquit", to: { ...newer, notes: undefined } },
  { at: "failed", doing: "get", detail: "the download stopped: connection reset", to: { ...newer, notes: undefined } },
  { at: "found", to: { ...newer, notes: undefined, canInstall: false } },
  { at: "latest", when: new Date(2026, 11, 29, 9, 5).getTime() },
  null,
];
/** The card of the app's updates, in every state. */
const updating = () =>
  which.frame(() => (
    <Scroll class="flex-1" contentClass="gap-4" contentStyle={{ padding: 24 }} style={{ backgroundColor: token("background") }}>
      <View class="gap-4" style={{ width: "100%", maxWidth: 760 }}>
        <Each of={UPDATES}>{(u) => <UpdateCard updates={fixedUpdates(u())} />}</Each>
      </View>
    </Scroll>
  ));
const at = new Date(2026, 11, 29, 9, 5).getTime();
const hostNewer = { version: "1.1.0", notes: "提醒可以按周重复了\n搬 agent 时能看到传了多少" };
/** Another computer's app and daemon, updated from here, in every state; the last is put in and waits for what is under way. */
const HOST_UPDATES: { update: UpdateView; restarting?: true }[] = [
  { update: { by: "self", newer: hostNewer, lookedAt: at } },
  { update: { by: "app", newer: hostNewer, doing: { step: "app", since: at } } },
  { update: { by: "self", newer: hostNewer, doing: { step: "getting", since: at, share: 0.42 } } },
  { update: { by: "self", newer: hostNewer, doing: { step: "putting", since: at } } },
  { update: { by: "self", newer: hostNewer, doing: { step: "putting", since: at } }, restarting: true },
  { update: { by: "self", newer: hostNewer, failed: { at, step: "putting", detail: "/opt cannot be written" } } },
  { update: { by: "app", lookedAt: at } },
];
const hostUpdating = () =>
  which.frame(() => (
    <Scroll class="flex-1" contentClass="gap-4" contentStyle={{ padding: 24 }} style={{ backgroundColor: token("background") }}>
      <View class="gap-4" style={{ width: "100%", maxWidth: 760 }}>
        <Each of={HOST_UPDATES}>
          {(x) => {
            const s: Snapshot = { ...mini, host: { ...mini.host, update: x().update, ...(x().restarting ? { restarting: { since: at, by: at + 300_000, waits: { agents: [], runtimes: [] } } } : {}) } };
            return (
              <Card gap={12}>
                <CardHead title="daemon 和版本" />
                <HostUpdateLine desk={fixedDesk(s)} s={s} />
              </Card>
            );
          }}
        </Each>
      </View>
    </Scroll>
  ));
/** The whole app with a newer one to be had; `old`: the daemon is ahead of it. */
const withUpdate = (nav: Nav, old = false) =>
  which.frame(() => {
    const desk = fixedDesk(usual, messages, memory, models);
    return <Root desk={old ? { ...desk, snapshot: () => null, link: () => "app_old", protocol: () => 99, url: () => "http://127.0.0.1:4319" } : desk} updates={fixedUpdates(UPDATES[0]!)} nav={nav} />;
  });
/** After an update: the daemon left running is replaced. `off`: it is down meanwhile, or did not come back. */
const replaced = (how: "waits" | "older" | "ends" | "failed" | "lost") =>
  which.frame(() => {
    const desk = fixedDesk(how === "waits" ? restarting : { ...usual, host: { ...usual.host, versions: { ...usual.host.versions, daemon: "0.9.0" } } }, messages, memory, models);
    const off = how === "ends" || how === "lost";
    const bad = how === "failed" || how === "lost";
    return <Root desk={{ ...desk, url: () => "http://127.0.0.1:4319", replace: () => () => {}, start: () => () => {}, link: () => (off ? "down" : "live"), replacing: () => (bad ? { ok: false, why: "failed", detail: "it did not come up; see /home/owner/.pa-home/daemon.log" } : "now") }} nav={{ section: "now", scope: "all" }} />;
  });
/** The app's extensions and where to get others, by themselves. */
const shopped = (o: { given?: string[]; none?: boolean; more?: typeof troubled; open?: string; typed?: string; shop?: Parameters<typeof playedShop>[2] } = {}) =>
  which.frame(() => {
    const s: Snapshot = { ...usual, settings: { ...usual.settings, sources: o.given ?? sourced.map((x) => x.source) } };
    const desk = fixedDesk(s);
    const extended = o.none ? extensionHost(desk, ui) : notesExtended(desk, o.more ?? []);
    extended.trade(playedShop(desk, extended, o.shop));
    return (
      <Scroll class="flex-1" contentClass="gap-6" contentStyle={{ padding: 24 }} style={{ backgroundColor: token("background") }}>
        <View class="gap-6" style={{ width: "100%", maxWidth: 760 }}>
          <Extensions desk={desk} s={s} extended={extended} open={o.open} typed={o.typed} />
        </View>
      </Scroll>
    );
  });
/** One that works in a directory of the owner's, on a runtime the other computer lacks. */
const withDirectory: Snapshot = { ...usual, agents: usual.agents.map((a) => (a.id === "life" ? { ...a, cwd: "~/life", runtime: "codex" } : a)) };
/** What the owner is shown before a plugin's server may run. */
function Look(props: { desk: Desk }) {
  const t = signal<TrustView | null>(null);
  void props.desk.trust("work", "field-notes", "local").then((x) => t.set(x));
  return (
    <View class="flex-1" style={{ padding: 24, backgroundColor: token("background") }}>
      <Card>
        <If when={t()}>{(x) => <Approve t={x()} onRun={() => {}} onLater={() => {}} />}</If>
      </Card>
    </View>
  );
}
/** Plugins with code of their own: one not approved yet, from a source, with what the source has. */
const withCode: Snapshot = { ...pluginsWrong, plugins: [], settings: { ...pluginsWrong.settings, sources: ["https://plugins.example.com/index.json"] } };
function CodeFrame() {
  const desk = fixedDesk(withCode);
  return (
    <Scroll class="flex-1" contentClass="gap-6" contentStyle={{ padding: 24 }} style={{ backgroundColor: token("background") }}>
      <View style={{ width: "100%", maxWidth: 760 }}>
        <Packages desk={desk} s={withCode} agents={withCode.agents} onRemove={() => {}} send={async () => true} code="lody" />
      </View>
    </Scroll>
  );
}
/** One agent's settings of it, its code approved: a workspace picked from what the code lists. */
const approved: Snapshot = { ...withCode, packages: withCode.packages.map((p) => (p.id === "lody" ? codePlugin(true) : p)), uses: withCode.uses.map((u) => (u.package === "lody" ? { ...u, values: ["LODY_WORKSPACE"], shown: { LODY_WORKSPACE: "ws-team" } } : u)) };
function SettingsFrame() {
  const desk = fixedDesk(approved);
  return (
    <View class="flex-1" style={{ backgroundColor: token("background") }}>
      <PluginPage desk={desk} one={oneOf(approved, { plugin: "package", agent: "work", name: "lody" })!} held={heldChange()} send={async () => true} failed={null} onBack={() => {}} open="LODY_WORKSPACE@" />
    </View>
  );
}
const screen = (nav: Nav, d?: "values" | "values_wrong" | "usual" | "fresh" | "down" | "link" | "never" | "nodaemon" | "refused" | "old" | "renew" | "stale" | "busy" | "wrong" | "none" | "first" | "first_agent" | "removed" | "linking" | "unlinked" | "broken" | "apart" | "servers" | "short" | "own" | "untouched" | "journal" | "templated") => which.frame((p) => <Root desk={deskOf(p.data)} alerts={p.data === "fresh" || p.data === "own" ? unasked : undefined} nav={nav} />, d ? { data: d } : undefined);

export default definePage({
  title: "App",
  titleZh: "应用",
  description: "The real screens (app/screens) on synthetic snapshots of the protocol. What the daemon sends is what these render; the center page is the exploration they came from.",
  descriptionZh: "真实的页面（app/screens），喂的是按协议形状写的合成快照。daemon 发来什么，这里就怎么显示；center 页是它们的来历。",
  frames: [
    { id: "now", title: "Now", titleZh: "现在", size: [1280, 900], category: "usage", ...screen({ section: "now", scope: "all" }) },
    { id: "agent", title: "One agent", titleZh: "一个 agent", size: [1280, 900], category: "usage", ...screen({ section: "now", scope: "work" }) },
    { id: "agent-apart", title: "One agent · conversations with others", titleZh: "一个 agent · 和别人的对话", size: [1280, 900], category: "state", ...screen({ section: "now", scope: "work" }, "apart") },
    { id: "ask", title: "An ask, from its notification", titleZh: "从通知打开的一件事", size: [1280, 900], category: "usage", ...screen({ section: "now", scope: "work", ask: { agent: "work", id: "k2" } }) },
    { id: "tasks", title: "Tasks", titleZh: "任务", size: [1280, 900], category: "usage", ...screen({ section: "tasks", scope: "all" }) },
    { id: "tasks-list", title: "Tasks · a list where a table has no room", titleZh: "任务 · 放不下表格时是列表", size: [900, 900], category: "usage", ...screen({ section: "tasks", scope: "all" }) },
    { id: "task", title: "A task", titleZh: "一个任务", size: [1280, 900], category: "usage", ...screen({ section: "tasks", scope: "all", task: { agent: "work", id: "t2" } }) },
    { id: "journal", title: "Journal", titleZh: "日志", size: [1280, 900], category: "usage", ...screen({ section: "journal", scope: "all" }) },
    { id: "journal-wrong", title: "Journal · failures that came back", titleZh: "日志 · 反复没做成", size: [1280, 1100], category: "state", ...screen({ section: "journal", scope: "all" }, "journal") },
    { id: "journal-abandoned", title: "Journal · a turn left in the middle", titleZh: "日志 · 停在半路的一轮", size: [1280, 900], category: "state", ...screen({ section: "journal", scope: "work", turn: { agent: "work", id: "u8b" } }, "journal") },
    { id: "journal-narrow", title: "Journal · a turn, on a phone", titleZh: "日志 · 一轮，手机上", size: [390, 844], category: "usage", ...screen({ section: "journal", scope: "all", turn: { agent: "work", id: "u8" } }) },
    { id: "streams-at", title: "Conversations · led to a message", titleZh: "对话 · 从日志过来", size: [1280, 900], category: "usage", ...screen({ section: "streams", scope: "work", stream: { agent: "work", id: "chat", seq: 36 } }) },
    { id: "streams-dm", title: "Conversations · with someone else", titleZh: "对话 · 和别人的", size: [1280, 900], category: "usage", ...screen({ section: "streams", scope: "work", stream: { agent: "work", id: "feishu-ann" } }) },
    { id: "streams-group", title: "Conversations · a group", titleZh: "对话 · 群", size: [1280, 900], category: "usage", ...screen({ section: "streams", scope: "work", stream: { agent: "work", id: "design-review" } }) },
    { id: "streams-all", title: "Conversations · all agents", titleZh: "对话 · 所有 agent", size: [1280, 900], category: "usage", ...screen({ section: "streams", scope: "all" }) },
    { id: "streams-narrow-open", title: "Conversations · one opened, on a phone", titleZh: "对话 · 点开一个，手机上", size: [390, 844], category: "usage", ...screen({ section: "streams", scope: "work", stream: { agent: "work", id: "chat" } }) },
    { id: "streams-narrow", title: "Conversations · on a phone", titleZh: "对话 · 手机上", size: [390, 844], category: "usage", ...screen({ section: "streams", scope: "work" }) },
    { id: "actions", title: "Journal · what you did", titleZh: "日志 · 你做的", size: [1280, 900], category: "usage", ...screen({ section: "journal", scope: "all", mine: true }) },
    { id: "actions-none", title: "Journal · you did nothing yet", titleZh: "日志 · 你还没做过什么", size: [1280, 500], category: "state", ...screen({ section: "journal", scope: "all", mine: true }, "fresh") },
    { id: "actions-link", title: "Journal · what you did, unreachable", titleZh: "日志 · 你做的，daemon 断了", size: [1280, 500], category: "state", ...screen({ section: "journal", scope: "all", mine: true }, "link") },
    { id: "actions-narrow", title: "Journal · what you did, on a phone", titleZh: "日志 · 你做的，手机上", size: [390, 1100], category: "usage", ...screen({ section: "journal", scope: "life", mine: true }) },
    { id: "streams", title: "Conversations", titleZh: "对话", size: [1280, 900], category: "usage", ...screen({ section: "streams", scope: "work" }) },
    { id: "memory", title: "Memory", titleZh: "记忆", size: [1280, 900], category: "usage", ...screen({ section: "memory", scope: "work" }) },
    { id: "memory-all", title: "Memory · all agents", titleZh: "记忆 · 所有 agent", size: [1280, 900], category: "usage", ...screen({ section: "memory", scope: "all" }) },
    { id: "projects", title: "Projects", titleZh: "项目", size: [1280, 900], category: "usage", ...screen({ section: "projects", scope: "all" }) },
    { id: "projects-untouched", title: "Projects · some may stand elsewhere by now", titleZh: "项目 · 有的现状可能过时", size: [1280, 900], category: "state", ...screen({ section: "projects", scope: "all" }, "untouched") },
    { id: "projects-none", title: "Projects · none yet", titleZh: "项目 · 还没有", size: [1280, 600], category: "state", ...screen({ section: "projects", scope: "all" }, "fresh") },
    { id: "projects-new", title: "Projects · a new one", titleZh: "项目 · 新建", size: [1280, 1000], category: "usage", ...screen({ section: "projects", scope: "all", making: { name: "阳台改造", agents: ["life"] } }) },
    { id: "projects-narrow", title: "Projects · on a phone", titleZh: "项目 · 手机上", size: [390, 1100], category: "usage", ...screen({ section: "projects", scope: "all", making: { agents: ["life"] } }) },
    { id: "project", title: "A project", titleZh: "一个项目", size: [1280, 900], category: "usage", ...screen({ section: "projects", scope: "all", project: "p-move" }) },
    { id: "project-writing", title: "A project · the owner writes where it stands", titleZh: "一个项目 · 你在改现状", size: [1280, 1000], category: "state", ...screen({ section: "projects", scope: "all", project: "p-move", writing: true }) },
    { id: "project-untouched", title: "A project · nobody wrote for long where it stands", titleZh: "一个项目 · 现状很久没更新", size: [1280, 900], category: "state", ...screen({ section: "projects", scope: "all", project: "p-move" }, "untouched") },
    { id: "project-new", title: "A project · nothing written yet", titleZh: "一个项目 · 还什么都没写", size: [1280, 700], category: "state", ...screen({ section: "projects", scope: "all", project: "p-bids" }) },
    { id: "project-own", title: "A project · a server has a key of its own there", titleZh: "一个项目 · 服务器在这里有单独的值", size: [1280, 900], category: "state", ...screen({ section: "projects", scope: "all", project: "p-bids" }, "values") },
    { id: "project-own-wrong", title: "A project · values of its own that do not do", titleZh: "一个项目 · 单独的值不管用", size: [1280, 900], category: "state", ...screen({ section: "projects", scope: "all", project: "p-bids" }, "values_wrong") },
    { id: "project-own-narrow", title: "A project · values of its own, on a phone", titleZh: "一个项目 · 单独的值，手机上", size: [390, 1100], category: "state", ...screen({ section: "projects", scope: "all", project: "p-bids" }, "values") },
    { id: "plugins-own", title: "Plugins · values of their own on a project, private by default", titleZh: "插件 · 单独的值，默认私密", size: [1280, 1500], category: "state", ...screen({ section: "plugins", scope: "work" }, "values_wrong") },
    { id: "plugin-page", title: "A plugin's page · its values, everywhere and on each project", titleZh: "一个插件 · 平时和各个项目里的值", size: [1280, 1400], category: "usage", ...screen({ section: "plugins", scope: "work", given: { plugin: "server", agent: "work", name: "tracker" } }, "values_wrong") },
    { id: "plugin-page-value", title: "A plugin's page · a project's value being given", titleZh: "一个插件 · 填一个项目里的值", size: [1280, 1500], category: "usage", ...screen({ section: "plugins", scope: "work", given: { plugin: "server", agent: "work", name: "tracker" }, value: "X-Key@p-bids" }, "values_wrong") },
    { id: "plugin-page-connection", title: "A plugin's page · its connection being changed", titleZh: "一个插件 · 改连接", size: [1280, 1600], category: "usage", ...screen({ section: "plugins", scope: "work", given: { plugin: "server", agent: "work", name: "tracker" }, connecting: "https://mcp.example.org/tracker" }, "values") },
    { id: "plugin-page-package", title: "A plugin's page · an installed one", titleZh: "一个插件 · 装上的插件", size: [1280, 1400], category: "usage", ...screen({ section: "plugins", scope: "work", given: { plugin: "package", agent: "work", name: "field-notes" } }, "values_wrong") },
    { id: "plugin-page-narrow", title: "A plugin's page · on a phone", titleZh: "一个插件 · 手机上", size: [390, 1900], category: "usage", ...screen({ section: "plugins", scope: "work", given: { plugin: "server", agent: "work", name: "tracker" } }, "values_wrong") },
    { id: "project-away", title: "A project · put away", titleZh: "一个项目 · 收起来了", size: [1280, 700], category: "state", ...screen({ section: "projects", scope: "all", project: "p-trip" }) },
    { id: "project-narrow", title: "A project · on a phone", titleZh: "一个项目 · 手机上", size: [390, 1100], category: "usage", ...screen({ section: "projects", scope: "all", project: "p-move" }) },
    { id: "project-todo", title: "A project · an item is being changed", titleZh: "一个项目 · 你在改一件待办", size: [1280, 1100], category: "state", ...screen({ section: "projects", scope: "all", project: "p-move", todo: "t-visit" }) },
    { id: "memory-home", title: "Memory · an agent's own todos and plugins", titleZh: "记忆 · agent 自己的待办和插件", size: [1280, 900], category: "usage", ...screen({ section: "memory", scope: "life" }) },
    { id: "owner-narrow", title: "What is about the owner · on a phone", titleZh: "我 · 手机上", size: [390, 1300], category: "usage", ...screen({ section: "projects", scope: "all", project: "owner" }) },
    { id: "owner", title: "What is about the owner", titleZh: "我", size: [1280, 700], category: "usage", ...screen({ section: "projects", scope: "all", project: "owner" }) },
    { id: "projects-hosts", title: "Projects · two computers", titleZh: "项目 · 两台电脑", size: [1280, 1100], category: "usage", ...hosted({ section: "projects", scope: "all", making: { host: "h1", name: "鱼缸" } }) },
    { id: "grants", title: "Grants", titleZh: "授权", size: [1280, 900], category: "usage", ...screen({ section: "grants", scope: "all" }) },
    { id: "reminders", title: "Reminders", titleZh: "提醒", size: [1280, 1560], category: "usage", ...screen({ section: "reminders", scope: "all" }) },
    { id: "runtimes", title: "Runtimes", titleZh: "运行时", size: [1280, 900], category: "usage", ...screen({ section: "runtimes", scope: "all" }) },
    { id: "runtimes-install", title: "Runtimes · what an install runs", titleZh: "运行时 · 安装前先看", size: [1280, 900], category: "usage", ...screen({ section: "runtimes", scope: "all", runtime: "opencode" }) },
    { id: "runtimes-busy", title: "Runtimes · installing, signing in", titleZh: "运行时 · 在装、在登录", size: [1280, 900], category: "state", ...screen({ section: "runtimes", scope: "all" }, "busy") },
    { id: "runtimes-wrong", title: "Runtimes · problems", titleZh: "运行时 · 出了问题", size: [1280, 900], category: "state", ...screen({ section: "runtimes", scope: "all" }, "wrong") },
    { id: "runtimes-none", title: "Runtimes · none yet", titleZh: "运行时 · 一个都没有", size: [1280, 900], category: "state", ...screen({ section: "runtimes", scope: "all" }, "none") },
    { id: "runtimes-narrow", title: "Runtimes · on a phone", titleZh: "运行时 · 手机上", size: [390, 844], category: "usage", ...screen({ section: "runtimes", scope: "all" }, "busy") },
    { id: "first", title: "First run", titleZh: "第一次打开", size: [1280, 900], category: "state", ...screen({ section: "now", scope: "all" }, "first") },
    { id: "first-agent", title: "First run · the first agent", titleZh: "第一次打开 · 建第一个 agent", size: [1280, 1200], category: "state", ...screen({ section: "now", scope: "all" }, "first_agent") },
    { id: "first-narrow", title: "First run · on a phone", titleZh: "第一次打开 · 手机上", size: [390, 844], category: "state", ...screen({ section: "now", scope: "all" }, "first") },
    { id: "agent-new", title: "New agent", titleZh: "新 agent", size: [1280, 1100], category: "usage", ...screen({ section: "agent", scope: "all" }, "removed") },
    { id: "agent-like", title: "New agent · like another", titleZh: "新 agent · 照着另一个", size: [1280, 1700], category: "usage", ...screen({ section: "agent", scope: "all", like: "work" }, "templated") },
    { id: "agent-edit", title: "An agent's settings", titleZh: "agent 的设置", size: [1280, 1500], category: "usage", ...screen({ section: "agent", scope: "work", edit: "work" }) },
    { id: "agent-narrow", title: "New agent · on a phone", titleZh: "新 agent · 手机上", size: [390, 1100], category: "usage", ...screen({ section: "agent", scope: "all" }) },
    { id: "contacts", title: "Contacts", titleZh: "联系人", size: [1280, 1400], category: "usage", ...screen({ section: "contacts", scope: "all" }) },
    { id: "contacts-note", title: "Contacts · what the agent keeps of one", titleZh: "联系人 · agent 记下的关于一个人的事", size: [1280, 1100], category: "usage", ...screen({ section: "contacts", scope: "work", contacts: { note: "Ann" } }) },
    { id: "contacts-note-narrow", title: "Contacts · what the agent keeps of one, on a phone", titleZh: "联系人 · 关于一个人的事 · 手机上", size: [390, 1300], category: "usage", ...screen({ section: "contacts", scope: "work", contacts: { note: "Ann" } }) },
    { id: "contacts-note-none", title: "Contacts · nothing kept of one yet", titleZh: "联系人 · 关于一个人还没记什么", size: [1280, 1100], category: "state", ...screen({ section: "contacts", scope: "work", contacts: { note: "设计组助理" } }) },
    { id: "contacts-none", title: "Contacts · nothing connected", titleZh: "联系人 · 什么都没接", size: [1280, 900], category: "state", ...screen({ section: "contacts", scope: "work", contacts: { bridge: "telegram" } }, "unlinked") },
    { id: "contacts-lark", title: "Contacts · a Feishu app being given", titleZh: "联系人 · 正在接飞书应用", size: [1280, 1000], category: "state", ...screen({ section: "contacts", scope: "work", contacts: { bridge: "lark" } }, "unlinked") },
    { id: "contacts-linking", title: "Contacts · connecting", titleZh: "联系人 · 正在接", size: [1280, 1700], category: "state", ...screen({ section: "contacts", scope: "all" }, "linking") },
    { id: "contacts-wrong", title: "Contacts · problems", titleZh: "联系人 · 出了问题", size: [1280, 1500], category: "state", ...screen({ section: "contacts", scope: "all" }, "broken") },
    { id: "contacts-edit", title: "Contacts · adding one", titleZh: "联系人 · 加一个人", size: [1280, 1100], category: "usage", ...screen({ section: "contacts", scope: "work", contacts: { form: { agent: "work", from: "telegram:100200302", name: "周予", description: "", kind: "person", telegram: "100200302", rest: [] } } }) },
    { id: "contacts-edit-agent", title: "Contacts · adding another agent's bot", titleZh: "联系人 · 加一个别人的 agent", size: [1280, 1100], category: "usage", ...screen({ section: "contacts", scope: "work", contacts: { form: { agent: "work", name: "设计组", description: "设计组的 agent，约评审时间", kind: "agent", telegram: "@design_team_bot", rest: [] } } }) },
    { id: "contacts-narrow", title: "Contacts · on a phone", titleZh: "联系人 · 手机上", size: [390, 1300], category: "usage", ...screen({ section: "contacts", scope: "work" }, "linking") },
    { id: "plugins", title: "Plugins", titleZh: "插件", size: [1280, 900], category: "usage", ...screen({ section: "plugins", scope: "all" }) },
    { id: "plugins-wrong", title: "Plugins · problems", titleZh: "插件 · 出了问题", size: [1280, 2550], category: "state", ...screen({ section: "plugins", scope: "all" }, "servers") },
    { id: "plugins-add", title: "Plugins · adding one", titleZh: "插件 · 接一个", size: [1280, 1100], category: "usage", ...screen({ section: "plugins", scope: "work", plugin: { agent: "work", name: "tracker", at: "https://mcp.example.com/tracker", values: [{ name: "X-Key", value: "synthetic" }], ask: "writes", private: false } }, "fresh") },
    { id: "plugins-none", title: "Plugins · none yet", titleZh: "插件 · 还没有", size: [1280, 800], category: "state", ...screen({ section: "plugins", scope: "all" }, "fresh") },
    { id: "plugins-approve", title: "Plugins · what one runs", titleZh: "插件 · 它要运行什么", size: [760, 420], category: "state", ...which.frame((p) => <Look desk={deskOf(p.data)} />) },
    { id: "plugins-code", title: "Plugins · code of its own, and the hub", titleZh: "插件 · 带代码的插件和插件中心", size: [808, 1500], category: "state", render: () => <CodeFrame /> },
    { id: "plugins-settings", title: "Plugins · its settings in one agent", titleZh: "插件 · 在一个 agent 里的设置", size: [808, 1000], category: "state", render: () => <SettingsFrame /> },
    { id: "plugins-narrow", title: "Plugins · on a phone", titleZh: "插件 · 手机上", size: [390, 1500], category: "usage", ...screen({ section: "plugins", scope: "work" }, "servers") },
    { id: "extension", title: "An extension's page", titleZh: "扩展加的一页", size: [1280, 900], category: "usage", ...extended({ section: "x:field-notes.list", scope: "work" }) },
    { id: "extension-login", title: "An extension's page · sign in first", titleZh: "扩展加的一页 · 要先登录", size: [1280, 900], category: "state", ...extended({ section: "x:field-notes.list", scope: "work" }, "servers") },
    { id: "extension-broken", title: "An extension's page · it broke", titleZh: "扩展加的一页 · 出错了", size: [1280, 900], category: "state", ...extended({ section: "x:broken", scope: "all" }, "usual", troubled) },
    { id: "extension-narrow", title: "An extension's page · on a phone", titleZh: "扩展加的一页 · 手机上", size: [390, 844], category: "usage", ...extended({ section: "x:field-notes.list", scope: "work" }) },
    { id: "now-extended", title: "Now · with cards of extensions", titleZh: "现在 · 有扩展加的卡片", size: [1280, 1500], category: "usage", ...extended({ section: "now", scope: "all" }, "usual", troubled) },
    { id: "plugins-extensions", title: "Plugins · the app's extensions", titleZh: "插件 · 应用的扩展", size: [1280, 1500], category: "state", ...extended({ section: "plugins", scope: "all" }, "usual", troubled) },
    { id: "extensions", title: "Extensions · from sources", titleZh: "扩展 · 从来源装", size: [820, 1150], category: "usage", ...shopped({ more: troubled }) },
    { id: "extensions-ask", title: "Extensions · before one goes in", titleZh: "扩展 · 装之前", size: [820, 760], category: "usage", ...shopped({ given: [sourced[0]!.source], open: `${sourced[0]!.source} org.example.tides` }) },
    { id: "extensions-none", title: "Extensions · nothing yet", titleZh: "扩展 · 什么都没有", size: [820, 420], category: "state", ...shopped({ given: [], none: true }) },
    { id: "extensions-narrow", title: "Extensions · on a phone", titleZh: "扩展 · 手机上", size: [390, 1350], category: "usage", ...shopped({ open: `${sourced[0]!.source} org.example.tides` }) },
    { id: "usage", title: "Usage", titleZh: "用量", size: [1280, 900], category: "usage", ...screen({ section: "usage", scope: "all" }) },
    { id: "usage-short", title: "Usage · running out", titleZh: "用量 · 快用完了", size: [1280, 900], category: "state", ...screen({ section: "usage", scope: "all" }, "short") },
    { id: "usage-none", title: "Usage · nothing yet", titleZh: "用量 · 还没有", size: [1280, 900], category: "state", ...screen({ section: "usage", scope: "all" }, "fresh") },
    { id: "usage-narrow", title: "Usage · on a phone", titleZh: "用量 · 手机上", size: [390, 1100], category: "usage", ...screen({ section: "usage", scope: "all" }, "short") },
    { id: "usage-cost", title: "Usage · a runtime that says its price", titleZh: "用量 · 报价钱的运行时", size: [1280, 1000], category: "state", ...screen({ section: "usage", scope: "all" }, "journal") },
    { id: "now-deaf", title: "Now · messengers nothing comes through", titleZh: "现在 · 消息平台收不到", size: [1280, 900], category: "state", ...screen({ section: "now", scope: "all" }, "broken") },
    { id: "now-short", title: "Now · a limit running out", titleZh: "现在 · 额度快用完", size: [1280, 900], category: "state", ...screen({ section: "now", scope: "all" }, "short") },
    { id: "settings", title: "Settings", titleZh: "设置", size: [1280, 2120], category: "usage", ...screen({ section: "settings", scope: "all" }) },
    { id: "settings-own", title: "Settings · changed", titleZh: "设置 · 自己改过", size: [1280, 2270], category: "state", ...screen({ section: "settings", scope: "all" }, "own") },
    { id: "settings-narrow", title: "Settings · on a phone", titleZh: "设置 · 手机上", size: [390, 2660], category: "usage", ...screen({ section: "settings", scope: "all" }, "own") },
    { id: "update", title: "The app's updates · every state", titleZh: "应用更新 · 各种情况", size: [820, 1150], category: "state", ...updating() },
    { id: "host-update", title: "Another computer's updates · every state", titleZh: "别的电脑的更新 · 各种情况", size: [820, 940], category: "state", ...hostUpdating() },
    { id: "update-narrow", title: "The app's updates · on a phone", titleZh: "应用更新 · 手机上", size: [390, 1400], category: "usage", ...updating() },
    { id: "now-untouched", title: "Now · projects that may stand elsewhere by now", titleZh: "现在 · 有项目的现状可能过时", size: [1280, 1340], category: "state", ...screen({ section: "now", scope: "all" }, "untouched") },
    { id: "now-behind", title: "Now · a change whose page was left did not work", titleZh: "现在 · 离开页面后，有一件没做成", size: [1280, 900], category: "state", ...screen({ section: "now", scope: "all", behind: [{ title: "「收回 calendar_write」没做成", text: "没收回：这个 agent 现在没在运行" }, { title: "「移除「日历」」没做成", text: "应用里出错了，再试一次" }] }) },
    { id: "now-untouched-narrow", title: "Now · the same, on a phone", titleZh: "现在 · 有项目的现状可能过时，手机上", size: [390, 2660], category: "state", ...screen({ section: "now", scope: "all" }, "untouched") },
    { id: "now-update", title: "Now · a newer app", titleZh: "现在 · 应用有新的", size: [1280, 700], category: "state", ...withUpdate({ section: "now", scope: "all" }) },
    { id: "now-restart", title: "Now · the daemon is replaced after an update", titleZh: "现在 · 更新后在换 daemon", size: [1280, 900], category: "state", ...replaced("waits") },
    { id: "now-restart-older", title: "Now · one that cannot say what it is at", titleZh: "现在 · 旧 daemon 说不出在等什么", size: [1280, 500], category: "state", ...replaced("older") },
    { id: "now-restart-ends", title: "Now · between the two", titleZh: "现在 · 旧的停了新的还没起", size: [1280, 500], category: "state", ...replaced("ends") },
    { id: "now-restart-failed", title: "Now · it was not replaced", titleZh: "现在 · daemon 没换成", size: [1280, 500], category: "state", ...replaced("failed") },
    { id: "now-restart-lost", title: "Now · not replaced, on a phone", titleZh: "现在 · 没换成，也没在运行，手机上", size: [390, 844], category: "state", ...replaced("lost") },
    { id: "now-restart-narrow", title: "Now · being replaced, on a phone", titleZh: "现在 · 在换 daemon，手机上", size: [390, 844], category: "usage", ...replaced("waits") },
    { id: "link-renew", title: "The daemon speaks an older protocol · replaced", titleZh: "daemon 协议旧 · 正在换", size: [820, 560], category: "state", ...screen({ section: "now", scope: "all" }, "renew") },
    { id: "link-stale", title: "The daemon speaks an older protocol · not replaced", titleZh: "daemon 协议旧 · 没换成", size: [820, 560], category: "state", ...screen({ section: "now", scope: "all" }, "stale") },
    { id: "link-app-old", title: "The daemon is ahead of the app", titleZh: "应用比 daemon 旧", size: [820, 560], category: "state", ...withUpdate({ section: "now", scope: "all" }, true) },
    { id: "hosts", title: "Two computers", titleZh: "两台电脑", size: [1280, 1000], category: "usage", ...hosted({ section: "now", scope: "all" }) },
    { id: "hosts-down", title: "Two computers · one out of reach", titleZh: "两台电脑 · 一台连不上", size: [1280, 1000], category: "state", ...hosted({ section: "now", scope: "h1~work" }, "down") },
    { id: "hosts-down-all", title: "Two computers · one out of reach, all agents", titleZh: "两台电脑 · 一台连不上，全部", size: [1280, 1000], category: "state", ...hosted({ section: "now", scope: "all" }, "down") },
    { id: "agent-new-hosts", title: "A new agent · on which computer", titleZh: "新 agent · 在哪台电脑", size: [1280, 1500], category: "usage", ...hosted({ section: "agent", scope: "all" }) },
    { id: "runtimes-hosts", title: "Runtimes · two computers", titleZh: "运行时 · 两台电脑", size: [1280, 1100], category: "usage", ...hosted({ section: "runtimes", scope: "all" }) },
    { id: "agent-move", title: "An agent's settings · to another computer", titleZh: "agent 的设置 · 搬到别的电脑", size: [1280, 1650], category: "usage", ...hosted({ section: "agent", scope: "life", edit: "life" }, "live", withDirectory) },
    { id: "agent-move-taken", title: "To another computer · no room there", titleZh: "搬到别的电脑 · 那边占着", size: [390, 1850], category: "state", ...hosted({ section: "agent", scope: "work", edit: "work" }) },
    { id: "agent-moving", title: "An agent on its way", titleZh: "搬到半路的 agent", size: [760, 160], category: "state", ...which.frame(() => (
      <View class="flex-1 gap-3" style={{ padding: 24, backgroundColor: token("background") }}>
        <Moving name="生活 PA" to="家里的 Mac mini" share={0.4} />
        <Moving name="生活 PA" to="家里的 Mac mini" share={1} />
      </View>
    )) },
    { id: "hosts-page", title: "Computers", titleZh: "电脑", size: [1280, 900], category: "usage", ...hosted({ section: "hosts", scope: "all" }, "refused", pairing) },
    { id: "phones", title: "A phone that rings · every state", titleZh: "手机提醒 · 各种情况", size: [820, 2960], category: "state", ...which.frame(() => <PhoneStates />) },
    { id: "phones-narrow", title: "A phone that rings · every state · on a phone", titleZh: "手机提醒 · 各种情况 · 手机上", size: [390, 3350], category: "state", ...which.frame(() => <PhoneStates />) },
    { id: "hosts-settings", title: "Settings · yours for all, then each computer's", titleZh: "设置 · 你的一份，再是每台电脑自己的", size: [1280, 2400], category: "usage", ...hosted({ section: "settings", scope: "all" }) },
    { id: "hosts-narrow", title: "Computers · on a phone", titleZh: "电脑 · 手机上", size: [390, 1100], category: "usage", ...hosted({ section: "hosts", scope: "all" }, "live", pairing) },
    { id: "relay", title: "Computers · through a relay", titleZh: "电脑 · 经中继", size: [1280, 1150], category: "usage", ...hosted({ section: "hosts", scope: "all" }, "live", relayed, "away") },
    { id: "relay-states", title: "The relay · every state", titleZh: "中继 · 各种情况", size: [820, 1100], category: "state", ...which.frame(() => <RelayStates of={RELAY_STATES} by="key" />) },
    { id: "relay-hub", title: "The relay · let in by a hub", titleZh: "中继 · 由 pa-hub 放行", size: [820, 940], category: "state", ...which.frame(() => <RelayStates of={HUB_STATES} by="hub" />) },
    { id: "relay-hub-narrow", title: "The relay · let in by a hub · on a phone", titleZh: "中继 · 由 pa-hub 放行 · 手机上", size: [390, 1160], category: "state", ...which.frame(() => <RelayStates of={HUB_STATES} by="hub" />) },
    { id: "relay-add", title: "Through a relay · the two forms, and with a hub's token", titleZh: "经中继 · 两张表，和填 pa-hub 令牌时", size: [820, 1290], category: "state", ...which.frame(() => <RelayForms />) },
    { id: "relay-narrow", title: "Computers · through a relay · on a phone", titleZh: "电脑 · 经中继 · 手机上", size: [390, 1300], category: "usage", ...hosted({ section: "hosts", scope: "all" }, "live", relayed, "relay") },
    { id: "backups", title: "Backups", titleZh: "备份", size: [1280, 1500], category: "usage", ...screen({ section: "backups", scope: "all" }) },
    { id: "backups-own", title: "Backups · by itself, and the last one failed", titleZh: "备份 · 自动的，上次没成", size: [1280, 1500], category: "state", ...screen({ section: "backups", scope: "all" }, "own") },
    { id: "backups-none", title: "Backups · none yet", titleZh: "备份 · 还没有", size: [1280, 1300], category: "state", ...screen({ section: "backups", scope: "all" }, "fresh") },
    { id: "backups-narrow", title: "Backups · on a phone", titleZh: "备份 · 手机上", size: [390, 1900], category: "usage", ...screen({ section: "backups", scope: "all" }, "own") },
    { id: "diagnostics", title: "Diagnostics", titleZh: "诊断", size: [1280, 1100], category: "usage", ...screen({ section: "diagnostics", scope: "all" }, "servers") },
    { id: "diagnostics-none", title: "Diagnostics · nothing wrong", titleZh: "诊断 · 都好好的", size: [1280, 900], category: "state", ...screen({ section: "diagnostics", scope: "all" }, "fresh") },
    { id: "diagnostics-link", title: "Diagnostics · daemon unreachable", titleZh: "诊断 · daemon 断了", size: [1280, 900], category: "state", ...screen({ section: "diagnostics", scope: "work" }, "link") },
    { id: "diagnostics-narrow", title: "Diagnostics · on a phone", titleZh: "诊断 · 手机上", size: [390, 1500], category: "usage", ...screen({ section: "diagnostics", scope: "work" }, "servers") },
    { id: "fresh", title: "Just started", titleZh: "刚启动", size: [1280, 900], category: "state", ...screen({ section: "now", scope: "all" }, "fresh") },
    { id: "down", title: "One agent down", titleZh: "一个 agent 没起来", size: [1280, 900], category: "state", ...screen({ section: "now", scope: "all" }, "down") },
    { id: "link", title: "Daemon unreachable", titleZh: "daemon 断了", size: [1280, 900], category: "state", ...screen({ section: "now", scope: "all" }, "link") },
    { id: "never", title: "Starting the daemon", titleZh: "正在启动 daemon", size: [1280, 900], category: "state", ...screen({ section: "now", scope: "all" }, "never") },
    { id: "nodaemon", title: "The daemon did not start", titleZh: "daemon 没能启动", size: [1280, 900], category: "state", ...screen({ section: "now", scope: "all" }, "nodaemon") },
    { id: "refused", title: "Token refused", titleZh: "口令不对", size: [1280, 900], category: "state", ...screen({ section: "now", scope: "all" }, "refused") },
    { id: "old", title: "Daemon too old", titleZh: "daemon 版本旧", size: [390, 844], category: "state", ...screen({ section: "now", scope: "all" }, "old") },
    { id: "narrow", title: "On a phone", titleZh: "手机上", size: [390, 844], category: "usage", ...screen({ section: "now", scope: "all" }) },
  ],
});
