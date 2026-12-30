// 用量: how much of the accounts' limits is used and whether it lasts, then the
// tokens each agent used by day, and what they cost where the runtime says it.
import { Scroll, signal, Text, token, View } from "nsh";

import { Card, CardHead, DayBars, Face, Fitted, Meter, narrow, Notice, num, PageHead, padX, Row, TextLink, type } from "../components";
import type { AgentView, QuotaView, QuotaWindow, RuntimeView, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { type DayUse, fresh, lastDays, paceOf, quotaWarnings, short } from "../data/usage";
import { dayWord, hm, money, quotaProblemWord, quotaTitle, refusalWord, resetWord, warningWord, windowName } from "../data/words";
import { Failed, inScope, Quiet, type Scope } from "./parts";

export function UsagePage(props: { desk: Desk; scope: Scope }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const agents = () => s().agents.filter((a) => inScope(props.scope, a.id));
  const runtimes = () => s().runtimes.filter((r) => agents().some((a) => a.runtime === r.id));
  const priced = () => s().usage.some((u) => inScope(props.scope, u.agent) && u.days.some((d) => d.cost));
  const reading = signal(false);
  const failed = signal<string | null>(null);
  const read = async () => {
    if (reading()) return;
    reading.set(true);
    const r = await props.desk.command({ kind: "quota_check" });
    reading.set(false);
    failed.set(r.ok ? null : `没读到：${refusalWord(r)}`);
  };
  return (
    <Scroll class="flex-1" contentClass="gap-6 pt-8 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
      <PageHead title="用量" sub={`账号的额度，和每个 agent 每天用掉的 token。${priced() ? "有的运行时还报了花多少钱" : "这些运行时只报 token，不报花了多少钱"}`} />
      <Failed text={failed()} />
      <View class="gap-4" style={{ width: "100%", maxWidth: 760 }}>
        <Fitted>
          {(wide) => (
            <Card gap={0}>
              <View class="flex-row items-center gap-3">
                <View class="flex-1">
                  <CardHead icon="runtimes" title="额度" />
                </View>
                <If when={runtimes().length}>
                  <TextLink label={reading() ? "正在读" : "再读一次"} onPress={() => void read()} />
                </If>
              </View>
              <If when={!runtimes().length}>
                <Quiet text="还没有 agent 在用运行时" />
              </If>
              <Each of={runtimes()} key={(r) => r.id}>
                {(r, i) => <Account s={s()} r={r()} wide={wide()} first={i() === 0} />}
              </Each>
            </Card>
          )}
        </Fitted>
        <Each of={agents()} key={(a) => a.id}>
          {(a) => <Days s={s()} agent={a()} />}
        </Each>
      </View>
    </Scroll>
  );
}

/** One account's limits. */
function Account(props: { s: Snapshot; r: RuntimeView; wide: boolean; first: boolean }) {
  const q = () => props.r.quota;
  const credit = () => (q()?.credits?.unlimited ? "另有不限量的额外额度" : q()?.credits?.available && q()?.credits?.balance ? `额外额度还有 ${q()!.credits!.balance}` : "");
  return (
    <Row first={props.first} top>
      <View class="flex-1 gap-3" style={{ minWidth: 0 }}>
        <View class="flex-row flex-wrap items-baseline gap-2">
          <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{props.r.name}</Text>
          <Text style={{ ...type.caption, color: token("muted-foreground") }}>{quotaTitle(props.r, props.s.now)}</Text>
        </View>
        <Each of={q()?.windows ?? []} key={(w) => w.id ?? w.label}>
          {(w) => <Limit wide={props.wide} w={w()} quota={q()} now={props.s.now} />}
        </Each>
        <If when={q()?.problem}>
          <Text style={{ ...type.caption, color: q()!.problem === "unsupported" ? token("muted-foreground") : token("destructive") }}>{quotaProblemWord[q()!.problem!]}</Text>
        </If>
        <If when={credit()}>
          <Text style={{ ...type.caption, color: token("foreground-secondary") }}>{credit()}</Text>
        </If>
      </View>
    </Row>
  );
}

/** With the room, columns: its name, the bar, how much, when it starts again. Without, those words on one line and the bar under them, as long as the line. */
function Limit(props: { w: QuotaWindow; wide: boolean; quota?: QuotaView; now: number }) {
  const w = () => props.w;
  const pace = () => paceOf(w(), props.now);
  const over = () => w().resetsAt !== undefined && w().resetsAt! <= props.now;
  const share = () => (over() ? 0 : w().used);
  const percent = () => `${Math.round(share() * 100)}%`;
  const warn = () => warningWord(pace(), w(), props.quota, props.now);
  const reset = () => (over() ? "重新开始了，还没再读" : resetWord(w(), props.now));
  const bar = (width?: number) => <Meter value={share()} width={width} fill={!width} track tone={pace().level === "out" ? "failed" : pace().level === "soon" ? "wait" : "plain"} label={`${windowName(w())}用了 ${percent()}`} />;
  return (
    <View class="gap-1">
      <If
        when={props.wide}
        else={
          <View class="gap-2">
            <View class="flex-row items-baseline gap-2">
              <Text style={{ ...type.caption, color: token("foreground"), flexShrink: 1 }}>{windowName(w())}</Text>
              <Text style={{ ...type.caption, ...num, color: token("foreground"), fontWeight: "600" }}>{percent()}</Text>
              <View class="flex-1" />
              <Text style={{ ...type.micro, color: token("muted-foreground"), flexShrink: 0, maxWidth: "60%", textAlign: "right" }}>{reset()}</Text>
            </View>
            {bar()}
          </View>
        }
      >
        <View class="flex-row items-center gap-3">
          <Text style={{ ...type.caption, color: token("foreground"), width: 132, numberOfLines: 2 }}>{windowName(w())}</Text>
          {bar(160)}
          <Text style={{ ...type.caption, ...num, color: token("foreground"), width: 36 }}>{percent()}</Text>
          <Text class="flex-1" style={{ ...type.caption, color: token("muted-foreground") }}>{reset()}</Text>
        </View>
      </If>
      <If when={warn()}>
        <Text style={{ ...type.caption, color: pace().level === "out" ? token("destructive") : token("wait") }}>{warn()}</Text>
      </If>
    </View>
  );
}

/** An agent's last two weeks, and the picked day in numbers. */
function Days(props: { s: Snapshot; agent: AgentView }) {
  const days = () => lastDays(props.s.usage.find((u) => u.agent === props.agent.id), props.s.now);
  const picked = signal<string | null>(null);
  const day = () => days().find((d) => d.day === picked()) ?? days().at(-1)!;
  const sum = () => days().reduce((n, d) => n + d.total, 0);
  const cost = () => days().reduce((n, d) => n + d.cost, 0);
  const md = (d: DayUse) => `${new Date(d.at).getMonth() + 1}/${new Date(d.at).getDate()}`;
  return (
    <Card gap={12}>
      <View class="flex-row items-center gap-3">
        <Face tone={props.agent.tone} mood={props.agent.up ? "idle" : "offline"} size={20} />
        <View class="flex-1">
          <CardHead title={props.agent.name} count={sum() ? `两周 ${short(sum())}${cost() ? ` · ${money(cost())}` : ""}` : ""} />
        </View>
      </View>
      <If when={sum()} else={<Quiet text="这两周还没用过" />}>
        {/* On a phone the columns reach into the card's padding, so a finger finds each. */}
        <View style={{ marginHorizontal: narrow() ? -12 : 0 }}>
          <DayBars
            label={`${props.agent.name}每天的 token`}
            days={days().map((d, i) => ({ id: d.day, label: md(d), tick: i % 3 === 1 ? md(d) : undefined, value: d.total, said: `${dayWord(d.at, props.s.now)}，${short(d.total)}` }))}
            picked={day().day}
            onPick={(id) => picked.set(id)}
          />
        </View>
        <View class="gap-1" accessibilityLiveRegion="polite">
          <Text style={{ ...type.body, color: token("foreground") }}>{`${dayWord(day().at, props.s.now)} ${day().total ? `${short(day().total)} token · ${day().turns} 轮${day().cost ? ` · ${money(day().cost)}` : ""}` : "没用"}`}</Text>
          <If when={day().total}>
            <Text style={{ ...type.caption, color: token("foreground-secondary") }}>{split(day())}</Text>
          </If>
        </View>
      </If>
    </Card>
  );
}

/** Who used them, what was read and written, and what the cache spared. */
function split(d: DayUse): string {
  const w = fresh(d.workers);
  const cached = d.own.cached + d.workers.cached;
  return [w ? `自己 ${short(fresh(d.own))}，worker ${short(w)}` : "", `读 ${short(d.own.input + d.workers.input)}，写 ${short(d.own.output + d.workers.output)}`, cached ? `另外从缓存里读了 ${short(cached)}，便宜得多，没算进去` : ""].filter(Boolean).join(" · ");
}

/** Said on 现在 while a limit is used up or will not last. */
export function QuotaNotice(props: { s: Snapshot; scope: Scope; onUsage?: () => void }) {
  const first = () => quotaWarnings(props.s, (a) => inScope(props.scope, a))[0];
  return (
    <If when={first()}>
      {(q) => (
        <Notice
          status={q().pace.level === "out" ? "failed" : "waiting"}
          text={`${q().runtime.name}：${windowName(q().window)}的额度用了 ${Math.round(q().window.used * 100)}%，${warningWord(q().pace, q().window, q().runtime.quota, props.s.now)}`}
          act={props.onUsage && { label: "看用量", press: () => props.onUsage?.() }}
        />
      )}
    </If>
  );
}
