// 日志: every turn an agent took — why it woke, what it came to, how many
// steps, how long (a length bar, its paler part the wait before the first
// word), how much. A day strip per agent on top for rhythm, then the failures
// that came back; a selected turn opens what it read, its steps on a rail and
// what it said, each the way to that conversation. The other half of the page
// is the owner's own log (Actions.tsx).
import { safeArea, Scroll, signal, Text, token, View } from "nsh";

import { ActRow, Back, Card, CardHead, DayStrip, Face, Fitted, Glyph, ListRow, Meter, narrow, num, Page, PageHead, phone, Segmented, TextLink, type } from "../components";
import type { Snapshot, TurnView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, dayMarks, dayShort, hm, money, reasonWord, repeated, seconds, streamName, turnResult, turnStatus } from "../data/words";
import { ActionList } from "./Actions";
import { inScope, Quiet, type Scope } from "./parts";

const wan = (n: number) => (n >= 10_000 ? `${(n / 10_000).toFixed(1)} 万` : String(n));

const keyOf = (t: { agent: string; id: string }) => `${t.agent}/${t.id}`;
/** Of its time, the part before the model put anything out. */
const leadOf = (t: TurnView) => (t.firstOutputMs !== undefined && t.ms ? t.firstOutputMs / t.ms : 0);
const meterTone = (t: TurnView) => (turnStatus(t) === "failed" ? "failed" : turnStatus(t) === "live" ? "live" : turnStatus(t) === "waiting" ? "wait" : "muted");
/** The conversations the app can open. */
const known = (s: Snapshot, agent: string, stream: string) => s.streams.some((x) => x.agent === agent && x.id === stream);

type OnStream = (agent: string, id: string, seq: number) => void;

export function JournalPage(props: { desk: Desk; scope: Scope; mine?: boolean; open?: { agent: string; id: string }; /** On a phone: opens a turn as a screen, and `open` is then all this page shows. */ onOpen?: (agent: string, id: string) => void; onStream?: OnStream }) {
  const mine = signal(!!props.mine);
  const which = () => <Segmented items={["agent 做的", "你做的"]} on={mine() ? 1 : 0} onChange={(i) => mine.set(i === 1)} />;
  const opened = () => props.open && (props.desk.snapshot() as Snapshot).turns.find((t) => keyOf(t) === keyOf(props.open!));
  if (props.onOpen && props.open)
    return (
      <If when={opened()} else={<Page><Quiet text="这一轮不在了" /></Page>}>
        {(t) => <TurnDetail s={props.desk.snapshot() as Snapshot} t={t()} onStream={props.onStream} />}
      </If>
    );
  return (
    <If when={mine()} else={<Turns desk={props.desk} scope={props.scope} open={props.open} onOpen={props.onOpen} onStream={props.onStream}>{which()}</Turns>}>
      <ActionList desk={props.desk} scope={props.scope}>
        {which()}
      </ActionList>
    </If>
  );
}

