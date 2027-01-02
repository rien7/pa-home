// 任务: the last hours as lanes (one per task: green while it runs, amber once
// it waits on you, grey when done, a cross where it failed, dashed queued),
// then every task grouped by what it needs. A task opens its page: its plan,
// what its worker does right now, the exchange with the agent, an ask that
// stopped it, a note, stop.
import { signal, Text, token, View } from "nsh";

import { Meta, Button, Card, CardHead, col, cols, Face, Fitted, Glyph, Group, Lanes, num, Page, PageHead, phone, Row, Steps, Tag, TextField, Action, type } from "../components";
import type { Snapshot, TaskView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, brief, forProject, hm, originOf, refusalWord, since, stepsOf, taskLine, taskStatus, taskWord, underWay, workerNo } from "../data/words";
import { AskList } from "./Asks";
import { Failed, inScope, Quiet, type Scope } from "./parts";

const hours = (ms: number) => {
  const d = new Date(ms);
  return d.getHours() + d.getMinutes() / 60;
};

/** Lanes read well up to six; past that only what is under way gets one. */
const MAX_LANES = 6;

function TaskLanes(props: { s: Snapshot; tasks: TaskView[] }) {
  const to = () => Math.min(24, Math.ceil(hours(props.s.now) + 0.5));
  const from = () => Math.max(0, to() - 3);
  const rows = () => {
    const start = props.s.now - (hours(props.s.now) - from()) * 3600_000;
    const all = props.tasks.filter((t) => underWay(t) || t.lastAt >= start);
    const shown = all.length > MAX_LANES ? all.filter(underWay) : all;
    return [...shown].sort((a, b) => a.startedAt - b.startedAt);
  };
  return (
    <If when={rows().length} else={<Quiet text="这三个小时没有任务" />}>
      <Lanes
        now={hm(props.s.now)}
        from={from()}
        to={to()}
        rows={rows().map((t) => ({
          id: t.id,
          title: t.title,
          start: hm(Math.max(t.startedAt, props.s.now - 3 * 3600_000)),
          ...(underWay(t) ? {} : { end: hm(t.lastAt) }),
          ...(t.status === "waiting" || t.status === "question" ? { waitFrom: hm(t.lastAt) } : {}),
          status: taskStatus(t.status),
          lead: <Face tone={agentOf(props.s, t.agent)?.tone ?? "blue"} look={agentOf(props.s, t.agent)?.look} mood="idle" size={16} />,
        }))}
      />
    </If>
  );
}

const groups: { title: string; pick: (t: TaskView) => boolean }[] = [
  { title: "等你", pick: (t) => t.status === "waiting" || t.status === "question" },
  { title: "进行中", pick: (t) => t.status === "running" },
  { title: "排队", pick: (t) => t.status === "queued" },
  { title: "没做成", pick: (t) => t.status === "failed" || t.status === "cancelled" },
  { title: "做完的", pick: (t) => t.status === "done" },
];

function StepsOf(props: { t: TaskView; width?: number }) {
  return (
    <If when={stepsOf(props.t)} else={<Text style={{ ...type.micro, color: token("muted-foreground") }}>没写计划</Text>}>
      {(st) => (
        <View class="flex-row items-center gap-2">
          <Steps n={st().n} done={st().done} status={taskStatus(props.t.status)} width={props.width ?? 64} />
          <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{`${st().done}/${st().n}`}</Text>
        </View>
      )}
    </If>
  );
}

const canStop = (t: TaskView) => t.status === "running" || t.status === "waiting" || t.status === "question";

