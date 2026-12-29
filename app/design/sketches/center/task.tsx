// A crew task: its plan as steps, what the worker is doing right now, and the
// timeline between the agent and its worker. You can add a note or stop it.
// Every part is read from one scene, so the same task reads as it was at 14:20
// (waiting on you, the ask inline) or at 14:45 (resumed and writing up).
import { Scroll, signal, Text, token, View } from "nsh";

import { Button, type ButtonKind, Card, CardHead, col, cols, Face, Glyph, ListRow, narrow, num, Row, Tag, TextField, TextLink, type } from "../../../components";

import { AskList } from "./asks";
import { Back, padX, Shell } from "./shell";
import { type Scene, type TaskRun, toneOf, usual, workerOf } from "./state";

const kindWord: Record<string, string> = { brief: "交代", progress: "进展", instruction: "补充", question: "提问", done: "完成", failed: "失败", waiting: "等待", resumed: "继续", stopped: "停下" };

const tagOf: Record<string, { text: string; tone?: "wait" | "live" | "plain" }> = {
  live: { text: "进行中", tone: "live" },
  waiting: { text: "等你", tone: "wait" },
  planned: { text: "排队" },
  done: { text: "做完了" },
  failed: { text: "没做成" },
};
const actOf: Record<string, { label: string; kind: ButtonKind } | undefined> = {
  live: { label: "停止任务", kind: "danger" },
  waiting: { label: "停止任务", kind: "danger" },
  planned: { label: "先不做", kind: "secondary" },
  failed: { label: "重试", kind: "secondary" },
};
const whenOf = (t: TaskRun) => (t.status === "planned" ? `预计 ${t.start} 开始` : t.end ? `${t.start}–${t.end}` : `${t.start} 起`);
const lineOf = (t: TaskRun) => (t.status === "done" ? `${t.end} 做完` : t.status === "planned" ? `${t.start} 开始` : t.note);

/** `scene`: which moment (default the usual one); `task`: the one opened (default
 * the comparison). The list opens any task in place. */