function Turns(props: { desk: Desk; scope: Scope; open?: { agent: string; id: string }; onOpen?: (agent: string, id: string) => void; onStream?: OnStream; children?: any }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const turns = () => s().turns.filter((t) => inScope(props.scope, t.agent));
  const picked = signal<string | null>(props.open ? keyOf(props.open) : null);
  const sel = () => turns().find((t) => keyOf(t) === picked()) ?? turns().find((t) => t.outcome) ?? null;
  const again = () => repeated(turns());
  /** One kind of failure, to see only its turns. */
  const kind = signal<string | null>(null);
  const only = () => again().find((r) => r.shape === kind()) ?? null;
  const listed = () => only()?.turns ?? turns();
  const maxMs = () => Math.max(1, ...turns().map((t) => t.ms ?? 0));
  const totalS = () => Math.round(turns().reduce((n, t) => n + (t.ms ?? 0), 0) / 1000);
  const cost = () => turns().reduce((n, t) => n + (t.cost ?? 0), 0);
  const tokens = () => turns().reduce((n, t) => n + (t.tokens ?? 0), 0);
  const agents = () => s().agents.filter((a) => inScope(props.scope, a.id));
  return (
    <If
      when={narrow() && picked() && sel()}
      else={
        <View class="flex-1 flex-row">
          <Page>
            <PageHead title="日志" sub={turns().length ? `${turns().length} 轮 · 共 ${Math.floor(totalS() / 60)} 分 ${totalS() % 60} 秒${tokens() ? ` · 用量约 ${wan(tokens())} tokens` : ""}${cost() ? ` · 花了 ${money(cost())}` : ""}` : "agent 每醒来一次，这里记一轮"}>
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
            <If when={again().length}>
              <Card gap={0}>
                <CardHead title="反复没做成" count={again().length > 1 ? `${again().length} 种` : ""} />
                <Each of={again()} key={(r) => r.shape}>
                  {(r, i) => (
                    <ActRow title="反复没做成" first={i() === 0} top acts={[{ label: kind() === r().shape ? "看全部" : "只看这些", onPress: () => kind.set(kind() === r().shape ? null : r().shape) }]}>
                      <View style={{ paddingTop: 4 }}>
                        <Glyph status="failed" />
                      </View>
                      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                        <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 2 }}>{r().turns[0]!.failure ?? r().shape}</Text>
                        <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`${r().turns.length} 次 · ${span(r().turns, s().now)}`}</Text>
                      </View>
                      <Each of={[...new Set(r().turns.map((t) => t.agent))]}>{(id) => <Face tone={agentOf(s(), id())?.tone ?? "blue"} mood="idle" size={16} />}</Each>
                    </ActRow>
                  )}
                </Each>
              </Card>
            </If>
            <Fitted>
              {(wide) => (
                <Card gap={0}>
                  <If when={turns().length} else={<Quiet text="还没有记下的轮次" />}>
                    <Each of={listed()} key={keyOf}>
                      {(t) => <TurnRow s={s()} t={t()} wide={wide()} share={(t().ms ?? 0) / maxMs()} selected={!narrow() && !props.onOpen && sel() === t()} onPress={() => (props.onOpen ? props.onOpen(t().agent, t().id) : picked.set(keyOf(t())))} />}
                    </Each>
                  </If>
                </Card>
              )}
            </Fitted>
          </Page>
          <If when={!narrow() && !props.onOpen && sel()}>
            <TurnDetail s={s()} t={sel()!} onStream={props.onStream} />
          </If>
        </View>
      }
    >
      <View class="flex-1">
        <Back label="日志" onPress={() => picked.set(null)} />
        <TurnDetail s={s()} t={sel()!} onStream={props.onStream} />
      </View>
    </If>
  );
}

/** With the room, columns: how many steps, how long as a bar and in seconds. Without, when it was at the end of its first line and the rest one sentence under it. */
function TurnRow(props: { s: Snapshot; t: TurnView; wide: boolean; /** Of the longest one's time. */ share: number; selected: boolean; onPress: () => void }) {
  const t = () => props.t;
  const about = () => t().focus.map((f) => streamName(props.s, t().agent, f)).join("、") || "没有对象";
  const face = (size: number) => <Face tone={agentOf(props.s, t().agent)?.tone ?? "blue"} mood="idle" size={size} />;
  const result = () => <Text class={props.wide ? undefined : "flex-1"} style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{turnResult(t())}</Text>;
  return (
    <If
      when={props.wide}
      else={
        <ListRow inCard selected={props.selected} onPress={props.onPress}>
          <View style={{ paddingTop: 3 }}>
            <Glyph status={turnStatus(t())} />
          </View>
          <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
            <View class="flex-row items-center gap-2">
              {result()}
              <Text style={{ ...type.micro, ...num, color: token("muted-foreground"), flexShrink: 0 }}>{hm(t().startedAt)}</Text>
            </View>
            <View class="flex-row items-center gap-2">
              {face(14)}
              <Text class="flex-1" style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{[reasonWord[t().reason], about(), `${t().steps.length} 步`, t().ms !== undefined ? seconds(t().ms!) : t().abandoned ? "" : "还在进行"].filter(Boolean).join(" · ")}</Text>
            </View>
          </View>
        </ListRow>
      }
    >
      <ListRow fixed inCard selected={props.selected} onPress={props.onPress}>
        <Glyph status={turnStatus(t())} />
        {face(16)}
        <View class="flex-1" style={{ minWidth: 0 }}>
          {result()}
          <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{`${hm(t().startedAt)} · ${reasonWord[t().reason]} · ${about()}`}</Text>
        </View>
        <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 36, textAlign: "right" }}>{`${t().steps.length} 步`}</Text>
        <If when={!t().abandoned} else={<View style={{ width: 64 }} />}>
          <Meter track={false} width={64} value={props.share} lead={leadOf(t())} tone={meterTone(t())} />
        </If>
        <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 40, textAlign: "right" }}>{t().ms !== undefined ? `${Math.round(t().ms! / 1000)}s` : t().abandoned ? "" : "…"}</Text>
      </ListRow>
    </If>
  );
}

