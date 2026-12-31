// 记录: one agent's record, reached from its page. Two views.
// 活动: one timeline, by day, of each turn (with what it sent, where that is not
// its title) and what the owner did to the agent, newest first; a filter
// narrows it. The turn picked opens beside it: what woke it, when, how long,
// how much; what it read, each step, what it sent.
// 统计: what is measured of it: tokens by day, the tools it called, what woke
// its turns, how fast it answers, its account's limits.
import { effect, safeArea, Scroll, signal, Text, token, untracked, View } from "nsh";

import { Action, Back, Card, CardHead, Choices, col, cols, Glyph, Icon, Meta, Meter, narrow, num, Page, phone, Row, type Status, Views, type } from "../components";
import type { ActionView, Message, Snapshot, TurnView } from "../../protocol/src/index.ts";
import { didWord, undoRefused } from "../data/actions";
import type { Desk } from "../data/desk";
import { dayShort, dayWord, hm, money, nameThen, reasonWord, seconds, streamName, turnResult, turnStatus } from "../data/words";
import { Account, Days } from "./Usage";
import { Failed, Quiet } from "./parts";

type OnStream = (agent: string, id: string, seq: number) => void;

const keyOf = (t: { agent: string; id: string }) => `${t.agent}/${t.id}`;
const wan = (n: number) => (n >= 10_000 ? `${(n / 10_000).toFixed(1)} 万` : String(n));
/** What it sent, as it was; what is no longer kept, by what came of the turn. */
const sentText = (t: TurnView, p: TurnView["posted"][number]) => p.text || turnResult(t);
/** The conversations the app can open. */
const known = (s: Snapshot, agent: string, stream: string) => s.streams.some((x) => x.agent === agent && x.id === stream);

/** A turn's title: where it replied, when what came of it is what it sent (said in full under 输出); else what came of it. */
export function turnTitle(s: Snapshot, t: TurnView): string {
  const sent = t.posted.filter((p) => sentText(t, p) === turnResult(t));
  return sent.length ? `回复 ${[...new Set(t.posted.map((p) => streamName(s, t.agent, p.stream)))].join("、")}` : turnResult(t);
}

type Item = { kind: "turn"; at: number; t: TurnView } | { kind: "done"; at: number; a: ActionView };
const FILTERS = [
  { id: "all", label: "全部" },
  { id: "sent", label: "发出的消息" },
  { id: "done", label: "操作" },
  { id: "failed", label: "失败" },
];
const keep = (f: string) => (x: Item) => (f === "all" ? true : f === "done" ? x.kind === "done" : f === "sent" ? x.kind === "turn" && x.t.posted.length > 0 : x.kind === "turn" && turnStatus(x.t) === "failed");

/** What the owner did, as the app's own log reads it again whenever it grew. */
function ownerLog(desk: Desk) {
  const got = signal<ActionView[] | null | undefined>(undefined);
  const read = async () => {
    const all = await desk.actions();
    if (all || !got()) got.set(all);
  };
  let at = "";
  effect(() => {
    const now = `${desk.snapshot()?.actions}/${desk.link()}`;
    if (now === at) return;
    at = now;
    untracked(() => void read());
  });
  return { got, read };
}

