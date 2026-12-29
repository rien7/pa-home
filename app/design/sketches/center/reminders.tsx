// Plugin page · reminders. Two kinds of time kept apart: reminders are for you;
// wake-ups are an agent's own next turns. The mark is the week itself; each
// reminder carries the face of the agent that keeps it, never colour alone.
import { Scroll, Text, token, View } from "nsh";

import { Button, Card, CardHead, col, cols, Face, Glyph, num, PageHead, Row, Segmented, TextLink, type, Week, type WeekDay } from "../../../components";

import { padX, Shell } from "./shell";
import { agents, missed, toneOf, wakeups, week } from "./state";

/** The sketches' week, as Week takes it. */
const weekDays: WeekDay[] = week.map((d, i) => ({
  day: d.day,
  date: d.date,
  today: i === 0,
  weekend: d.day === "周六" || d.day === "周日",
  items: d.items.map((x) => ({ at: x.at, title: x.title, tone: toneOf(x.agent), done: x.status === "done", repeat: x.repeat })),
}));

export function RemindersPage() {
  const total = week.reduce((n, d) => n + d.items.filter((x) => x.status === "planned").length, 0);
  return (
    <Shell scope="all" section="reminders">
      <Scroll class="flex-1" contentClass="gap-6 pt-8 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
        <PageHead title="提醒" sub={`这 7 天还有 ${total} 条 · 两个 agent 都会替你记`}>
          <Segmented items={["7 天", "全部"]} on={0} />
          <Button label="加提醒" />
        </PageHead>

        <Week days={weekDays} />

        <View style={cols()}>
          <View style={col(1.4)}>
            <Card gap={0}>
              <CardHead title="它们自己约的" count={wakeups.length} />
              <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: 4, paddingBottom: 4 }}>不是提醒你，是 agent 到点自己醒来做事。</Text>
              <Each of={wakeups}>
                {(w, i) => (
                  <Row first={!i()}>
                    <View style={{ width: 52 }}>
                      <Text style={{ ...type.body, ...num, color: token("foreground") }}>{w().at}</Text>
                      <Text style={{ ...type.micro, color: token("muted-foreground") }}>{w().day}</Text>
                    </View>
                    <Face tone={toneOf(w().agent)} mood="idle" size={20} />
                    <View class="flex-1" style={{ minWidth: 0 }}>
                      <Text style={{ ...type.body, color: token("foreground") }}>{w().why}</Text>
                      <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`${agents[w().agent].name} · ${w().from}`}</Text>
                    </View>
                    <TextLink label="取消" />
                  </Row>
                )}
              </Each>
            </Card>
          </View>
          <View style={col(1)}>
            <Card gap={0}>
              <CardHead title="晚送到的" count={missed.length} />
              <Each of={missed}>
                {(m, i) => (
                  <Row top first={!i()}>
                    <View style={{ paddingTop: 3 }}>
                      <Glyph status="held" size={10} />
                    </View>
                    <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                      <Text style={{ ...type.body, color: token("foreground") }}>{m().title}</Text>
                      <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`${m().at} · ${m().why}`}</Text>
                    </View>
                    <Face tone={toneOf(m().agent)} mood="idle" size={16} />
                  </Row>
                )}
              </Each>
            </Card>
          </View>
        </View>
      </Scroll>
    </Shell>
  );
}
