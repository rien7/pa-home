// 现在 for all agents: who is doing what, what waits on you, what is under way,
// what comes next and what just happened — across both hosts.
import { Scroll, Text, token, View } from "nsh";

import { AgentBrief, AgentCard, AgentRoster, type AgentTag, Card, CardHead, col, cols, type DayMark, Face, Glyph, num, type } from "../../../components";

import { Glance, Next, Recent, UnderWay } from "./blocks";
import { AskList } from "./asks";
import { Shell } from "./shell";
import { type Activity, activity, type AgentId, agents, answeredScene, asks, clock, homeTurns, later, reminders, roster, rosterMany, type Scene, toneOf, turns, usual } from "./state";

export const dayMarks = (agent: AgentId, scene: Scene = usual): DayMark[] => [
  ...(agent === "home" ? homeTurns : scene.turns.filter((t) => t.agent === agent).map((t) => ({ at: t.at, outcome: t.outcome }))).map((t) => ({ at: t.at, status: t.outcome })),
  ...scene.answers.filter((x) => x.agent === agent).map((x) => ({ at: x.at, status: x.refused ? ("held" as const) : ("done" as const) })),
  ...reminders.filter((r) => r.agent === agent && r.day === "今天").map((r) => ({ at: r.at, status: r.status })),
  ...(scene.activity[agent].next ? [{ at: scene.activity[agent].next!.at, status: "planned" as const }] : []),
];

const waitingOf = (id: AgentId, answered?: boolean, scene: Scene = usual) => scene.asks.filter((x) => x.agent === id && !(answered && answeredScene[x.id]?.answer)).length;
const callOf = (id: AgentId, scene: Scene = usual) => {
  const c = scene.activity[id].call;
  return c ? { tool: c.tool, title: c.title, since: `${c.sinceSec}s` } : undefined;
};
/** What an agent is doing, in one line. */
const doing = (x: Activity) =>
  x.turn ? `正在回复：${x.turn.reason} · ${Math.max(1, Math.round(x.turn.sinceSec / 60))} 分钟` : x.work ? "没在回复谁 · 后台 1 件事" : x.workers ? `没在回复谁 · ${x.workers} 个 worker 在做事` : "空闲";

/** The sketches' state, as AgentCard takes it. */
export function Presence(props: { agent: AgentId; offline?: boolean; answered?: boolean; scene?: Scene }) {
  const sc = () => props.scene ?? usual;
  const a = () => sc().activity[props.agent];
  const status = () => (props.offline ? `${agents[props.agent].host} · 25 分钟前离线，下面是离线前的状态` : doing(a()));
  const tags = (): AgentTag[] => [
    ...(a().workers ? [{ text: `${a().workers} 个 worker`, tone: "live" as const }] : []),
    ...sc().background.filter((b) => b.agent === props.agent && props.agent === "life").map((b) => ({ text: `后台：${b.title}`, tone: "live" as const })),
    ...(a().next ? [{ text: `${a().next!.at} ${a().next!.why}` }] : []),
    ...a().held.map((h) => ({ text: `${h.stream} 被${h.by}挡下` })),
  ];
  return (
    <AgentCard
      name={agents[props.agent].name}
      tone={toneOf(props.agent)}
      mood={props.offline ? "offline" : a().mood}
      status={status()}
      waiting={waitingOf(props.agent, props.answered, sc())}
      call={callOf(props.agent, sc())}
      tags={tags()}
      marks={dayMarks(props.agent, sc())}
      now={sc().clock.time}
      since={sc().clock.lastSeen}
    />
  );
}

/** More than two agents: the sketches' state, as AgentRoster takes it. */
export function Roster(props: { ids: AgentId[]; offline?: AgentId | null; answered?: boolean; scene?: Scene }) {
  const sc = () => props.scene ?? usual;
  const status = (a: AgentId) => {
    const x = sc().activity[a];
    if (props.offline === a) return `${agents[a].host} · 离线`;
    if (x.turn) return `回复 ${x.turn.stream}：${x.turn.reason}`;
    return x.work ? "没在回复谁 · 后台 1 件事" : "空闲";
  };
  return (
    <AgentRoster
      now={sc().clock.time}
      since={sc().clock.lastSeen}
      agents={props.ids.map((a) => ({ id: a, name: agents[a].name, host: agents[a].host, tone: toneOf(a), mood: props.offline === a ? "offline" : sc().activity[a].mood, status: status(a), waiting: waitingOf(a, props.answered, sc()), marks: dayMarks(a, sc()) }))}
    />
  );
}