/** One turn in the timeline: what came of it, what woke it and about what, and inside it what it sent. */
function TurnItem(props: { s: Snapshot; t: TurnView; first: boolean; picked: boolean; onPress: () => void }) {
  const t = () => props.t;
  const others = () => t().posted.filter((p) => sentText(t(), p) !== turnResult(t()));
  return (
    <View style={{ borderTopWidth: props.first ? 0 : 1, borderColor: token("border") }}>
      <View
        role="button"
        accessibilityLabel={turnResult(t())}
        accessibilityState={{ selected: props.picked }}
        onPress={props.onPress}
        class="flex-row items-start gap-3"
        style={{ paddingVertical: 12, paddingHorizontal: 8, marginHorizontal: -8, borderRadius: token("radius-row"), backgroundColor: props.picked ? token("accent") : "transparent" }}
        hoverStyle={{ backgroundColor: props.picked ? token("accent") : token("muted") }}
        activeStyle={phone() ? { backgroundColor: token("muted") } : undefined}
        focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
      >
        <View style={{ paddingTop: 3 }}>
          <Glyph status={turnStatus(t())} />
        </View>
        <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
          <View class="flex-row items-start gap-3">
            <Text class="flex-1" style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{turnResult(t())}</Text>
            <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), paddingTop: 1 }}>{hm(t().startedAt)}</Text>
          </View>
          <Meta one>{[reasonWord[t().reason], t().focus.map((f) => streamName(props.s, t().agent, f)).join("、")].filter(Boolean).join(" · ")}</Meta>
          <Each of={others()}>
            {(p) => (
              <View class="flex-row gap-2" style={{ marginTop: 4, paddingLeft: 10, borderLeftWidth: 2, borderColor: token("border") }}>
                <Text style={{ ...type.caption, color: token("muted-foreground"), flexShrink: 0 }}>{`发出 → ${streamName(props.s, t().agent, p().stream)}`}</Text>
                <Text class="flex-1" style={{ ...type.caption, color: token("foreground-secondary"), numberOfLines: 1 }}>{sentText(t(), p())}</Text>
              </View>
            )}
          </Each>
        </View>
      </View>
    </View>
  );
}

/** What the owner did, in line with the turns: a plain mark, the thing done, 撤销 while it can be. */
function DoneItem(props: { s: Snapshot; a: ActionView; first: boolean; failed: string | null; onUndo: () => void }) {
  const word = () => didWord(props.a.did, props.s);
  return (
    <View style={{ borderTopWidth: props.first ? 0 : 1, borderColor: token("border") }}>
      <Row top first>
        <View style={{ paddingTop: 2 }}>
          <Icon name="check" size={14} color={token("muted-foreground")} />
        </View>
        <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
          <View class="flex-row items-start gap-3">
            <Text class="flex-1" style={{ ...type.body, color: props.a.undoneAt ? token("muted-foreground") : token("foreground"), numberOfLines: 1 }}>{word().text}</Text>
            <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), paddingTop: 1 }}>{hm(props.a.at)}</Text>
          </View>
          <Meta>{["你", word().detail, props.a.undoneAt && !props.a.undo ? "已撤销" : ""].filter(Boolean).join(" · ")}</Meta>
          <Failed text={props.failed} />
        </View>
        <If when={props.a.undo}>
          <Action edge="end" label="撤销" name={`撤销：${word().text}`} onPress={props.onUndo} />
        </If>
      </Row>
    </View>
  );
}

/** A part of the turn: its name and what is in it. */
function Section(props: { title: string; children: any }) {
  return (
    <View class="gap-2">
      <Text accessibilityLevel={3} style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{props.title}</Text>
      {props.children}
    </View>
  );
}

/** A fact of the turn: its name, its value. */
function Fact(props: { label: string; value: string }) {
  return (
    <View class="flex-row gap-3">
      <Text style={{ ...type.caption, color: token("muted-foreground"), width: 40 }}>{props.label}</Text>
      <Text class="flex-1" style={{ ...type.caption, ...num, color: token("foreground") }}>{props.value}</Text>
    </View>
  );
}

const stepStatus = (st: TurnView["steps"][number]): Status => (st.kind !== "tool" || st.outcome === "ok" ? "done" : st.outcome === "held" ? "waiting" : "failed");
const stepWord: Record<string, string> = { notice: "收到新消息", approval: "请求批准", stalled: "无响应", task: "任务开始或结束", recovered: "已恢复" };

