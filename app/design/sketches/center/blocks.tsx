// What a plugin gives an overview. A plugin is never a module of its own on
// Now; it hands in entries by tense — under way, waiting, next, just happened,
// worth a look — and the overview sorts them. Its full view lives on its page.
// Every entry is the same shape: a time or glyph on the left, the thing, and
// the plugin's icon on the right so you know where it came from.
import { Text, token, View } from "nsh";

import { CallLine, Entry, Face, Glyph, Icon, type IconName, num, Steps, TextLink, type } from "../../../components";

import { activity, type AgentId, agents, background, clock, memory, reminders, type Scene, streams, toneOf, turns, usual } from "./state";

const inScope = (scope: AgentId | "all", a: AgentId) => scope === "all" || scope === a;

function Source(props: { icon: IconName; agent?: AgentId; scope: AgentId | "all" }) {
  return (
    <View class="flex-row items-center gap-2">
      <Icon name={props.icon} size={14} color={token("muted-foreground")} />
      <If when={props.scope === "all" && props.agent}>
        <Face tone={toneOf(props.agent!)} mood="idle" size={16} />
      </If>
    </View>
  );
}

/** Under way: crew tasks with their plan and worker, and background work. */
export function UnderWay(props: { scope: AgentId | "all"; offline?: AgentId | null; tasksOnly?: boolean; scene?: Scene }) {
  const sc = () => props.scene ?? usual;
  const live = () => sc().runs.filter((t) => inScope(props.scope, t.agent) && (t.status === "live" || t.status === "waiting"));
  const bg = () => (props.tasksOnly ? [] : sc().background.filter((b) => inScope(props.scope, b.agent)));
  return (
    <View>
      <Each of={live()}>
        {(t, i) => (
          <Entry
            first={i() === 0}
            lead={<Glyph status={props.offline === t().agent ? "held" : t().status} />}
            title={t().title}
            sub={`${t().note} · ${t().start} 起`}
            tail={<Source icon="tasks" agent={t().agent} scope={props.scope} />}
          >
            <View class="flex-row items-center gap-2" style={{ paddingTop: 2 }}>
              <Steps n={t().steps[1]} done={t().steps[0]} status={t().status} width={72} />
              <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{`${t().steps[0]}/${t().steps[1]}`}</Text>
            </View>
            <If when={sc().runCalls[t().id] && props.offline !== t().agent}>
              <CallLine tool={sc().runCalls[t().id].tool} title={sc().runCalls[t().id].title} since={sc().runCalls[t().id].since} live />
            </If>
          </Entry>
        )}
      </Each>
      <Each of={bg()}>
        {(b, i) => (
          <Entry
            first={live().length === 0 && i() === 0}
            lead={<Glyph status={props.offline === b().agent ? "held" : "live"} />}
            title={b().title}
            sub={props.offline === b().agent ? `离线前：${b().sub}` : `后台 · ${b().sub}`}
            tail={<Source icon="now" agent={b().agent} scope={props.scope} />}
          />
        )}
      </Each>
    </View>
  );
}

/** Next: the agents' own next turns and reminders, by day. */
export function Next(props: { scope: AgentId | "all"; limit?: number; scene?: Scene }) {
  const activity = (props.scene ?? usual).activity;
  const rows = () =>
    [
      ...(["work", "life"] as AgentId[])
        .filter((a) => inScope(props.scope, a) && activity[a].next && !activity[a].next!.why.startsWith("提醒"))
        .map((a) => ({ agent: a, day: "今天", at: activity[a].next!.at, title: activity[a].next!.why, sub: `${agents[a].name}自己约的下一轮`, icon: "now" as IconName })),
      ...reminders
        .filter((r) => inScope(props.scope, r.agent) && r.status === "planned")
        .map((r) => ({ agent: r.agent, day: r.day, at: r.at, title: r.title, sub: `提醒 · ${r.by}定的`, icon: "reminders" as IconName })),
    ]
      .sort((a, b) => (a.day === b.day ? a.at.localeCompare(b.at) : 0))
      .slice(0, props.limit ?? 9);
  return (
    <View>
      <Each of={rows()}>
        {(r, i) => (
          <Entry
            first={i() === 0}
            lead={
              <View>
                <Text style={{ ...type.body, ...num, color: token("foreground") }}>{r().at}</Text>
                <If when={r().day !== "今天"}>
                  <Text style={{ ...type.micro, color: token("muted-foreground") }}>{r().day}</Text>
                </If>
              </View>
            }
            title={r().title}
            sub={r().sub}
            tail={<Source icon={r().icon} agent={r().agent} scope={props.scope} />}
          />
        )}
      </Each>
    </View>
  );
}

