// 现在: every agent's live state, then the day by tense — what waits on you,
// what is under way, what comes next, what just happened. Scoped to one agent
// it is that agent's page: its card on top, the same blocks below.
import { signal, Text, token, View } from "nsh";

import { AgentCard, AgentRoster, type AgentTag, Button, CallLine, Card, CardHead, col, cols, Entry, Glyph, type IconName, num, Page, phone, type Status, Steps, Action, Actions, type } from "../components";
import type { AgentView, ProjectView, Snapshot } from "../../protocol/src/index.ts";
import type { Alerts, AskRef } from "../data/alerts";
import type { Desk } from "../data/desk";
import type { Extended } from "../data/extensions";
import { awayOf } from "../data/ids";
import type { Updates } from "../data/update";
import { apartKey, apartList, apartName, apartStatus, apartWord, brief, day, dayMarks, dayShort, fixWord, forProject, hm, moodOf, nameThen, openAsks, openWord, projectName, reasonWord, refusalWord, routine, runtimeName, seconds, since, statusOf, stepsOf, taskLine, taskStatus, turnResult, turnStatus, underWay, untouched, untouchedWord, well } from "../data/words";
import { AskList } from "./Asks";
import { HeldBar, heldChange, stillSo } from "./hold";
import { BridgeNotice } from "./Contacts";
import { Overviews } from "./Extensions";
import { UpdateNotice } from "./Update";
import { QuotaNotice } from "./Usage";
import { Failed, inScope, ofExtension, Quiet, type Scope, type Section, Source } from "./parts";

const HELD: Record<string, string> = {
  burst: "消息太密，先攒一攒",
  quiet_hours: "免打扰时段",
  agent_rate: "它回得太频繁，歇一下",
  auto_rate: "例行的太频繁",
  screen_window: "等着一起筛",
  screen_later: "筛过，晚点再看",
  screening: "在筛",
  parked: "停在这里",
  loop_guard: "像在兜圈子，先停下",
  refused: "运行时不肯这样开会话，等新消息再试",
  restart: "daemon 换好以后再看",
};

function tagsOf(a: AgentView, s: Snapshot): AgentTag[] {
  return [
    ...(a.workers ? [{ text: `${a.workers} 个 worker`, tone: "live" as const }] : []),
    ...(a.background ? [{ text: `后台：${a.background.name}`, tone: "live" as const }] : []),
    ...a.apart.filter((x) => x.state === "failed").map((x) => ({ text: `${apartName(x)}：对话没打开` })),
    ...(a.projects.length ? [{ text: openWord(a, s) }] : []),
    ...(a.next ? [{ text: `${hm(a.next.at)} ${reasonWord[a.next.reason]}` }] : []),
    ...a.held.slice(0, 2).map((h) => ({ text: `${h.stream === "chat" ? "你的消息" : h.stream}：${HELD[h.by] ?? h.by}` })),
  ].map((t) => (well(a) ? t : { text: t.text }));
}

/** The way to its runtime, when that is what stops it. */
function fixOf(a: AgentView, onFix?: (runtime: string) => void) {
  const label = fixWord(a);
  return label ? { label, onPress: () => onFix?.(a.runtime) } : undefined;
}

function callOf(a: AgentView, s: Snapshot) {
  const c = a.calls.at(-1);
  return well(a) && c ? { tool: c.tool, title: c.title ?? c.tool, since: since(c.startedAt, s.now) } : undefined;
}

/** `on`: the computer it is on, where there are several; one out of reach says so already. */
export function Presence(props: { s: Snapshot; agent: AgentView; on?: string; onFix?: (runtime: string) => void }) {
  return (
    <AgentCard
      name={props.agent.name}
      tone={props.agent.tone}
      mood={moodOf(props.agent, props.s)}
      status={[awayOf(props.agent) ? undefined : props.on, statusOf(props.agent, props.s)].filter(Boolean).join(" · ")}
      waiting={openAsks(props.s, props.agent.id).length}
      call={callOf(props.agent, props.s)}
      fix={fixOf(props.agent, props.onFix)}
      tags={tagsOf(props.agent, props.s)}
      marks={dayMarks(props.s, props.agent.id)}
      now={hm(props.s.now)}
    />
  );
}

