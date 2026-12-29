// One agent's Now. Not a grid of plugins: its day as one line — the turns it
// took, the one it is in, what it will do next — and beside it only what needs
// you or is under way. Contacts, grants, memory and conversations stay on their
// own pages and speak here only when something is off (有空看看).
import { Scroll, Text, token, View } from "nsh";

import { Button, CallLine, Card, CardHead, col, cols, Face, Glyph, Icon, type IconName, moodLabel, num, Rail, Tag, type } from "../../../components";

import { Glance, UnderWay } from "./blocks";
import { AskList } from "./asks";
import { Shell } from "./shell";
import { activity, type AgentId, agents, answeredScene, asks, background, bridges, clock, memory, reminders, type Scene, type Status, streams, toneOf, turns, usual } from "./state";

/** Which plugin a turn left its mark on. */
const touched: Record<string, IconName> = { "14:44": "tasks", "14:19": "streams", "14:08": "tasks", "13:50": "grants", "12:40": "streams", "12:00": "reminders", "11:30": "memory", "10:05": "streams", "09:12": "reminders", "08:10": "contacts" };

type Item = { at: string; status: Status; title: string; sub: string; icon: IconName; tense: "past" | "now" | "next"; day?: string };

function items(id: AgentId, scene: Scene): Item[] {
  const a = scene.activity[id];
  // Consecutive routine turns (done in one or two steps) fold into one line, so a busy day stays short.
  const mine = scene.turns.filter((t) => t.agent === id && t.outcome !== "live").reverse();
  const past: Item[] = [];
  for (let i = 0; i < mine.length; ) {
    const routine = (k: number) => k < mine.length && mine[k].outcome === "done" && mine[k].steps <= 2;
    let j = i;
    while (routine(j)) j++;
    if (j - i >= 2) {
      const run = mine.slice(i, j);
      past.push({ at: run[0].at, status: "done", title: `${run.length} 轮顺手做完的`, sub: run.map((t) => `${t.at} ${t.result}`).join(" · "), icon: "journal", tense: "past" });
      i = j;
    } else {
      const t = mine[i];
      past.push({ at: t.at, status: t.outcome, title: t.result, sub: `${t.reason} · ${t.steps} 步 · ${Math.round(t.ms / 1000)} 秒`, icon: touched[t.at] ?? "journal", tense: "past" });
      i++;
    }
  }
  // Answers that ran while you were away come in as held calls, not turns: they sit on the line at the time each result came.
  for (const x of scene.answers.filter((x) => x.agent === id)) {
    past.push({ at: x.at, status: x.refused ? "held" : "done", title: x.note, sub: `你答：${x.choice} · ${x.title}`, icon: x.source, tense: "past" });
  }
  past.sort((x, y) => x.at.localeCompare(y.at));
  const next: Item[] = [
    ...(a.next && !a.next.why.startsWith("提醒") ? [{ at: a.next.at, status: "planned" as Status, title: a.next.why, sub: "它自己约的下一轮", icon: "now" as IconName, tense: "next" as const, day: "今天" }] : []),
    ...reminders.filter((r) => r.agent === id && r.status === "planned").map((r) => ({ at: r.at, day: r.day, status: "planned" as Status, title: r.title, sub: `提醒 · ${r.by}定的`, icon: "reminders" as IconName, tense: "next" as const })),
  ].sort((x, y) => (x.day === y.day ? x.at.localeCompare(y.at) : (x.day ?? "今天") === "今天" ? -1 : 1));
  return [...past, { at: scene.clock.time, status: a.turn ? "live" : "planned", title: "", sub: "", icon: "now", tense: "now" }, ...next];
}