/** Just now: turns since you last looked. What still waits on you is in Waiting, not here; routine turns fold into one line. */
export function Recent(props: { scope: AgentId | "all"; scene?: Scene }) {
  const sc = () => props.scene ?? usual;
  const answers = () => sc().answers.filter((a) => inScope(props.scope, a.agent));
  const since = () => sc().turns.filter((t) => inScope(props.scope, t.agent) && t.outcome !== "live" && t.outcome !== "waiting" && t.at >= sc().clock.lastSeen);
  const notable = () => since().filter((t) => t.outcome === "failed" || t.steps >= 3);
  const routine = () => since().filter((t) => !(t.outcome === "failed" || t.steps >= 3));
  return (
    <View>
      <Each of={answers()}>
        {(a, i) => (
          <Entry
            first={i() === 0}
            lead={
              <View class="flex-row items-center gap-2">
                <Glyph status={a().refused ? "held" : "done"} size={10} />
                <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{a().at}</Text>
              </View>
            }
            title={a().title}
            sub={`你答：${a().choice} · ${a().note}`}
            tail={<Source icon={a().source} agent={a().agent} scope={props.scope} />}
          />
        )}
      </Each>
      <Each of={notable()}>
        {(t, i) => (
          <Entry
            first={i() === 0 && !answers().length}
            lead={
              <View class="flex-row items-center gap-2">
                <Glyph status={t().outcome} size={10} />
                <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{t().at}</Text>
              </View>
            }
            title={t().result}
            sub={`${t().reason} · ${t().steps} 步 · ${Math.round(t().ms / 1000)} 秒`}
            tail={<Source icon="journal" agent={t().agent} scope={props.scope} />}
          />
        )}
      </Each>
      <If when={routine().length}>
        <Entry
          lead={
            <View class="flex-row items-center gap-2">
              <Glyph status="done" size={10} />
              <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{routine().length} 轮</Text>
            </View>
          }
          title="顺手做完的"
          sub={routine()
            .map((t) => t.result)
            .join("、")}
          dim
          tail={<Source icon="journal" scope={props.scope} />}
        />
      </If>
    </View>
  );
}

/** Worth a look: quiet plugins speak only when something is off. */
export function Glance(props: { scope: AgentId | "all" }) {
  const rows = () =>
    [
      ...(["life", "work"] as AgentId[])
        .filter((a) => inScope(props.scope, a) && memory[a].findings.length)
        .map((a) => ({ agent: a, icon: "memory" as IconName, title: memory[a].findings.map((f) => `${f.n} 条${f.text.replace(/（.*）/, "")}`).join("，"), sub: `记忆 · ${memory[a].upkeep}`, act: "去整理" })),
      ...streams
        .filter((s) => inScope(props.scope, s.agent) && s.held && !s.held.includes("额度"))
        .map((s) => ({ agent: s.agent, icon: "streams" as IconName, title: `${s.name} 有 ${s.unread} 封没处理`, sub: `对话 · ${s.held}`, act: "看看" })),
    ];
  return (
    <View>
      <Each of={rows()}>
        {(r, i) => (
          <Entry
            first={i() === 0}
            lead={<Icon name={r().icon} color={token("foreground-secondary")} />}
            title={r().title}
            sub={r().sub}
            tail={
              <View class="flex-row items-center gap-3">
                <TextLink tone="strong" label={r().act} />
                <If when={props.scope === "all"}>
                  <Face tone={toneOf(r().agent)} mood="idle" size={16} />
                </If>
              </View>
            }
          />
        )}
      </Each>
    </View>
  );
}
