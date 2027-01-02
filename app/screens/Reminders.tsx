// 提醒: the coming week as days, each reminder a chip in its agent's colour,
// and so is the next time each rule of theirs fires. Under it the rules: what
// an agent does of itself when a time comes or something happens, each with
// 停下 or 继续 and 删掉, held five seconds like every change, and in 日志
// to undo after that. Last, what wakes each agent (`Attention.tsx`).
import { Text, token, View } from "nsh";

import { Meta, ActRow, Card, CardHead, Face, Page, PageHead, phone, Tag, type, Week, type WeekDay } from "../components";
import type { RuleView, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, forProject, hm, refusalWord, ruleDo, ruleLine, ruleState, sameDay } from "../data/words";
import { AttentionCard } from "./Attention";
import { HeldBar, heldChange } from "./hold";
import { inScope, Quiet, type Scope } from "./parts";

const WEEKDAY = "周日 周一 周二 周三 周四 周五 周六".split(" ");

export function weekOf(s: Snapshot, scope: Scope): WeekDay[] {
  const start = new Date(s.now);
  start.setHours(0, 0, 0, 0);
  const tone = (agent: string) => agentOf(s, agent)?.tone ?? "blue";
  const look = (agent: string) => agentOf(s, agent)?.look;
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start.getTime() + i * 86_400_000);
    const reminders = s.reminders.filter((r) => inScope(scope, r.agent) && sameDay(r.at, d.getTime())).map((r) => ({ when: r.at, at: hm(r.at), title: r.text, tone: tone(r.agent), look: look(r.agent), project: forProject(s, r.project), done: r.at < s.now }));
    const rules = s.rules.filter((r) => r.state === "on" && r.nextAt !== undefined && inScope(scope, r.agent) && sameDay(r.nextAt, d.getTime())).map((r) => ({ when: r.nextAt!, at: hm(r.nextAt!), title: r.title, tone: tone(r.agent), look: look(r.agent), project: forProject(s, r.project), done: false }));
    return {
      day: i === 0 ? "今天" : i === 1 ? "明天" : WEEKDAY[d.getDay()]!,
      date: `${d.getMonth() + 1}/${d.getDate()}`,
      today: i === 0,
      weekend: d.getDay() === 0 || d.getDay() === 6,
      items: [...reminders, ...rules].sort((a, b) => a.when - b.when).map(({ when: _, ...x }) => x),
    };
  });
}

export function RemindersPage(props: { desk: Desk; scope: Scope }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const n = () => s().reminders.filter((r) => inScope(props.scope, r.agent)).length;
  return (
    <Page>
      <PageHead title="提醒" sub={n() ? `${n()} 个提醒 · 跟 agent 说「提醒我…」就会加在这里` : "跟 agent 说「提醒我…」，提醒会出现在这里"} />
      {/* On a phone a card is not put in another. */}
      <If when={phone()} else={<Card gap={0}><Week days={weekOf(s(), props.scope)} /></Card>}>
        <Week days={weekOf(s(), props.scope)} />
      </If>
      <RulesCard desk={props.desk} scope={props.scope} />
      <AttentionCard desk={props.desk} scope={props.scope} />
    </Page>
  );
}

/** The rules of the agents in scope, those that go on first. */
export function RulesCard(props: { desk: Desk; scope: Scope }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const order = { on: 0, off: 1, ended: 2 } as const;
  const rules = () => s().rules.filter((r) => inScope(props.scope, r.agent)).sort((a, b) => order[a.state] - order[b.state] || a.createdAt - b.createdAt);
  const going = () => rules().filter((r) => r.state === "on").length;
  const held = heldChange();
  const change = (r: RuleView, what: "off" | "on" | "remove") => {
    const { desk } = props;
    const { agent, id } = r;
    held.start(ruleDo(r, what), async () => {
      const c = await desk.command(what === "remove" ? { kind: "rule_remove", agent, rule: id } : { kind: "rule_set", agent, rule: id, on: what === "on" });
      if (c.ok) return `${ruleDo(r, what, true)}${what === "remove" ? "：在日志里可以撤销" : ""}`;
      return c.code === "not_found" ? `规则「${r.title}」已经不在了，或者结束了` : { failed: `没${ruleDo(r, what)}：${refusalWord(c)}` };
    });
  };
  return (
    <Card gap={0}>
      <CardHead icon="reminders" title="规则" count={going() || undefined} />
      <View style={{ paddingTop: 4 }}>
        <HeldBar held={held} />
      </View>
      <If when={rules().length} else={<Quiet text="还没有规则。跟 agent 说「每个工作日早上…」或者「来了新邮件就…」，它会定一条，到时候自己去做" />}>
        <View style={{ paddingTop: 4 }}>
          <Each of={rules()} key={(r) => `${r.agent}/${r.id}`}>
            {(r, i) => (
              <ActRow
                title={r().title}
                first={i() === 0}
                top
                acts={[
                  r().state !== "ended" && { label: r().state === "on" ? "停下" : "继续", name: ruleDo(r(), r().state === "on" ? "off" : "on"), onPress: () => change(r(), r().state === "on" ? "off" : "on") },
                  { label: "删掉", name: ruleDo(r(), "remove"), tone: phone() ? "danger" : "plain", onPress: () => change(r(), "remove") },
                ]}
              >
                <If when={props.scope === "all"}>
                  <Face tone={agentOf(s(), r().agent)?.tone ?? "blue"} look={agentOf(s(), r().agent)?.look} mood="idle" size={20} />
                </If>
                <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                  <View class="flex-row flex-wrap items-center gap-2">
                    <Text style={{ ...type.body, color: r().state === "on" ? token("foreground") : token("muted-foreground") }}>{r().title}</Text>
                    <If when={r().remind}>
                      <Tag text="提醒你" />
                    </If>
                    <If when={ruleState(r())}>{(t) => <Tag text={t()} tone={r().missing && r().state === "on" ? "wait" : "plain"} />}</If>
                  </View>
                  <Meta>{ruleLine(r(), s())}</Meta>
                  <Text style={{ ...type.caption, color: token("foreground-secondary") }}>{r().do}</Text>
                </View>
              </ActRow>
            )}
          </Each>
        </View>
      </If>
    </Card>
  );
}