/** 进行中: tasks under way with their steps and the call their worker is in, and idle work. */
export function UnderWay(props: { s: Snapshot; scope: Scope; onTask?: (agent: string, id: string) => void }) {
  const tasks = () => props.s.tasks.filter((t) => inScope(props.scope, t.agent) && underWay(t));
  const bg = () => props.s.agents.filter((a) => inScope(props.scope, a.id) && a.background);
  const tone = (id: string) => props.s.agents.find((a) => a.id === id)?.tone;
  return (
    <View>
      <If when={!tasks().length && !bg().length}>
        <Quiet text="没有在做的事" />
      </If>
      <Each of={tasks()} key={(t) => `${t.agent}/${t.id}`}>
        {(t, i) => (
          <Entry first={i() === 0} lead={<Glyph status={taskStatus(t().status)} />} title={t().title} sub={[forProject(props.s, t().project), taskLine(t())].filter(Boolean).join(" · ")} at={`${hm(t().startedAt)} 起`} tail={<Source icon="tasks" tone={tone(t().agent)} scope={props.scope} />} onPress={phone() ? () => props.onTask?.(t().agent, t().id) : undefined}>
            <If when={stepsOf(t())}>
              {(st) => (
                <View class="flex-row items-center gap-2" style={{ paddingTop: 2 }}>
                  <Steps n={st().n} done={st().done} status={taskStatus(t().status)} width={72} />
                  <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{`${st().done}/${st().n}`}</Text>
                </View>
              )}
            </If>
            <If when={t().actions[0]?.running}>
              <CallLine tool={t().actions[0]!.tool} title={brief(t().actions[0]!.detail) || t().actions[0]!.tool} since={since(t().actions[0]!.at, props.s.now)} live />
            </If>
          </Entry>
        )}
      </Each>
      <Each of={bg()}>
        {(a, i) => <Entry first={!tasks().length && i() === 0} lead={<Glyph status="live" />} title={a().background!.name} sub={`后台 · ${since(a().background!.startedAt, props.s.now)}`} tail={<Source icon="now" tone={a().tone} scope={props.scope} />} />}
      </Each>
    </View>
  );
}

/** 和别人的对话: each is held apart from the rest; those there are now. */
export function Apart(props: { s: Snapshot; agent: AgentView }) {
  return (
    <View>
      <Each of={apartList(props.agent)} key={apartKey}>
        {(x, i) => <Entry first={i() === 0} lead={<Glyph status={apartStatus(x())} />} title={apartName(x())} sub={apartWord(x(), props.s.now)} tail={<Source icon="contacts" scope={props.agent.id} />} />}
      </Each>
      <If when={props.agent.apart.some((x) => x.unlimited)}>
        <Text style={{ ...type.caption, color: token("muted-foreground"), borderTopWidth: 1, borderColor: token("border"), paddingTop: 12 }}>{`${nameThen(runtimeName(props.s, props.agent.runtime), "关不掉它自带的工具（命令行、读写文件）")}，和别人说话时它也带着`}</Text>
      </If>
    </View>
  );
}

/** 接下来: reminders and the turns agents booked themselves, by time. */
export function Next(props: { s: Snapshot; scope: Scope; limit?: number }) {
  const rows = () =>
    [
      ...props.s.agents.filter((a) => inScope(props.scope, a.id) && a.next).map((a) => ({ agent: a, at: a.next!.at, title: reasonWord[a.next!.reason], sub: `${a.name}自己约的下一轮`, icon: "now" as IconName })),
      ...props.s.reminders
        .filter((r) => inScope(props.scope, r.agent) && r.at >= props.s.now)
        .map((r) => ({ agent: props.s.agents.find((a) => a.id === r.agent)!, at: r.at, title: r.text, sub: ["提醒", forProject(props.s, r.project)].filter(Boolean).join(" · "), icon: "reminders" as IconName })),
    ]
      .filter((r) => r.agent)
      .sort((a, b) => a.at - b.at)
      .slice(0, props.limit ?? 9);
  return (
    <View>
      <If when={!rows().length}>
        <Quiet text="没有约好的事" />
      </If>
      <Each of={rows()}>
        {(r, i) => (
          <Entry
            first={i() === 0}
            lead={<Glyph status="planned" />}
            at={dayShort(r().at, props.s.now) === "今天" ? hm(r().at) : `${dayShort(r().at, props.s.now)} ${hm(r().at)}`}
            title={r().title}
            sub={r().sub}
            tail={<Source icon={r().icon} tone={r().agent.tone} scope={props.scope} />}
          />
        )}
      </Each>
    </View>
  );
}