function Day(props: { agent: AgentId; scene: Scene }) {
  const id = () => props.agent;
  const a = () => props.scene.activity[id()];
  const list = () => items(id(), props.scene);
  return (
    <View>
      <Each of={list()}>
        {(it, i) => (
          <If
            when={it().tense === "now"}
            else={
              <View class="flex-row gap-3">
                <View style={{ width: 48, paddingTop: 10 }}>
                  <Text style={{ ...type.caption, ...num, color: it().tense === "next" ? token("foreground") : token("muted-foreground") }}>{it().at}</Text>
                  <If when={it().day && it().day !== "今天"}>
                    <Text style={{ ...type.micro, color: token("muted-foreground") }}>{it().day}</Text>
                  </If>
                </View>
                <Rail node={it().status} top={i() > 0} bottom={i() < list().length - 1} />
                <View class="flex-1" style={{ minWidth: 0, paddingVertical: 8 }}>
                  <Text style={{ ...type.body, color: it().tense === "next" ? token("foreground-secondary") : token("foreground") }}>{it().title}</Text>
                  <Text style={{ ...type.caption, color: token("muted-foreground") }}>{it().sub}</Text>
                </View>
                <View style={{ paddingTop: 10 }}>
                  <Icon name={it().icon} size={14} color={token("muted-foreground")} />
                </View>
              </View>
            }
          >
            <View class="flex-row gap-3" style={{ marginVertical: 4 }}>
              <View style={{ width: 48, paddingTop: 12 }}>
                <Text style={{ ...type.caption, ...num, color: token("foreground"), fontWeight: "600" }}>现在</Text>
              </View>
              <Rail node={a().turn ? "live" : "planned"} top bottom lead={15} />
              <View class="flex-1 gap-2" style={{ minWidth: 0, padding: 12, borderRadius: token("radius-row"), backgroundColor: token("muted") }}>
                <If when={a().turn} else={<Text style={{ ...type.read, color: token("foreground"), fontWeight: "600" }}>没在回复谁</Text>}>
                  <Text style={{ ...type.read, color: token("foreground"), fontWeight: "600" }}>{`回复 ${a().turn!.stream}`}</Text>
                  <Text style={{ ...type.body, color: token("foreground-secondary") }}>{`${a().turn!.reason} · 已经 ${a().turn!.sinceSec} 秒`}</Text>
                </If>
                <If when={a().call}>
                  <CallLine tool={a().call!.tool} title={a().call!.title} since={`${a().call!.sinceSec}s`} live />
                </If>
                <Each of={props.scene.background.filter((b) => b.agent === id())}>
                  {(b) => (
                    <View class="flex-row items-center gap-2">
                      <Glyph status="live" size={10} />
                      <Text style={{ ...type.caption, color: token("foreground-secondary") }}>后台</Text>
                      <Text class="flex-1" style={{ ...type.caption, color: token("foreground"), numberOfLines: 1 }}>{`${b().title} · ${b().sub}`}</Text>
                    </View>
                  )}
                </Each>
                <Each of={props.scene.runs.filter((t) => t.agent === id() && (t.status === "live" || t.status === "waiting")).sort((x, y) => x.id.localeCompare(y.id))}>
                  {(t, n) => (
                    <View class="flex-row items-center gap-2">
                      <Face tone={toneOf(id())} mood={t().status === "waiting" ? "parked" : "working"} size={20} worker={n() + 1} />
                      <Text style={{ ...type.caption, color: token("foreground-secondary"), paddingLeft: 6 }}>{`worker ${n() + 1}`}</Text>
                      <Text class="flex-1" style={{ ...type.caption, color: token("foreground"), numberOfLines: 1 }}>{`${t().title} · ${t().status === "waiting" ? "等你允许" : t().note}`}</Text>
                    </View>
                  )}
                </Each>
                <If when={a().held.length}>
                  <View class="flex-row flex-wrap gap-2">
                    <Each of={a().held}>{(h) => <Tag text={`${h().stream} 被${h().by}挡下`} />}</Each>
                  </View>
                </If>
              </View>
            </View>
          </If>
        )}
      </Each>
    </View>
  );
}

/** `scene`: which moment to show (default the usual one); `answered`: the 刚答完 list. */
export function AgentOverview(props: { agent: AgentId; scene?: Scene; answered?: boolean }) {
  const sc = () => props.scene ?? usual;
  const id = () => props.agent;
  const a = () => sc().activity[id()];
  const mine = () => sc().asks.filter((x) => x.agent === id());
  const open = () => mine().filter((x) => !(props.answered && answeredScene[x.id]?.answer));
  const quiet = () => memory[id()].findings.length > 0 || streams.some((s) => s.agent === id() && s.held && !s.held.includes("额度"));
  const busy = () => sc().runs.some((t) => t.agent === id() && (t.status === "live" || t.status === "waiting"));

  return (
    <Shell scope={id()} section="now" answered={props.answered} scene={sc()}>
      <Scroll class="flex-1" contentClass="gap-6 px-8 pt-8 pb-10">
        <View class="flex-row items-center gap-4">
          <Face tone={toneOf(id())} mood={a().mood} size={56} badge={open().length > 0} />
          <View class="flex-1 gap-1">
            <Text style={{ ...type.title, color: token("foreground") }}>{agents[id()].name}</Text>
            <Text style={{ ...type.body, color: token("muted-foreground") }}>
              {`${agents[id()].host} · ${bridges
                .filter((b) => b.agent === id())
                .map((b) => b.name)
                .join("、")} 已连接 · ${moodLabel(a().mood)}`}
            </Text>
          </View>
          <If when={a().turn}>
            <Button label="停下这一轮" kind="danger" />
          </If>
          <Button label="发消息" />
        </View>

        <View style={cols()}>
          <View style={col(1.15)}>
            <Card gap={8}>
              <CardHead title="今天" count={`${sc().turns.filter((t) => t.agent === id()).length} 轮`} more="日志" />
              <Day agent={id()} scene={sc()} />
            </Card>
          </View>
          <View class="gap-4" style={col(1)}>
            <AskList items={mine()} compact answered={props.answered} now={sc().clock.time} />
            <If when={busy()}>
              <Card gap={0}>
                <CardHead title="任务" more="全部" />
                <UnderWay scope={id()} tasksOnly scene={sc()} />
              </Card>
            </If>
            <If when={quiet()}>
              <Card gap={0}>
                <CardHead title="有空看看" />
                <Glance scope={id()} />
              </Card>
            </If>
          </View>
        </View>
      </Scroll>
    </Shell>
  );
}