/** What one range it read said, as the conversation has it; by how many, where that is not to be had. */
function Read(props: { desk: Desk; s: Snapshot; t: TurnView; r: TurnView["read"][number]; onStream?: OnStream }) {
  const got = signal<Message[] | null>(null);
  effect(() => {
    const { agent } = props.t;
    const { stream, from, to } = props.r;
    untracked(() => {
      got.set(null);
      void props.desk.history(agent, stream, 100).then((all) => got.set(all.filter((m) => m.seq >= from && m.seq <= to)));
    });
  });
  const where = () => streamName(props.s, props.t.agent, props.r.stream);
  return (
    <View class="gap-2">
      <View class="flex-row items-center gap-2">
        <Meta one>{`${where()} · ${props.r.to - props.r.from + 1} 条`}</Meta>
        <If when={props.onStream && known(props.s, props.t.agent, props.r.stream)}>
          <Action go label="对话" name={`${where()}：去对话`} onPress={() => props.onStream?.(props.t.agent, props.r.stream, props.r.to)} />
        </If>
      </View>
      <Each of={got() ?? []} key={(m) => m.seq}>
        {(m) => (
          <View style={{ paddingLeft: 10, borderLeftWidth: 2, borderColor: token("border") }}>
            <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 3 }}>{m().text}</Text>
            <Meta>{`${m().author} · ${hm(m().at)}`}</Meta>
          </View>
        )}
      </Each>
    </View>
  );
}

/** The turn picked: a title of two lines at most, its facts, what it read, its steps, what it sent. */
export function TurnPane(props: { desk: Desk; s: Snapshot; t: TurnView; onStream?: OnStream }) {
  const t = () => props.t;
  return (
    <Scroll
      style={{ ...(narrow() || phone() ? { flex: 1 } : { width: token("width-inspector"), borderLeftWidth: 1 }), borderColor: token("border"), backgroundColor: phone() ? token("background") : token("card") }}
      contentClass="gap-5"
      contentStyle={{ paddingHorizontal: phone() ? 16 : 24, paddingTop: phone() ? 12 : 32, paddingBottom: 40 + (phone() ? safeArea().bottom : 0) }}
    >
      <View class="gap-3">
        <View class="flex-row items-center gap-2">
          <Glyph status={turnStatus(t())} />
          <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{`${dayShort(t().startedAt, props.s.now) === "今天" ? "" : `${dayShort(t().startedAt, props.s.now)} `}${hm(t().startedAt)} · ${reasonWord[t().reason]}`}</Text>
        </View>
        <Text accessibilityLevel={2} style={{ ...type.title, color: token("foreground"), numberOfLines: 2 }}>{turnTitle(props.s, t())}</Text>
        <View class="gap-1">
          <Fact label="对话" value={t().focus.map((f) => streamName(props.s, t().agent, f)).join("、") || "—"} />
          <Fact label="时长" value={t().ms !== undefined ? [seconds(t().ms!), t().firstOutputMs !== undefined ? `首字 ${seconds(t().firstOutputMs!)}` : ""].filter(Boolean).join(" · ") : t().abandoned ? "—" : "进行中"} />
          <Fact label="用量" value={[t().tokens ? `${wan(t().tokens!)} tokens` : "", t().cost ? money(t().cost!) : ""].filter(Boolean).join(" · ") || "—"} />
        </View>
        <If when={t().abandoned}>
          <Text style={{ ...type.body, color: token("foreground-secondary") }}>中途停止（agent 或 daemon 退出），没有结果</Text>
        </If>
      </View>
      <If when={t().read.length}>
        <Section title="输入">
          <Each of={t().read} key={(r) => `${r.stream}/${r.from}`}>
            {(r) => <Read desk={props.desk} s={props.s} t={t()} r={r()} onStream={props.onStream} />}
          </Each>
        </Section>
      </If>
      <Section title="步骤">
        <If when={t().steps.length} else={<Quiet text="未调用工具" />}>
          <View>
            <Each of={t().steps}>
              {(st, i) => (
                <View class="flex-row gap-3">
                  <View class="items-center" style={{ width: 10 }}>
                    <View style={{ height: 6 }} />
                    <Glyph status={stepStatus(st())} size={10} />
                    <If when={i() < t().steps.length - 1}>
                      <View class="flex-1" style={{ width: 1, backgroundColor: token("border"), marginTop: 2 }} />
                    </If>
                  </View>
                  <View class="flex-1 gap-1" style={{ paddingBottom: 12, minWidth: 0 }}>
                    <If when={st().kind === "tool"} else={<Text style={{ ...type.caption, color: token("foreground-secondary") }}>{stepWord[st().kind] ?? st().kind}</Text>}>
                      <View class="flex-row items-center gap-2">
                        <Text style={{ ...type.caption, ...num, color: token("foreground-secondary") }}>{(st() as { tool: string }).tool}</Text>
                        <View class="flex-1" />
                        <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{(st() as { ms?: number }).ms !== undefined ? `${(st() as { ms: number }).ms}ms` : ""}</Text>
                      </View>
                      <If when={(st() as { summary?: string }).summary}>
                        <Text style={{ ...type.body, color: token("foreground") }}>{(st() as { summary: string }).summary}</Text>
                      </If>
                    </If>
                  </View>
                </View>
              )}
            </Each>
          </View>
        </If>
      </Section>
      <If when={t().posted.length}>
        <Section title="输出">
          <Each of={t().posted}>
            {(p) => (
              <View class="gap-1">
                <View selectable>
                  <Text style={{ ...type.body, color: p().text ? token("foreground") : token("muted-foreground") }}>{p().text || "原文已不在记录中"}</Text>
                </View>
                <View class="flex-row items-center gap-2">
                  <Meta one>{`${p().ask ? "问你 · " : ""}${streamName(props.s, t().agent, p().stream)}`}</Meta>
                  <If when={props.onStream && known(props.s, t().agent, p().stream)}>
                    <Action go label="对话" name={`${streamName(props.s, t().agent, p().stream)}：去对话`} onPress={() => props.onStream?.(t().agent, p().stream, p().seq)} />
                  </If>
                </View>
              </View>
            )}
          </Each>
        </Section>
      </If>
    </Scroll>
  );
}