/** With the room, columns; without, three lines: its name and when, what it is doing, then who, where and how far as one sentence. */
function TaskRow(props: { s: Snapshot; t: TaskView; wide: boolean; first: boolean; onOpen: () => void; onStop: () => void }) {
  const t = () => props.t;
  const when = () => (underWay(t()) ? `${hm(t().startedAt)} 起` : `${hm(t().startedAt)}–${hm(t().lastAt)}`);
  const from = () => [t().profile, originOf(props.s, t().agent, t().origin)].filter(Boolean).join(" · ");
  const where = () => [from(), forProject(props.s, t().project)].filter(Boolean).join(" · ");
  const face = (size: number) => <Face tone={agentOf(props.s, t().agent)?.tone ?? "blue"} look={agentOf(props.s, t().agent)?.look} mood="idle" size={size} />;
  const stop = () => (
    <If when={canStop(t())}>
      <Action tone="danger" label="停止" name={`停止「${t().title}」`} onPress={props.onStop} />
    </If>
  );
  const line = () => <Text style={{ ...type.caption, color: t().status === "failed" ? token("destructive") : token("muted-foreground"), numberOfLines: 2 }}>{taskLine(t())}</Text>;
  return (
    <If
      when={props.wide}
      else={
        <Row pressable top first={props.first} onPress={props.onOpen}>
          <View style={{ paddingTop: 3 }}>
            <Glyph status={taskStatus(t().status)} />
          </View>
          <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
            <View class="flex-row items-center gap-2">
              <Text class="flex-1" style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{t().title}</Text>
              <Text style={{ ...type.micro, ...num, color: token("muted-foreground"), flexShrink: 0 }}>{when()}</Text>
            </View>
            {line()}
            <View class="flex-row items-center gap-2">
              {face(14)}
              <If when={where()}>
                <Text style={{ ...type.micro, color: token("muted-foreground"), numberOfLines: 1, flexShrink: 1 }}>{where()}</Text>
              </If>
              <StepsOf t={t()} width={48} />
            </View>
          </View>
          <If when={!phone()}>
            <View style={{ paddingTop: 1 }}>{stop()}</View>
          </If>
        </Row>
      }
    >
      <Row pressable first={props.first} onPress={props.onOpen}>
        <Glyph status={taskStatus(t().status)} />
        <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
          <View class="flex-row items-center gap-2">
            <Text style={{ ...type.body, color: token("foreground"), flexShrink: 1 }}>{t().title}</Text>
            <If when={forProject(props.s, t().project)}>{(name) => <Tag text={name()} />}</If>
          </View>
          {line()}
        </View>
        <Text style={{ ...type.caption, color: token("muted-foreground"), width: 140, numberOfLines: 1 }}>{from() || "—"}</Text>
        <View style={{ width: 96 }}>
          <StepsOf t={t()} />
        </View>
        <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 88, textAlign: "right" }}>{when()}</Text>
        {face(16)}
        <View style={{ width: 40, alignItems: "flex-end" }}>{stop()}</View>
      </Row>
    </If>
  );
}

