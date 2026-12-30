// Sketch: what reads as a table while it is wide, as a list once it is not. One row is one thing: its
// name, then one line of what it is about, then one line of facts said in a
// sentence (who, where, how far, when), never in columns of their own; at most
// one thing at the end of the row (an action, or the way into it).
import { Scroll, signal, Text, token, View } from "nsh";

import { Card, CardHead, Face, Glyph, Meter, PageHead, padX, Row, Steps, Tag, TextLink, type, num } from "../../../components";
import type { Snapshot, TaskView } from "../../../../protocol/src/index.ts";
import { agentOf, forProject, hm, originOf, stepsOf, taskLine, taskStatus, underWay } from "../../../data/words";

const groups: { title: string; pick: (t: TaskView) => boolean }[] = [
  { title: "等你", pick: (t) => t.status === "waiting" || t.status === "question" },
  { title: "进行中", pick: (t) => t.status === "running" },
  { title: "没做成", pick: (t) => t.status === "failed" || t.status === "cancelled" },
  { title: "做完的", pick: (t) => t.status === "done" },
];

const when = (t: TaskView) => (underWay(t) ? `${hm(t.startedAt)} 起` : `${hm(t.startedAt)}–${hm(t.lastAt)}`);

/** `end`: what the row ends with: 停止 where it can be stopped (a desktop), or the way into it (a phone, where stopping is on its page). */
export function TaskItem(props: { s: Snapshot; t: TaskView; first: boolean; end: "stop" | "open" }) {
  const t = () => props.t;
  const st = () => stepsOf(t());
  return (
    <Row pressable top first={props.first}>
      <View style={{ paddingTop: 3 }}>
        <Glyph status={taskStatus(t().status)} />
      </View>
      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
        <View class="flex-row items-center gap-2">
          <Text style={{ ...type.body, color: token("foreground"), flexShrink: 1, numberOfLines: 1 }}>{t().title}</Text>
          <If when={forProject(props.s, t().project)}>{(name) => <Tag text={name()} />}</If>
          <View class="flex-1" />
          <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{when(t())}</Text>
        </View>
        <Text style={{ ...type.caption, color: t().status === "failed" ? token("destructive") : token("foreground-secondary"), numberOfLines: 2 }}>{taskLine(t())}</Text>
        <View class="flex-row flex-wrap items-center gap-2" style={{ paddingTop: 2 }}>
          <Face tone={agentOf(props.s, t().agent)?.tone ?? "blue"} mood="idle" size={14} />
          <Text style={{ ...type.caption, color: token("muted-foreground") }}>{[t().profile, originOf(props.s, t().agent, t().origin)].filter(Boolean).join(" · ")}</Text>
          <If when={st()}>
            {(x) => (
              <View class="flex-row items-center gap-2">
                <Steps n={x().n} done={x().done} status={taskStatus(t().status)} width={48} />
                <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{`${x().done}/${x().n}`}</Text>
              </View>
            )}
          </If>
        </View>
      </View>
      <If when={props.end === "stop"} else={<Text style={{ ...type.read, color: token("muted-foreground"), paddingTop: 6 }}>›</Text>}>
        <View style={{ paddingTop: 2 }}>
          <If when={underWay(t())}>
            <TextLink tone="danger" label="停止" onPress={() => {}} />
          </If>
        </View>
      </If>
    </Row>
  );
}

/** 任务's list as a list (the lanes above it stay as they are). */
export function TaskList(props: { s: Snapshot; end: "stop" | "open" }) {
  const tasks = () => props.s.tasks;
  return (
    <Card gap={0}>
      <Each of={groups.filter((g) => tasks().some(g.pick))}>
        {(g, gi) => (
          <View style={{ paddingTop: gi() ? 16 : 0 }}>
            <View class="flex-row items-center gap-2" style={{ paddingBottom: 4 }}>
              <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{g().title}</Text>
              <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{tasks().filter(g().pick).length}</Text>
            </View>
            <Each of={tasks().filter(g().pick)}>{(t, i) => <TaskItem s={props.s} t={t()} first={i() === 0} end={props.end} />}</Each>
          </View>
        )}
      </Each>
    </Card>
  );
}

export function TasksAsList(props: { s: Snapshot; end: "stop" | "open" }) {
  const open = () => props.s.tasks.filter(underWay).length;
  return (
    <Scroll class="flex-1" style={{ backgroundColor: token("background") }} contentClass="gap-6 pt-8 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
      <PageHead title="任务" sub={`${props.s.tasks.length} 个 · ${open()} 个没完成 · agent 交给 worker 去做的事都在这里`} />
      <View style={{ width: "100%", maxWidth: 760 }}>
        <TaskList s={props.s} end={props.end} />
      </View>
    </Scroll>
  );
}

/** 用量's limits as a list: the name and when it starts again on one line, how much is used under it. */
export function QuotaList(props: { rows: { name: string; used: number; reset: string; warn?: string }[] }) {
  /** The bar reaches across what the row has. */
  const wide = signal(240);
  return (
    <Card gap={12}>
      <CardHead title="额度" />
      <View class="flex-row items-baseline gap-2">
        <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>Claude Code</Text>
        <Text style={{ ...type.caption, color: token("muted-foreground") }}>8 分钟前读的</Text>
      </View>
      <View>
        <Each of={props.rows}>
          {(r, i) => (
            <Row first={i() === 0} top>
              <View class="flex-1 gap-2" style={{ minWidth: 0 }}>
                <View class="flex-row items-baseline gap-2">
                  <Text style={{ ...type.body, color: token("foreground"), flexShrink: 1 }}>{r().name}</Text>
                  <Text style={{ ...type.caption, ...num, color: token("foreground") }}>{`${Math.round(r().used * 100)}%`}</Text>
                  <View class="flex-1" />
                  <Text style={{ ...type.caption, color: token("muted-foreground") }}>{r().reset}</Text>
                </View>
                <View class="flex-row" onLayout={(e) => wide.set(e.bounds.size.width)}>
                  <View class="flex-1">
                    <Meter value={r().used} width={wide()} track tone={r().warn ? "wait" : "plain"} label={`${r().name}用了 ${Math.round(r().used * 100)}%`} />
                  </View>
                </View>
                <If when={r().warn}>
                  <Text style={{ ...type.caption, color: token("wait") }}>{r().warn}</Text>
                </If>
              </View>
            </Row>
          )}
        </Each>
      </View>
    </Card>
  );
}