/** 活动: the filter, then a card a day. */
function Activity(props: { desk: Desk; agent: string; picked: string | null; filter?: string; onPick: (t: TurnView) => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const log = ownerLog(props.desk);
  const filter = signal(props.filter ?? "all");
  const failed = signal<{ id: number; text: string } | null>(null);
  const undo = async (a: ActionView) => {
    failed.set(null);
    const r = await props.desk.command({ kind: "action_undo", id: a.id });
    if (!r.ok) failed.set({ id: a.id, text: undoRefused(r) });
    await log.read();
  };
  const items = (): Item[] =>
    [
      ...s().turns.filter((t) => t.agent === props.agent).map((t): Item => ({ kind: "turn", at: t.startedAt, t })),
      ...(log.got() ?? []).filter((a) => a.agent?.id === props.agent).map((a): Item => ({ kind: "done", at: a.at, a })),
    ]
      .filter(keep(filter()))
      .sort((a, b) => b.at - a.at);
  const days = () => {
    const out: { day: string; items: Item[] }[] = [];
    for (const x of items()) {
      const day = dayWord(x.at, s().now);
      if (out.at(-1)?.day === day) out.at(-1)!.items.push(x);
      else out.push({ day, items: [x] });
    }
    return out;
  };
  return (
    <>
      <Choices label="显示哪些" items={FILTERS} value={filter()} onChange={(id) => filter.set(id)} />
      <If when={days().length} else={<Card><Quiet text={filter() === "all" ? "还没有记录" : "没有这一类的记录"} /></Card>}>
        <Each of={days()} key={(d) => d.day}>
          {(d) => (
            <Card gap={0}>
              <CardHead title={d().day} count={d().items.length} />
              <View style={{ paddingTop: 4 }}>
                <Each of={d().items} key={(x) => (x.kind === "turn" ? `t/${x.t.id}` : `a/${x.a.id}`)}>
                  {(x, i) =>
                    x().kind === "turn" ? (
                      <TurnItem s={s()} t={(x() as { t: TurnView }).t} first={i() === 0} picked={props.picked === keyOf((x() as { t: TurnView }).t)} onPress={() => props.onPick((x() as { t: TurnView }).t)} />
                    ) : (
                      <DoneItem s={s()} a={(x() as { a: ActionView }).a} first={i() === 0} failed={failed()?.id === (x() as { a: ActionView }).a.id ? failed()!.text : null} onUndo={() => void undo((x() as { a: ActionView }).a)} />
                    )
                  }
                </Each>
              </View>
            </Card>
          )}
        </Each>
      </If>
    </>
  );
}

// ── 统计 ──

/** A measure as a row: its name, a length to compare (no track), its value. */
function Measure(props: { label: string; share: number; value: string; tone?: "muted" | "failed"; first?: boolean }) {
  return (
    <Row first={props.first} dense>
      <Text style={{ ...type.body, color: token("foreground"), width: 112, numberOfLines: 1 }}>{props.label}</Text>
      <View class="flex-1">
        <Meter fill track={false} value={Math.max(0.02, props.share)} tone={props.tone ?? "muted"} label={`${props.label} ${props.value}`} />
      </View>
      <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 120, textAlign: "right" }}>{props.value}</Text>
    </Row>
  );
}