/** 刚才: the last hours, newest first — answers you gave and turns that ended. */
export function Recent(props: { s: Snapshot; scope: Scope; hours?: number; limit?: number }) {
  const from = () => props.s.now - (props.hours ?? 3) * 3600_000;
  const tone = (id: string) => props.s.agents.find((a) => a.id === id)?.tone;
  type Line = { key: string; at: number; status: Status; title: string; sub: string; icon: IconName; agent: string };
  const lines = (): Line[] =>
    [
      ...props.s.asks
        .filter((a) => inScope(props.scope, a.agent) && a.decision.state === "answered" && a.decision.at >= from())
        .map((a): Line => {
          const d = a.decision as { at: number; choice?: string; text?: string };
          const label = d.text ?? a.options.find((o) => o.id === d.choice)?.label ?? d.choice ?? "";
          return { key: `a/${a.agent}/${a.id}`, at: d.at, status: "done", title: a.title, sub: `你答：${label}`, icon: "now", agent: a.agent };
        }),
      ...props.s.turns
        .filter((t) => inScope(props.scope, t.agent) && (t.outcome || t.abandoned) && !routine(t) && t.startedAt >= from())
        .map((t): Line => ({
          key: `t/${t.agent}/${t.id}`,
          at: t.startedAt,
          status: turnStatus(t),
          title: turnResult(t),
          sub: `${reasonWord[t.reason]} · ${t.steps.length} 步${t.ms !== undefined ? ` · ${seconds(t.ms)}` : ""}`,
          icon: "journal",
          agent: t.agent,
        })),
    ]
      .sort((a, b) => b.at - a.at)
      .slice(0, props.limit ?? 6);
  const quiet = () => props.s.turns.filter((t) => inScope(props.scope, t.agent) && routine(t) && t.startedAt >= from());
  return (
    <View>
      <If when={!lines().length && !quiet().length}>
        <Quiet text="这几个小时没什么事" />
      </If>
      <Each of={lines()} key={(l) => l.key}>
        {(l, i) => <Entry first={i() === 0} lead={<Glyph status={l().status} />} at={hm(l().at)} title={l().title} sub={l().sub} tail={<Source icon={l().icon} tone={tone(l().agent)} scope={props.scope} />} />}
      </Each>
      <If when={quiet().length}>
        <Entry first={!lines().length} lead={<Glyph status="done" />} at={`${quiet().length} 轮`} title="看过，没有要做的" sub="醒来看了一眼，没调用工具也没说话" dim tail={<Source icon="journal" scope={props.scope} />} />
      </If>
    </View>
  );
}

/** 有空看看: what is off and does not press: projects nobody wrote for long where they stand. */
export function Glance(props: { s: Snapshot; scope: Scope; onProject?: (id: string) => void; onStill: (p: ProjectView) => void }) {
  return (
    <Each of={staleIn(props.s, props.scope)} key={(p) => p.id}>
      {(p, i) => (
        <Entry
          first={i() === 0}
          lead={<Glyph status="waiting" />}
          title={`「${projectName(p())}」的现状${p().status!.confirmed ? "，" : " "}${untouchedWord(p().status!)}`}
          sub={`可能过时了，写的还是：${p().status!.text}`}
          tail={<Source icon="projects" scope={props.scope} />}
          onPress={phone() ? () => props.onProject?.(p().id) : undefined}
        >
          {/* On a phone the project's own screen has both. */}
          <If when={!phone()}>
            <View class="flex-row items-center gap-4" style={{ paddingTop: 2 }}>
              <Action label="还是这样" name={`「${projectName(p())}」的现状还是这样`} onPress={() => props.onStill(p())} />
              <Action go label="去看看" name={`去看看「${projectName(p())}」`} onPress={() => props.onProject?.(p().id)} />
            </View>
          </If>
        </Entry>
      )}
    </Each>
  );
}
const staleIn = (s: Snapshot, scope: Scope) => s.projects.filter((p) => untouched(p) && (scope === "all" || p.agents.includes(scope))).sort((a, b) => untouched(b)! - untouched(a)!);