export function TaskDetail(props: { pane?: "list" | "detail"; scene?: Scene; task?: string }) {
  const sc = () => props.scene ?? usual;
  const runs = () => sc().runs.filter((x) => x.agent === "work");
  const picked = signal(props.task ?? "t1");
  const t = () => runs().find((x) => x.id === picked()) ?? runs()[0];
  const book = () => sc().books[t().id] ?? { plan: [], actions: [], timeline: [] };
  const wn = () => workerOf(sc(), t());
  const asked = () => sc().asks.filter((a) => a.task === t().id);
  const List = () => (
        <View style={{ width: narrow() ? undefined : token("width-list"), flex: narrow() ? 1 : undefined, borderRightWidth: narrow() ? 0 : 1, borderColor: token("border"), paddingVertical: 24, paddingHorizontal: 12 }}>
          <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), paddingHorizontal: 8, paddingBottom: 12 }}>任务</Text>
          <Each of={runs()}>
            {(x) => (
              <ListRow selected={x().id === t().id} onPress={() => picked.set(x().id)}>
                <View style={{ paddingTop: 3 }}>
                  <Glyph status={x().status} />
                </View>
                <View class="flex-1" style={{ minWidth: 0 }}>
                  <Text style={{ ...type.body, color: x().status === "done" ? token("muted-foreground") : token("foreground") }}>{x().title}</Text>
                  <Text style={{ ...type.caption, color: x().status === "failed" ? token("destructive") : token("muted-foreground"), numberOfLines: 2 }}>{lineOf(x())}</Text>
                </View>
              </ListRow>
            )}
          </Each>
        </View>

  );
  const Detail = () => (
        <Scroll class="flex-1" contentClass="gap-4 pt-6 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
          <View class="gap-2">
            <View class="flex-row items-center gap-3">
              <Text class="flex-1" style={{ ...type.title, color: token("foreground") }}>{t().title}</Text>
              <If when={actOf[t().status]}>
                <Button label={actOf[t().status]!.label} kind={actOf[t().status]!.kind} />
              </If>
            </View>
            <View class="flex-row flex-wrap items-center gap-2">
              <Tag text={tagOf[t().status].text} tone={tagOf[t().status].tone} />
              <Tag text={`档案：${t().profile}`} />
              <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`来自 ${t().origin} · ${t().workers ? `工作 PA 交给 ${t().workers} 个 worker` : "还没交给 worker"} · ${whenOf(t())}`}</Text>
            </View>
          </View>

          <View style={cols()}>
            <View class="gap-4" style={col(1.25)}>
              <If when={asked().length}>
                <AskList items={asked()} compact now={sc().clock.time} />
              </If>
              <Card gap={0}>
                <CardHead title="计划" count={`${t().steps[0]}/${t().steps[1]} 完成`} />
                <View style={{ paddingTop: 8 }}>
                  <Each of={book().plan}>
                    {(s, i) => (
                      <View class="flex-row gap-3">
                        <View class="items-center" style={{ width: 12 }}>
                          <View style={{ height: 12, justifyContent: "center", marginTop: 3 }}>
                            <Glyph status={s().status} />
                          </View>
                          <If when={i() < book().plan.length - 1}>
                            <View class="flex-1" style={{ width: 1, backgroundColor: token("border"), marginTop: 4, minHeight: 12 }} />
                          </If>
                        </View>
                        <Text class="flex-1" style={{ ...type.body, color: s().status === "planned" ? token("muted-foreground") : token("foreground"), fontWeight: s().status === "live" ? "600" : "400", paddingBottom: 14 }}>
                          {s().text}
                        </Text>
                      </View>
                    )}
                  </Each>
                </View>
              </Card>
              <Card gap={0}>
                <CardHead title="worker 在做" />
                <View style={{ paddingTop: 4 }}>
                  <If when={!book().actions.length}>
                    <Text style={{ ...type.body, color: token("muted-foreground"), paddingTop: 8 }}>还没开始</Text>
                  </If>
                  <Each of={book().actions.slice(0, 6)}>
                    {(x, i) => (
                      <Row dense top first={!i()}>
                        <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 56, paddingTop: 1 }}>{x().at}</Text>
                        <View style={{ paddingTop: 4 }}>
                          <Glyph status={x().status} size={10} />
                        </View>
                        <Text style={{ ...type.caption, ...num, color: token("foreground-secondary"), width: 80, paddingTop: 1 }}>{x().tool}</Text>
                        <Text class="flex-1" style={{ ...type.body, color: token("foreground"), numberOfLines: 2 }}>{x().text}</Text>
                      </Row>
                    )}
                  </Each>
                  <If when={book().actions.length > 6}>
                    <View style={{ paddingTop: 8 }}>
                      <TextLink label={`更早的 ${book().actions.length - 6} 步`} />
                    </View>
                  </If>
                </View>
              </Card>
            </View>

            <View style={col(1)}>
              <Card gap={16}>
                <CardHead title="来往" count={book().timeline.length || undefined} />
                <If when={!book().timeline.length}>
                  <Text style={{ ...type.body, color: token("muted-foreground") }}>开始时工作 PA 会在这里交代给 worker</Text>
                </If>
                <Each of={book().timeline}>
                  {(e) => (
                    <View class="flex-row gap-3">
                      <Face tone={toneOf("work")} mood={e().by === "worker" ? "working" : "idle"} size={24} worker={e().by === "worker" ? wn() : undefined} />
                      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                        <View class="flex-row items-center gap-2">
                          <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground") }}>{e().by === "worker" ? `worker ${wn()}` : e().by}</Text>
                          <Text style={{ ...type.caption, color: token("muted-foreground") }}>{kindWord[e().kind]}</Text>
                          <View class="flex-1" />
                          <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{e().at}</Text>
                        </View>
                        <Text style={{ ...type.body, color: token("foreground") }}>{e().text}</Text>
                      </View>
                    </View>
                  )}
                </Each>
                <If when={t().status !== "done"}>
                  <View class="flex-row items-center gap-2" style={{ borderTopWidth: 1, borderColor: token("border"), paddingTop: 12 }}>
                    <TextField grow placeholder="给这个任务补充说明…" />
                    <Button label="发送" kind="primary" />
                  </View>
                </If>
              </Card>
            </View>
          </View>
        </Scroll>
  );
  return (
    <Shell scope="work" section="tasks" scene={sc()}>
      <If when={narrow()} else={<View class="flex-1 flex-row"><List /><Detail /></View>}>
        <If when={props.pane === "list"} else={<View class="flex-1"><Back label="任务" /><Detail /></View>}>
          <List />
        </If>
      </If>
    </Shell>
  );
}
