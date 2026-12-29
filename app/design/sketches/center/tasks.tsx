// Plugin page · tasks. The mark is the day as lanes: one lane per task, a bar
// from when it started to when it ended, in the status colours — grey when
// done, green while running, amber from the moment it waits on you, a cross
// where it failed, a dashed outline for what is queued. Now is one line down
// every lane. Below, the same tasks grouped by what they need.
import { Scroll, Text, token, View } from "nsh";

import { Button, Card, CardHead, Face, Glyph, Lanes, num, PageHead, Row, Segmented, Steps, TextLink, type } from "../../../components";

import { padX, Shell } from "./shell";
import { type Scene, type TaskRun, toneOf, usual } from "./state";

// The window the lanes show: the last three hours around now.
const FROM = 13.5;
const TO = 16.5;
const h = (t: string) => {
  const [a, b] = t.split(":").map(Number);
  return a + b / 60;
};

/** Lanes read well up to six; past that only what runs, waits or is queued gets a lane, the rest stays in the list. */
const MAX_LANES = 6;
export const lanes = (runs: TaskRun[]) => {
  const all = runs.filter((t) => !t.end || h(t.end) >= FROM);
  const shown = all.length > MAX_LANES ? all.filter((t) => t.status === "live" || t.status === "waiting" || t.status === "planned") : all;
  return { shown: [...shown].sort((a, b) => a.start.localeCompare(b.start)), hidden: runs.length - shown.length };
};

function TaskLanes(props: { scene: Scene }) {
  return (
    <Lanes
      now={props.scene.clock.time}
      from={FROM}
      to={TO}
      rows={lanes(props.scene.runs).shown.map((t) => ({ id: t.id, title: t.title, start: t.start, end: t.end, waitFrom: t.waitFrom, waitTo: t.waitTo, status: t.status, lead: <Face tone={toneOf(t.agent)} mood="idle" size={16} /> }))}
    />
  );
}

const groups: { title: string; pick: (t: TaskRun) => boolean }[] = [
  { title: "等你", pick: (t) => t.status === "waiting" },
  { title: "进行中", pick: (t) => t.status === "live" },
  { title: "排队", pick: (t) => t.status === "planned" },
  { title: "没做成", pick: (t) => t.status === "failed" },
  { title: "今天做完的", pick: (t) => t.status === "done" },
];

function TaskLine(props: { t: TaskRun; first: boolean }) {
  const t = () => props.t;
  return (
    <Row pressable first={props.first}>
      <Glyph status={t().status} />
      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
        <Text style={{ ...type.body, color: token("foreground") }}>{t().title}</Text>
        <Text style={{ ...type.caption, color: t().status === "failed" ? token("destructive") : token("muted-foreground") }}>{t().note}</Text>
      </View>
      <Text style={{ ...type.caption, color: token("muted-foreground"), width: 168, numberOfLines: 1 }}>{`${t().profile} · ${t().origin}`}</Text>
      <View class="flex-row items-center gap-2" style={{ width: 96 }}>
        <Steps n={t().steps[1]} done={t().steps[0]} status={t().status} width={64} />
        <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{`${t().steps[0]}/${t().steps[1]}`}</Text>
      </View>
      <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 88, textAlign: "right" }}>{t().end && t().status !== "planned" ? `${t().start}–${t().end}` : t().status === "planned" ? `${t().start} 开始` : `${t().start} 起`}</Text>
      <Face tone={toneOf(t().agent)} mood="idle" size={16} />
      <View style={{ width: 56, alignItems: "flex-end" }}>
        <If when={t().status === "failed"}>
          <Button small label="重试" />
        </If>
        <If when={t().status === "live"}>
          <TextLink tone="danger" label="停止" />
        </If>
      </View>
    </Row>
  );
}

/** `scene`: which moment to show (default the usual one). */
export function TasksPage(props: { scene?: Scene }) {
  const sc = () => props.scene ?? usual;
  const runs = () => sc().runs;
  const live = runs().filter((t) => t.status === "live" || t.status === "waiting").length;
  return (
    <Shell scope="all" section="tasks" scene={sc()}>
      <Scroll class="flex-1" contentClass="gap-6 pt-8 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
        <PageHead title="任务" sub={`今天 ${runs().length} 个 · ${live} 个没完成 · agent 交给 worker 去做的事都在这里`}>
          <Segmented items={["今天", "7 天", "全部"]} on={0} />
        </PageHead>
        <Card gap={8}>
          <CardHead title="最近 3 小时" count={`另外 ${lanes(runs()).hidden} 个已结束，在下面的列表里`} />
          <TaskLanes scene={sc()} />
        </Card>
        <Card gap={0}>
          <Each of={groups.filter((g) => runs().some(g.pick))}>
            {(g, gi) => (
              <View style={{ paddingTop: gi() ? 16 : 0 }}>
                <View class="flex-row items-center gap-2" style={{ paddingBottom: 4 }}>
                  <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{g().title}</Text>
                  <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{runs().filter(g().pick).length}</Text>
                </View>
                <Each of={runs().filter(g().pick)}>{(t, i) => <TaskLine t={t()} first={i() === 0} />}</Each>
              </View>
            )}
          </Each>
        </Card>
      </Scroll>
    </Shell>
  );
}