export function Home(props: { desk: Desk; updates?: Updates; scope: Scope; alerts?: Alerts; ask?: AskRef; extended?: Extended; onSection?: (id: Section) => void; onUsage?: () => void; onContacts?: () => void; onFix?: (runtime: string) => void; onEdit?: (agent: string) => void; onRemove?: (agent: string, name: string) => void; onTask?: (agent: string, id: string) => void; onProject?: (id: string) => void; /** Where there are several computers: the heading of an agent's, and its name. */ groupOf?: (agent: string) => string | undefined; nameOn?: (agent: string) => string | undefined }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const agents = () => s().agents.filter((a) => inScope(props.scope, a.id));
  const failed = signal<string | null>(null);
  const still = heldChange();
  /** The one agent in view, where it can be changed from here. */
  const own = () => (props.scope === "all" || (agents()[0] && awayOf(agents()[0]!)) ? undefined : agents()[0]);
  const hold = async (a: AgentView) => {
    const paused = a.state === "paused";
    const r = await props.desk.command({ kind: paused ? "agent_resume" : "agent_pause", agent: a.id });
    failed.set(r.ok ? null : `${paused ? "没能继续" : "没能暂停"}：${refusalWord(r)}`);
  };
  return (
    <Page>
      <View class="flex-row items-baseline gap-3">
        <Text style={{ ...type.title, color: token("foreground") }}>{day(s().now)}</Text>
        <Text style={{ ...type.body, ...num, color: token("muted-foreground") }}>{hm(s().now)}</Text>
        <View class="flex-1" />
        <If when={phone() ? undefined : own()}>
          {(a) => (
            <Actions buttons>
              <Button small kind="ghost" go label="它的设置" onPress={() => props.onEdit?.(a().id)} />
              <Button small label={a().state === "paused" ? "继续" : "暂停"} onPress={() => void hold(a())} />
              <Button small kind="danger" label="移除" onPress={() => props.onRemove?.(a().id, a().name)} />
            </Actions>
          )}
        </If>
      </View>
      <Failed text={failed()} />
      <UpdateNotice updates={props.updates} desk={props.desk} s={s()} onSettings={props.onSection && (() => props.onSection?.("settings"))} />
      <QuotaNotice s={s()} scope={props.scope} onUsage={props.onUsage} />
      <BridgeNotice s={s()} scope={props.scope} onContacts={props.onContacts} />
      <If
        when={agents().length > 2}
        else={
          <View style={cols()}>
            <Each of={agents()} key={(a) => a.id}>
              {(a) => (
                <View style={col(1)}>
                  <Presence s={s()} agent={a()} on={props.nameOn?.(a().id)} onFix={props.onFix} />
                </View>
              )}
            </Each>
          </View>
        }
      >
        <AgentRoster
          now={hm(s().now)}
          agents={agents().map((a) => ({ id: a.id, name: a.name, group: props.groupOf?.(a.id), tone: a.tone, mood: moodOf(a, s()), status: [props.groupOf?.(a.id) && awayOf(a) ? undefined : statusOf(a, s()), openWord(a, s(), 1)].filter(Boolean).join(" · "), waiting: openAsks(s(), a.id).length, fix: fixOf(a, props.onFix), marks: dayMarks(s(), a.id) }))}
        />
      </If>
      <View style={cols()}>
        <View class="gap-4" style={col(1.2)}>
          <AskList
            desk={props.desk}
            items={s().asks.filter((a) => inScope(props.scope, a.agent))}
            first={props.ask}
            offer={props.alerts?.permission() === "default" ? { text: "没看着这里时，有事等你就通知你", label: "打开通知", onPress: () => props.alerts?.request() } : undefined}
          />
          <Card gap={0}>
            <CardHead title="刚才" count="3 小时内" more="日志" onMore={() => props.onSection?.("journal")} />
            <Recent s={s()} scope={props.scope} />
          </Card>
        </View>
        <View class="gap-4" style={col(1)}>
          <Card gap={0}>
            <CardHead title="进行中" more="任务" onMore={() => props.onSection?.("tasks")} />
            <UnderWay s={s()} scope={props.scope} onTask={props.onTask} />
          </Card>
          <If when={props.scope !== "all" && agents()[0]?.apart.length ? agents()[0] : undefined}>
            {(a) => (
              <Card gap={0}>
                <CardHead title="和别人的对话" more="联系人" onMore={() => props.onSection?.("contacts")} />
                <Apart s={s()} agent={a()} />
              </Card>
            )}
          </If>
          <Card gap={0}>
            <CardHead title="接下来" more="提醒" onMore={() => props.onSection?.("reminders")} />
            <Next s={s()} scope={props.scope} limit={5} />
          </Card>
          <Overviews extended={props.extended} scope={props.scope} onOpen={(id) => props.onSection?.(ofExtension(id))} />
          <If when={staleIn(s(), props.scope).length || still.pending() || still.note()}>
            <Card gap={0}>
              <CardHead title="有空看看" />
              <If when={still.pending() || still.note()}>
                <View style={{ paddingTop: 8 }}>
                  <HeldBar held={still} />
                </View>
              </If>
              <Glance s={s()} scope={props.scope} onProject={props.onProject} onStill={(p) => stillSo(props.desk, still, { id: p.id, name: projectName(p) }, p.status!.at)} />
            </Card>
          </If>
        </View>
      </View>
      <If when={phone() ? own() : undefined}>
        {(a) => (
          <View class="gap-2">
            <Button large label="它的设置" onPress={() => props.onEdit?.(a().id)} />
            <Button large label={a().state === "paused" ? "继续" : "暂停"} onPress={() => void hold(a())} />
            <Button large kind="danger" label="移除" onPress={() => props.onRemove?.(a().id, a().name)} />
          </View>
        )}
      </If>
    </Page>
  );
}