const msWord = (ms: number) => (ms >= 1000 ? seconds(ms) : `${Math.round(ms)}ms`);
const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
const median = (xs: number[]) => (xs.length ? sorted(xs)[Math.floor(xs.length / 2)]! : 0);
const p90 = (xs: number[]) => (xs.length ? sorted(xs)[Math.min(xs.length - 1, Math.floor(xs.length * 0.9))]! : 0);

/** 统计: tokens by day and the tools on the left; triggers, response and the account's limits on the right. Of today's turns, as far as the record has them. */
function Stats(props: { s: Snapshot; agent: string; onUsage?: () => void }) {
  const me = () => props.s.agents.find((a) => a.id === props.agent)!;
  const turns = () => props.s.turns.filter((t) => t.agent === props.agent && dayShort(t.startedAt, props.s.now) === "今天");
  const triggers = () => Object.entries(turns().reduce<Record<string, number>>((m, t) => ((m[t.reason] = (m[t.reason] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
  const tools = () => {
    const m: Record<string, { n: number; failed: number; ms: number }> = {};
    for (const t of turns())
      for (const st of t.steps)
        if (st.kind === "tool") {
          const x = (m[st.tool] ??= { n: 0, failed: 0, ms: 0 });
          x.n++;
          if (st.outcome !== "ok" && st.outcome !== "held") x.failed++;
          x.ms += st.ms ?? 0;
        }
    return Object.entries(m).sort((a, b) => b[1].n - a[1].n);
  };
  const first = () => turns().flatMap((t) => (t.firstOutputMs !== undefined ? [t.firstOutputMs] : []));
  const whole = () => turns().flatMap((t) => (t.ms !== undefined ? [t.ms] : []));
  const slow = () => Math.max(1, p90(whole()));
  const rt = () => props.s.runtimes.find((x) => x.id === me().runtime);
  return (
    <View style={cols(860)}>
      <View class="gap-4" style={col(1.3, 860)}>
        <Days s={props.s} agent={me()} />
        <Card gap={8}>
          <CardHead title="工具" count={tools().length ? `今天 ${tools().length} 种` : ""} />
          <If when={tools().length} else={<Quiet text="今天未调用工具" />}>
            <View>
              <Each of={tools()} key={(x) => x[0]}>
                {(x, i) => <Measure first={i() === 0} label={x()[0]} share={x()[1].n / Math.max(1, ...tools().map(([, y]) => y.n))} tone={x()[1].failed ? "failed" : "muted"} value={`${x()[1].n} 次${x()[1].failed ? ` · ${x()[1].failed} 失败` : ""} · 均 ${msWord(x()[1].ms / x()[1].n)}`} />}
              </Each>
            </View>
          </If>
        </Card>
      </View>
      <View class="gap-4" style={col(1, 860)}>
        <Card gap={8}>
          <CardHead title="触发" count={turns().length ? `今天 ${turns().length} 轮` : ""} />
          <If when={triggers().length} else={<Quiet text="今天没有轮次" />}>
            <View>
              <Each of={triggers()} key={(x) => x[0]}>
                {(x, i) => <Measure first={i() === 0} label={reasonWord[x()[0] as TurnView["reason"]] ?? x()[0]} share={x()[1] / Math.max(1, ...triggers().map(([, n]) => n))} value={`${x()[1]} 轮`} />}
              </Each>
            </View>
          </If>
        </Card>
        <If when={whole().length}>
          <Card gap={8}>
            <CardHead title="响应" count="今天" />
            <View>
              <Measure first label="首字 · 中位" share={median(first()) / slow()} value={seconds(median(first()))} />
              <Measure label="首字 · P90" share={p90(first()) / slow()} value={seconds(p90(first()))} />
              <Measure label="单轮 · 中位" share={median(whole()) / slow()} value={seconds(median(whole()))} />
              <Measure label="单轮 · P90" share={p90(whole()) / slow()} value={seconds(p90(whole()))} />
            </View>
          </Card>
        </If>
        <If when={rt()?.quota ? rt() : undefined}>
          {(r) => (
            <Card gap={0}>
              <CardHead title="账号额度" more={props.onUsage ? "用量" : undefined} onMore={props.onUsage} />
              <Account s={props.s} r={r()} wide={false} first />
            </Card>
          )}
        </If>
      </View>
    </View>
  );
}

const VIEWS = ["活动", "统计"];

/**
 * One agent's record. `open`: the turn open at first. On a phone (`onOpen`), a
 * turn opens as a screen of its own, and with `open` that is all this shows.
 * `view`, `filter`: what shows at first (design frames).
 */
export function RecordsPage(props: { desk: Desk; agent: string; open?: string; view?: number; filter?: string; onBack?: () => void; onOpen?: (turn: string) => void; onStream?: OnStream; /** To every agent's use and every account's limits. */ onUsage?: () => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const me = () => s().agents.find((a) => a.id === props.agent);
  const turns = () => s().turns.filter((t) => t.agent === props.agent);
  const on = signal(props.view ?? 0);
  const picked = signal<string | null>(props.open ? `${props.agent}/${props.open}` : null);
  /** Shown beside the list: the one picked, else the newest that came to something. */
  const sel = () => turns().find((t) => keyOf(t) === picked()) ?? (narrow() ? null : (turns().find((t) => t.outcome) ?? null));
  const opened = () => (props.open ? turns().find((t) => t.id === props.open) : undefined);
  if (props.onOpen && props.open)
    return (
      <If when={opened()} else={<Page><Quiet text="这一轮不在了" /></Page>}>
        {(t) => <TurnPane desk={props.desk} s={s()} t={t()} onStream={props.onStream} />}
      </If>
    );
  return (
    <If when={me()} else={<Page><Quiet text="这个 agent 不在了" /></Page>}>
      {(a) => (
        <If
          when={narrow() && !props.onOpen && picked() && sel()}
          else={
            <View class="flex-1 flex-row">
              <Page>
                <If when={props.onBack}>
                  {(back) => (
                    <View class="flex-row">
                      <Action lead="back" edge="start" label={a().name} name={`回到${a().name}`} onPress={back()} />
                    </View>
                  )}
                </If>
                <If when={!phone()}>
                  <Text accessibilityLevel={1} style={{ ...type.title, color: token("foreground") }}>{nameThen(a().name, "· 记录")}</Text>
                </If>
                <Views label="记录的哪一面" items={VIEWS} on={on()} onChange={(i) => on.set(i)} />
                <If when={on() === 0}>
                  <Activity desk={props.desk} agent={props.agent} filter={props.filter} picked={!narrow() && !props.onOpen && sel() ? keyOf(sel()!) : null} onPick={(t) => (props.onOpen ? props.onOpen(t.id) : picked.set(keyOf(t)))} />
                </If>
                <If when={on() === 1}>
                  <Stats s={s()} agent={props.agent} onUsage={props.onUsage} />
                </If>
              </Page>
              <If when={on() === 0 && !narrow() && !props.onOpen && sel()}>
                <TurnPane desk={props.desk} s={s()} t={sel()!} onStream={props.onStream} />
              </If>
            </View>
          }
        >
          <View class="flex-1">
            <Back label="记录" onPress={() => picked.set(null)} />
            <TurnPane desk={props.desk} s={s()} t={sel()!} onStream={props.onStream} />
          </View>
        </If>
      )}
    </If>
  );
}