export function HomeNow(props: { offline?: boolean; many?: boolean; answered?: boolean; reopened?: boolean }) {
  // Answered then (刚答完) or answered last time (下次打开): either way those asks no longer wait.
  const gone = () => props.answered || props.reopened;
  const sc = () => (props.reopened ? later : usual);
  const c = () => sc().clock;
  const off = () => (props.offline ? ("life" as AgentId) : null);
  const ids = () => (props.many ? rosterMany : roster);
  return (
    <Shell scope="all" section="now" offline={off()} ids={ids()} answered={gone()} scene={sc()}>
      <Scroll class="flex-1" contentClass="gap-6 px-8 pt-8 pb-10">
        <View class="flex-row items-baseline gap-3">
          <Text style={{ ...type.title, color: token("foreground") }}>
            {c().date} {c().weekday}
          </Text>
          <Text style={{ ...type.body, color: token("muted-foreground") }}>{`${c().time} · 上次查看 ${c().lastSeen}`}</Text>
        </View>
        <If
          when={ids().length > 2}
          else={
            <View class="flex-row gap-4">
              <Presence agent="work" answered={gone()} scene={sc()} />
              <Presence agent="life" offline={props.offline} answered={gone()} scene={sc()} />
            </View>
          }
        >
          <Roster ids={ids()} offline={off()} answered={gone()} scene={sc()} />
        </If>
        <View style={cols()}>
          <View class="gap-4" style={col(1.2)}>
            <AskList items={sc().asks} answered={props.answered} now={c().time} />
            <Card gap={0}>
              <CardHead title="有空看看" />
              <Glance scope="all" />
            </Card>
          </View>
          <View class="gap-4" style={col(1)}>
            <Card gap={0}>
              <CardHead title="进行中" more="任务" />
              <UnderWay scope="all" offline={off()} scene={sc()} />
            </Card>
            <Card gap={0}>
              <CardHead title="接下来" more="提醒" />
              <Next scope="all" limit={4} scene={sc()} />
            </Card>
            <Card gap={0}>
              <CardHead title="刚才" count={`${c().lastSeen} 以后`} more="日志" />
              <Recent scope="all" scene={sc()} />
            </Card>
          </View>
        </View>
      </Scroll>
    </Shell>
  );
}

/** The phone: the same blocks in one column, no sidebar; scope sits on top. */
export function HomePhone(props: { scene?: Scene }) {
  const sc = () => props.scene ?? usual;
  const clock = sc().clock;
  const activity = sc().activity;
  // As on the desktop's 刚才: answers that came back first, then turns since you last looked.
  const recent = () =>
    [
      ...sc().answers.map((x) => ({ agent: x.agent, at: x.at, outcome: x.refused ? ("held" as const) : ("done" as const), text: `你答「${x.choice}」：${x.note}` })),
      ...sc()
        .turns.filter((t) => t.outcome !== "live" && t.outcome !== "waiting" && t.at >= clock.lastSeen)
        .map((t) => ({ agent: t.agent, at: t.at, outcome: t.outcome, text: t.result })),
    ].slice(0, 4);
  return (
    <Scroll class="flex-1" style={{ backgroundColor: token("background") }} contentClass="gap-4 px-4 pt-14 pb-10">
      <View class="flex-row items-center gap-3">
        <View class="flex-1">
          <Text style={{ ...type.title, color: token("foreground") }}>现在</Text>
          <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`${clock.date} ${clock.weekday} · 上次查看 ${clock.lastSeen}`}</Text>
        </View>
      </View>
      <Card gap={10} pad={12}>
        <Each of={["work", "life"] as AgentId[]}>
          {(id, i) => (
            <AgentBrief
              first={i() === 0}
              name={agents[id()].name}
              tone={toneOf(id())}
              mood={activity[id()].mood}
              status={activity[id()].turn ? `正在回复 ${activity[id()].turn!.stream}` : "没在回复谁"}
              waiting={waitingOf(id(), false, sc())}
              call={callOf(id(), sc())}
              marks={dayMarks(id(), sc())}
              now={clock.time}
              since={clock.lastSeen}
            />
          )}
        </Each>
      </Card>
      <AskList items={sc().asks} compact limit={3} pad={12} now={clock.time} />
      <Card pad={12}>
        <CardHead title="刚才" count={`${clock.lastSeen} 后`} more="日志" />
        <Each of={recent()}>
          {(t) => (
            <View class="flex-row items-center gap-3">
              <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 40 }}>{t().at}</Text>
              <Glyph status={t().outcome} size={10} />
              <Text class="flex-1" style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{t().text}</Text>
              <Face tone={toneOf(t().agent)} mood="idle" size={16} />
            </View>
          )}
        </Each>
      </Card>
    </Scroll>
  );
}