/** From the first to the last of them, in hours and minutes. */
function span(turns: TurnView[], now: number): string {
  const when = (ms: number) => `${dayShort(ms, now) === "今天" ? "" : `${dayShort(ms, now)} `}${hm(ms)}`;
  const last = when(turns[0]!.startedAt);
  const first = when(turns.at(-1)!.startedAt);
  return first === last ? last : `${first} 到 ${last}`;
}

/** What it was given, or what it said: each line the way to the conversation, where the app has it. */
function Exchange(props: { s: Snapshot; t: TurnView; title: string; lines: { stream: string; seq: number; text: string; ask?: boolean }[]; onStream?: OnStream }) {
  return (
    <If when={props.lines.length}>
      <View class="gap-2">
        <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{props.title}</Text>
        <Each of={props.lines}>
          {(l) => (
            <View class="gap-1">
              <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 3 }}>{l().text}</Text>
              <View class="flex-row items-center gap-2">
                <Text style={{ ...type.caption, color: token("muted-foreground"), flexShrink: 1, numberOfLines: 1 }}>{`${l().ask ? "问你 · " : ""}${streamName(props.s, props.t.agent, l().stream)}`}</Text>
                <If when={props.onStream && known(props.s, props.t.agent, l().stream)}>
                  <TextLink inline label="看对话" onPress={() => props.onStream?.(props.t.agent, l().stream, l().seq)} />
                </If>
              </View>
            </View>
          )}
        </Each>
      </View>
    </If>
  );
}

function TurnDetail(props: { s: Snapshot; t: TurnView; onStream?: OnStream }) {
  const t = () => props.t;
  const read = () => t().read.map((r) => ({ stream: r.stream, seq: r.to, text: `${r.to - r.from + 1} 条消息` }));
  const posted = () => t().posted.map((p) => ({ stream: p.stream, seq: p.seq, text: p.text || "很早的一条，这里没有原文", ...(p.ask ? { ask: true } : {}) }));
  return (
    <Scroll style={{ ...(narrow() || phone() ? { flex: 1 } : { width: token("width-inspector"), borderLeftWidth: 1 }), borderColor: token("border"), backgroundColor: phone() ? token("background") : token("card") }} contentClass="gap-5" contentStyle={{ paddingHorizontal: phone() ? 16 : 24, paddingTop: phone() ? 12 : 32, paddingBottom: 40 + (phone() ? safeArea().bottom : 0) }}>
      <View class="gap-2">
        <View class="flex-row items-center gap-2">
          <Glyph status={turnStatus(t())} />
          <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{`${hm(t().startedAt)} · ${reasonWord[t().reason]}`}</Text>
          <View class="flex-1" />
          <Face tone={agentOf(props.s, t().agent)?.tone ?? "blue"} mood="idle" size={20} />
        </View>
        <Text style={{ ...type.title, color: token("foreground") }}>{turnResult(t())}</Text>
        <Text style={{ ...type.body, color: token("muted-foreground") }}>
          {[t().focus.length ? `关于 ${t().focus.map((f) => streamName(props.s, t().agent, f)).join("、")}` : "", `${t().steps.length} 步`, t().ms !== undefined ? seconds(t().ms!) : t().abandoned ? "" : "还在进行", t().tokens ? `用量 ${wan(t().tokens!)} tokens` : "", t().cost ? `花了 ${money(t().cost!)}` : ""].filter(Boolean).join(" · ")}
        </Text>
        <If when={t().abandoned}>
          <Text style={{ ...type.body, color: token("foreground-secondary") }}>做到一半，它或者 daemon 停了，所以没有结果</Text>
        </If>
        <If when={t().firstOutputMs !== undefined}>
          <View class="gap-1" style={{ paddingTop: 4 }}>
            <If when={t().ms}>
              <Meter track={false} width={240} value={1} lead={leadOf(t())} tone={meterTone(t())} />
            </If>
            <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{`等了 ${seconds(t().firstOutputMs!)}才有第一个字`}</Text>
          </View>
        </If>
      </View>
      <Exchange s={props.s} t={t()} title="它看了" lines={read()} onStream={props.onStream} />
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
      <Exchange s={props.s} t={t()} title="它说了" lines={posted()} onStream={props.onStream} />
    </Scroll>
  );
}

/** A held call waits for you; it did not go wrong. */
const stepStatus = (st: TurnView["steps"][number]) => (st.kind !== "tool" || st.outcome === "ok" ? "done" : st.outcome === "held" ? "waiting" : "failed");
const stepWord: Record<string, string> = { notice: "看到了新消息", approval: "请你批准", stalled: "卡住了一会", task: "任务开始或结束", recovered: "恢复过来" };