export function TasksPage(props: { desk: Desk; scope: Scope; onOpen: (agent: string, id: string) => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const tasks = () => s().tasks.filter((t) => inScope(props.scope, t.agent));
  const open = () => tasks().filter(underWay).length;
  const shown = () => groups.filter((g) => tasks().some(g.pick));
  const rows = (g: (typeof groups)[number], wide: () => boolean) => (
    <Each of={tasks().filter(g.pick)} key={(t) => `${t.agent}/${t.id}`}>
      {(t, i) => <TaskRow s={s()} t={t()} wide={wide()} first={i() === 0} onOpen={() => props.onOpen(t().agent, t().id)} onStop={() => void props.desk.command({ kind: "stop_task", agent: t().agent, task: t().id })} />}
    </Each>
  );
  const lanes = () => (
    <Card gap={8}>
      <CardHead title="最近 3 小时" />
      <TaskLanes s={s()} tasks={tasks()} />
    </Card>
  );
  return (
    <Page>
      <PageHead title="任务" sub={tasks().length ? `${tasks().length} 个 · ${open()} 个没完成 · agent 交给 worker 去做的事都在这里` : "agent 交给 worker 去做的事会出现在这里"} />
      {/* A phone's list first: that is what one comes for there. */}
      <If when={!phone()}>{lanes()}</If>
      <If when={tasks().length}>
        <Fitted>
          {(wide) => (
            <If
              when={phone()}
              else={
                <Card gap={0}>
                  <Each of={shown()} key={(g) => g.title}>
                    {(g, gi) => (
                      <View style={{ paddingTop: gi() ? 16 : 0 }}>
                        <View class="flex-row items-center gap-2" style={{ paddingBottom: 4 }}>
                          <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{g().title}</Text>
                          <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{tasks().filter(g().pick).length}</Text>
                        </View>
                        {rows(g(), wide)}
                      </View>
                    )}
                  </Each>
                </Card>
              }
            >
              <View class="gap-6">
                <Each of={shown()} key={(g) => g.title}>
                  {(g) => <Group title={g().title} count={tasks().filter(g().pick).length}>{rows(g(), wide)}</Group>}
                </Each>
              </View>
            </If>
          )}
        </Fitted>
      </If>
      <If when={phone()}>{lanes()}</If>
    </Page>
  );
}

const lineWord: Record<string, string> = {
  brief: "交代",
  instruction: "补充",
  answer: "回答",
  progress: "进展",
  question: "提问",
  done: "完成",
  failed: "失败",
  waiting: "等待",
  resumed: "继续",
  stopped: "停下",
  restarted: "重来",
  reopened: "重开",
};

/** The worker's log is a table from here on: three short columns, in one of the page's two halves. */
const LOG = 440;

/** One call of the worker's: when and which tool in columns, or on a line above what it did. */
function Did(props: { x: TaskView["actions"][number]; now: number; wide: boolean; first: boolean }) {
  const x = () => props.x;
  const tool = (width?: number) => <Text class={width ? undefined : "flex-1"} style={{ ...type.caption, ...num, color: token("foreground-secondary"), width, paddingTop: 1, numberOfLines: 1 }}>{x().tool}</Text>;
  const did = () => (x().running ? `${brief(x().detail) || "进行中"} · ${since(x().at, props.now)}` : brief(x().detail));
  const glyph = () => (
    <View style={{ paddingTop: 4 }}>
      <Glyph status={x().running ? "live" : x().failed ? "failed" : "done"} size={10} />
    </View>
  );
  return (
    <If
      when={props.wide}
      else={
        <Row dense top first={props.first}>
          {glyph()}
          <View class="flex-1" style={{ minWidth: 0 }}>
            <View class="flex-row items-center gap-2">
              {tool()}
              <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{hm(x().at)}</Text>
            </View>
            <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 2 }}>{did()}</Text>
          </View>
        </Row>
      }
    >
      <Row dense top first={props.first}>
        <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 56, paddingTop: 1 }}>{hm(x().at)}</Text>
        {glyph()}
        {tool(96)}
        <Text class="flex-1" style={{ ...type.body, color: token("foreground"), numberOfLines: 2 }}>{did()}</Text>
      </Row>
    </If>
  );
}

