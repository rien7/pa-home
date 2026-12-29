// 提醒: the coming week as days, each reminder a chip in its agent's colour.
import { Scroll } from "nsh";

import { Card, PageHead, padX, Week, type WeekDay } from "../components";
import type { Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, forProject, hm, sameDay } from "../data/words";
import { inScope, type Scope } from "./parts";

const WEEKDAY = "周日 周一 周二 周三 周四 周五 周六".split(" ");

export function weekOf(s: Snapshot, scope: Scope): WeekDay[] {
  const start = new Date(s.now);
  start.setHours(0, 0, 0, 0);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start.getTime() + i * 86_400_000);
    return {
      day: i === 0 ? "今天" : i === 1 ? "明天" : WEEKDAY[d.getDay()]!,
      date: `${d.getMonth() + 1}/${d.getDate()}`,
      today: i === 0,
      weekend: d.getDay() === 0 || d.getDay() === 6,
      items: s.reminders
        .filter((r) => inScope(scope, r.agent) && sameDay(r.at, d.getTime()))
        .map((r) => ({ at: hm(r.at), title: r.text, tone: agentOf(s, r.agent)?.tone ?? "blue", project: forProject(s, r.project), done: r.at < s.now })),
    };
  });
}

export function RemindersPage(props: { desk: Desk; scope: Scope }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const n = () => s().reminders.filter((r) => inScope(props.scope, r.agent)).length;
  return (
    <Scroll class="flex-1" contentClass="gap-6 pt-8 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
      <PageHead title="提醒" sub={n() ? `${n()} 个提醒 · 跟 agent 说「提醒我…」就会加在这里` : "跟 agent 说「提醒我…」，提醒会出现在这里"} />
      <Card gap={0}>
        <Week days={weekOf(s(), props.scope)} />
      </Card>
    </Scroll>
  );
}
