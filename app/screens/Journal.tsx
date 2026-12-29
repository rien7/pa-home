// 日志: every turn an agent took — why it woke, what it came to, how many
// steps, how long (a length bar), how much. A day strip per agent on top for
// rhythm; a selected turn opens its steps on a rail. The other half of the
// page is the owner's own log (Actions.tsx).
import { Scroll, signal, Text, token, View } from "nsh";

import { Card, DayStrip, Face, Glyph, ListRow, Meter, narrow, num, PageHead, padX, Segmented, type } from "../components";
import type { Snapshot, TurnView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, dayMarks, hm, reasonWord, seconds, streamName, turnResult, turnStatus } from "../data/words";
import { ActionList } from "./Actions";
import { inScope, Quiet, type Scope } from "./parts";

const wan = (n: number) => (n >= 10_000 ? `${(n / 10_000).toFixed(1)} 万` : String(n));

export function JournalPage(props: { desk: Desk; scope: Scope; mine?: boolean }) {
  const mine = signal(!!props.mine);
  const which = () => <Segmented items={["agent 做的", "你做的"]} on={mine() ? 1 : 0} onChange={(i) => mine.set(i === 1)} />;
  return (
    <If when={mine()} else={<Turns desk={props.desk} scope={props.scope}>{which()}</Turns>}>
      <ActionList desk={props.desk} scope={props.scope}>
        {which()}
      </ActionList>
    </If>
  );
}

function Turns(props: { desk: Desk; scope: Scope; children?: any }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const turns = () => s().turns.filter((t) => inScope(props.scope, t.agent));
  const picked = signal<string | null>(null);
  const sel = () => turns().find((t) => `${t.agent}/${t.id}` === picked()) ?? turns().find((t) => t.outcome) ?? null;
  const maxMs = () => Math.max(1, ...turns().map((t) => t.ms ?? 0));
  const totalS = () => Math.round(turns().reduce((n, t) => n + (t.ms ?? 0), 0) / 1000);
  const tokens = () => turns().reduce((n, t) => n + (t.tokens ?? 0), 0);
  const agents = () => s().agents.filter((a) => inScope(props.scope, a.id));
  return (
    <View class="flex-1 flex-row">
      <Scroll class="flex-1" contentClass="gap-6 pt-8 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
        <PageHead title="日志" sub={turns().length ? `${turns().length} 轮 · 共 ${Math.floor(totalS() / 60)} 分 ${totalS() % 60} 秒${tokens() ? ` · 用量约 ${wan(tokens())} tokens` : ""}` : "agent 每醒来一次，这里记一轮"}>
          {props.children}
        </PageHead>
        <Card gap={12}>
          <Each of={agents()} key={(a) => a.id}>
            {(a, i) => (
              <View class="flex-row items-start gap-3">
                <View class="flex-row items-center gap-2" style={{ width: 88, paddingTop: 2 }}>
                  <Face tone={a().tone} mood="idle" size={16} />
                  <Text style={{ ...type.caption, color: token("foreground-secondary"), numberOfLines: 1 }}>{a().name}</Text>
                </View>
                <View class="flex-1">
                  <DayStrip marks={dayMarks(s(), a().id).filter((m) => m.status !== "planned")} now={hm(s().now)} from={6} to={24} labels={i() === agents().length - 1} />
                </View>
              </View>
            )}
          </Each>
        </Card>
        <Card gap={0} pad={8}>
          <If when={turns().length} else={<Quiet text="还没有记下的轮次" />}>
            <Each of={turns()} key={(t) => `${t.agent}/${t.id}`}>
              {(t) => (
                <ListRow fixed inCard selected={sel() === t()} onPress={() => picked.set(`${t().agent}/${t().id}`)}>
                  <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 40 }}>{hm(t().startedAt)}</Text>
                  <Glyph status={turnStatus(t())} />
                  <Face tone={agentOf(s(), t().agent)?.tone ?? "blue"} mood="idle" size={16} />
                  <View class="flex-1" style={{ minWidth: 0 }}>
                    <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{turnResult(t())}</Text>
                    <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{`${reasonWord[t().reason]} · ${t().focus.map((f) => streamName(s(), t().agent, f)).join("、") || "没有对象"}`}</Text>
                  </View>
                  <If when={!narrow()}>
                    <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 36, textAlign: "right" }}>{`${t().steps.length} 步`}</Text>
                  </If>
                  <Meter track={false} width={narrow() ? 32 : 64} value={(t().ms ?? 0) / maxMs()} tone={turnStatus(t()) === "failed" ? "failed" : turnStatus(t()) === "live" ? "live" : turnStatus(t()) === "waiting" ? "wait" : "muted"} />
                  <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 40, textAlign: "right" }}>{t().ms !== undefined ? `${Math.round(t().ms! / 1000)}s` : "…"}</Text>
                </ListRow>
              )}
            </Each>
          </If>
        </Card>
      </Scroll>
      <If when={!narrow() && sel()}>
        <TurnDetail s={s()} t={sel()!} />
      </If>
    </View>
  );
}