export function TaskPage(props: { desk: Desk; agent: string; id: string; onBack: () => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const t = () => s().tasks.find((x) => x.agent === props.agent && x.id === props.id);
  const agent = () => agentOf(s(), props.agent);
  const note = signal("");
  const failed = signal<string | null>(null);
  const send = () => {
    const text = note().trim();
    if (!text) return;
    note.set("");
    failed.set(null);
    void props.desk.command({ kind: "note_task", agent: props.agent, task: props.id, text }).then((r) => {
      if (r.ok) return;
      note.set(text);
      failed.set(`没送到：${refusalWord(r)}`);
    });
  };
  const stop = () => void props.desk.command({ kind: "stop_task", agent: props.agent, task: props.id });
  const who = (by: string) => (by === props.agent ? (agent()?.name ?? by) : by === t()?.worker ? `worker ${workerNo(s(), t()!)}` : by === s().owner.id ? "你" : by);
  return (
    <If when={t()} else={<Quiet text="这个任务不在了" />}>
      {(task) => (
        <Page gap={16} foot={canStop(task()) ? [{ label: "停止任务", tone: "danger", onPress: stop }] : []}>
          <View class="gap-2">
            <If when={!phone()}>
              <View class="flex-row"><Action lead="back" edge="start" label="任务" name="回到任务" onPress={props.onBack} /></View>
            </If>
            <View class="flex-row items-center gap-3">
              <Text class="flex-1" style={{ ...type.title, color: token("foreground") }}>{task().title}</Text>
              <If when={!phone() && canStop(task())}>
                <Button label="停止任务" kind="danger" onPress={stop} />
              </If>
            </View>
            <View class="flex-row flex-wrap items-center gap-2">
              <Tag text={taskWord[task().status]} tone={task().status === "running" ? "live" : task().status === "waiting" || task().status === "question" ? "wait" : "plain"} />
              <If when={forProject(s(), task().project)}>{(name) => <Tag text={name()} />}</If>
              <If when={task().profile}>
                <Tag text={`档案：${task().profile}`} />
              </If>
              <Text style={{ ...type.caption, color: token("muted-foreground") }}>
                {[task().origin && `来自 ${originOf(s(), props.agent, task().origin)}`, `${agent()?.name ?? props.agent} 交给 worker ${workerNo(s(), task())}`, underWay(task()) ? `${hm(task().startedAt)} 起` : `${hm(task().startedAt)}–${hm(task().lastAt)}`].filter(Boolean).join(" · ")}
              </Text>
            </View>
          </View>
          <View style={cols()}>
            <View class="gap-4" style={col(1.25)}>
              <If when={s().asks.some((a) => a.agent === props.agent && a.task?.ref === task().ref && a.decision.state === "open")}>
                <AskList desk={props.desk} items={s().asks.filter((a) => a.agent === props.agent && a.task?.ref === task().ref)} compact />
              </If>
              <Card gap={0}>
                <CardHead title="计划" count={stepsOf(task()) ? `${stepsOf(task())!.done}/${stepsOf(task())!.n} 完成` : undefined} />
                <If when={task().plan?.length} else={<Quiet text="worker 没写计划" />}>
                  <View style={{ paddingTop: 8 }}>
                    <Each of={task().plan ?? []}>
                      {(p, i) => (
                        <View class="flex-row gap-3">
                          <View class="items-center" style={{ width: 12 }}>
                            <View style={{ height: 12, justifyContent: "center", marginTop: 3 }}>
                              <Glyph status={p().state === "done" ? "done" : p().state === "active" ? taskStatus(task().status) : "planned"} />
                            </View>
                            <If when={i() < (task().plan?.length ?? 0) - 1}>
                              <View class="flex-1" style={{ width: 1, backgroundColor: token("border"), marginTop: 4, minHeight: 12 }} />
                            </If>
                          </View>
                          <Text class="flex-1" style={{ ...type.body, color: p().state === "pending" ? token("muted-foreground") : token("foreground"), fontWeight: p().state === "active" ? "600" : "400", paddingBottom: 14 }}>
                            {p().text}
                          </Text>
                        </View>
                      )}
                    </Each>
                  </View>
                </If>
              </Card>
              <Fitted from={LOG}>
                {(wide) => (
                  <Card gap={0}>
                    <CardHead title="worker 在做" />
                    <If when={task().actions.length} else={<Quiet text="还没开始" />}>
                      <View style={{ paddingTop: 4 }}>
                        <Each of={task().actions.slice(0, 8)}>
                          {(x, i) => (
                            <Did x={x()} now={s().now} wide={wide()} first={!i()} />
                          )}
                        </Each>
                        <If when={task().actions.length > 8}>
                          <View style={{ paddingTop: 8 }}>
                            <Meta>{`更早的 ${task().actions.length - 8} 步`}</Meta>
                          </View>
                        </If>
                      </View>
                    </If>
                  </Card>
                )}
              </Fitted>
            </View>
            <View style={col(1)}>
              <Card gap={16}>
                <CardHead title="来往" count={task().lines.length || undefined} />
                <Each of={task().lines}>
                  {(e) => (
                    <View class="flex-row gap-3">
                      <Face tone={agent()?.tone ?? "blue"} look={agent()?.look} mood={e().by === task().worker ? "working" : "idle"} size={24} worker={e().by === task().worker ? workerNo(s(), task()) : undefined} />
                      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                        <View class="flex-row items-center gap-2">
                          <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground") }}>{who(e().by)}</Text>
                          <Meta>{lineWord[e().kind] ?? e().kind}</Meta>
                          <View class="flex-1" />
                          <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{hm(e().at)}</Text>
                        </View>
                        <Text style={{ ...type.body, color: token("foreground") }}>{e().text}</Text>
                      </View>
                    </View>
                  )}
                </Each>
                <If when={underWay(task())}>
                  <View class="flex-row items-center gap-2" style={{ borderTopWidth: 1, borderColor: token("border"), paddingTop: 12 }}>
                    <TextField grow placeholder="给这个任务补充说明…" label="补充说明" value={note()} onChange={(v) => note.set(v)} onSubmit={send} />
                    <Button label="发送" kind="primary" onPress={send} />
                  </View>
                </If>
                <Failed text={failed()} />
              </Card>
            </View>
          </View>
        </Page>
      )}
    </If>
  );
}
