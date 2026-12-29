// The 等你 list, wired: answering holds the answer for 5 s (撤回 undoes it),
// then the sketch plays what the host would report: an allowed call runs and
// finishes, a refusal is passed on. Answered cards collapse where they are;
// the count and the leading card (the one primary button) move to what is
// still open. The 刚答完 scene shows the same list frozen a moment after.
import { Text, token, View } from "nsh";

import { AskCard, type AskAnswer, type AskOption, Card, CardHead, heldAnswer, TextLink } from "../../../components";

import { type Ask, answeredScene, clock, toneOf } from "./state";

const kindLabel: Record<Ask["kind"], string> = { approval: "请你批准", widening: "扩大权限", runtime: "任务的请求", question: "请你选", parked: "对话已暂停" };

/** Options that open something rather than answer. */
const opens = (o: AskOption) => o.label === "看对话";
const refuses = (o: AskOption) => o.label.startsWith("拒绝");

/** What the host reports after the hold: your own words and refusals are passed on; anything else runs, then reports its result. */
function play(ask: Ask, o: AskOption, settle: (a: AskAnswer) => void, now: () => string) {
  if (o.typed) {
    settle({ state: "done", choice: o.label, at: now(), note: "已转告它，它会按你说的再找" });
    return;
  }
  if (refuses(o)) {
    settle({ state: "done", choice: o.label, refused: true, at: now(), note: o.stop ? "已告诉它，这一轮停下了" : "已告诉它，它不会这样做" });
    return;
  }
  if (!ask.call) {
    settle({ state: "done", choice: o.label, at: now(), note: ask.result });
    return;
  }
  settle({ state: "running", choice: o.label, call: { ...ask.call, since: "0s" } });
  setTimeout(() => settle({ state: "done", choice: o.label, at: now(), note: ask.result }), 1600);
}

export function AskBlock(props: { ask: Ask; first?: boolean; compact?: boolean; answer?: AskAnswer; note?: string; onAnswer?: (o: AskOption) => void; onUndo?: () => void }) {
  return (
    <AskCard
      tone={toneOf(props.ask.agent)}
      kind={kindLabel[props.ask.kind]}
      where={props.ask.where}
      expires={props.ask.expires}
      title={props.ask.title}
      detail={props.ask.detail}
      options={props.ask.options}
      free={props.ask.free}
      lead={props.first}
      compact={props.compact}
      answer={props.answer}
      note={props.note}
      onAnswer={props.onAnswer}
      onUndo={props.onUndo}
    />
  );
}

export function AskList(props: { items: Ask[]; compact?: boolean; limit?: number; pad?: number; answered?: boolean; now?: string }) {
  const now = () => props.now ?? clock.time;
  const flows = props.items.map((ask) =>
    heldAnswer({ refused: refuses, send: (o, settle) => play(ask, o, settle, now) }),
  );
  const answerOf = (i: number) => (props.answered ? answeredScene[props.items[i].id]?.answer : flows[i].answer());
  const noteOf = (i: number) => (props.answered ? answeredScene[props.items[i].id]?.note : flows[i].note());
  const open = () => props.items.map((_, i) => i).filter((i) => !answerOf(i));
  const lead = () => open()[0] ?? -1;
  const shown = () => props.items.slice(0, props.limit ?? props.items.length);
  return (
    <Card gap={0} pad={props.pad ?? 16}>
      <CardHead title="等你" count={open().length} />
      <If when={!open().length}>
        <Text style={{ color: token("muted-foreground"), paddingTop: 8 }}>都答完了</Text>
      </If>
      <Each of={shown()}>
        {(x, i) => (
          <View style={{ borderTopWidth: i() ? 1 : 0, borderColor: token("border") }}>
            <AskBlock
              ask={x()}
              first={i() === lead()}
              compact={props.compact}
              answer={answerOf(i())}
              note={noteOf(i())}
              onAnswer={(o) => !opens(o) && flows[i()].onAnswer(o)}
              onUndo={flows[i()].onUndo}
            />
          </View>
        )}
      </Each>
      <If when={props.limit && props.items.length > props.limit}>
        <View style={{ paddingTop: 4 }}>
          <TextLink label={`还有 ${props.items.length - props.limit!} 件`} />
        </View>
      </If>
    </Card>
  );
}