function TurnDetail(props: { s: Snapshot; t: TurnView }) {
  const t = () => props.t;
  return (
    <Scroll style={{ width: token("width-inspector"), borderLeftWidth: 1, borderColor: token("border"), backgroundColor: token("card") }} contentClass="gap-5 px-6 pt-8 pb-10">
      <View class="gap-2">
        <View class="flex-row items-center gap-2">
          <Glyph status={turnStatus(t())} />
          <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{`${hm(t().startedAt)} · ${reasonWord[t().reason]}`}</Text>
          <View class="flex-1" />
          <Face tone={agentOf(props.s, t().agent)?.tone ?? "blue"} mood="idle" size={20} />
        </View>
        <Text style={{ ...type.title, color: token("foreground") }}>{turnResult(t())}</Text>
        <Text style={{ ...type.body, color: token("muted-foreground") }}>
          {[t().focus.length ? `关于 ${t().focus.map((f) => streamName(props.s, t().agent, f)).join("、")}` : "", `${t().steps.length} 步`, t().ms !== undefined ? seconds(t().ms!) : "还在进行", t().tokens ? `用量 ${wan(t().tokens!)} tokens` : ""].filter(Boolean).join(" · ")}
        </Text>
      </View>
      <View class="gap-2">
        <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>每一步</Text>
        <If when={t().steps.length} else={<Quiet text="这一轮没有调用工具" />}>
          <Each of={t().steps}>
            {(st, i) => (
              <View class="flex-row gap-3">
                <View class="items-center" style={{ width: 10 }}>
                  <View style={{ height: 4 }} />
                  <Glyph status={stepStatus(st())} size={10} />
                  <If when={i() < t().steps.length - 1}>
                    <View class="flex-1" style={{ width: 1, backgroundColor: token("border"), marginTop: 2 }} />
                  </If>
                </View>
                <View class="flex-1 gap-1" style={{ paddingBottom: 12, minWidth: 0 }}>
                  <If
                    when={st().kind === "tool"}
                    else={<Text style={{ ...type.caption, color: token("foreground-secondary") }}>{stepWord[st().kind] ?? st().kind}</Text>}
                  >
                    <View class="flex-row items-center gap-2">
                      <Text style={{ ...type.caption, ...num, color: token("foreground-secondary") }}>{(st() as { tool: string }).tool}</Text>
                      <View class="flex-1" />
                      <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{(st() as { ms?: number }).ms !== undefined ? `${(st() as { ms: number }).ms}ms` : ""}</Text>
                    </View>
                    <If when={(st() as { summary?: string }).summary}>
                      <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 3 }}>{(st() as { summary: string }).summary}</Text>
                    </If>
                  </If>
                </View>
              </View>
            )}
          </Each>
        </If>
      </View>
    </Scroll>
  );
}

/** A held call waits for you; it did not go wrong. */
const stepStatus = (st: TurnView["steps"][number]) => (st.kind !== "tool" || st.outcome === "ok" ? "done" : st.outcome === "held" ? "waiting" : "failed");
const stepWord: Record<string, string> = { notice: "看到了新消息", approval: "请你批准", stalled: "卡住了一会", task: "任务开始或结束", recovered: "恢复过来" };
