// The 等你 list, live. An answer is held 5 s (撤回 undoes it, and nothing has
// left the app); then it goes to the daemon as an `answer` command, and the
// card settles on what came back. A card answered here stays collapsed where
// it is until the app is opened again, so the list never jumps; one answered
// elsewhere (another device, the chat) leaves the list.
import { signal, Text, token, View } from "nsh";

import { Meta, AskCard, type AskAnswer, type AskOption, Card, CardHead, heldAnswer, Action, type } from "../components";
import type { AskView, Snapshot } from "../../protocol/src/index.ts";
import type { AskRef } from "../data/alerts";
import type { Desk } from "../data/desk";
import { agentOf, askKindWord, askWhere, cardOptions, hm, refusalWord, refuses } from "../data/words";

/** Asks answered in this run of the app, by `agent/id`: they keep their place. */
const answeredHere = signal<Record<string, true>>({});
const keyOf = (a: AskView) => `${a.agent}/${a.id}`;

/** Shown where it was asked: open, or answered in this run of the app (it keeps its place). */
export const keptHere = (a: AskView) => a.decision.state === "open" || !!answeredHere()[keyOf(a)];

/** `here`: shown in the conversation it was asked in, which it need not name. */
export function LiveAsk(props: { desk: Desk; ask: () => AskView; lead: boolean; compact?: boolean; here?: boolean }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const flow = heldAnswer({
    refused: (o) => refuses((o as AskOption & { id?: string }).id ?? ""),
    send: (o, settle) => {
      const a = props.ask();
      const typed = !!o.typed;
      const choice = typed ? o.label.replace(/^「|」$/g, "") : ((o as AskOption & { id?: string }).id ?? o.label);
      answeredHere.set({ ...answeredHere(), [keyOf(a)]: true });
      void props.desk.command({ kind: "answer", agent: a.agent, stream: a.stream, seq: a.seq, choice }).then((r) => {
        const at = hm(Date.now());
        if (!r.ok) return settle({ state: "failed", choice: o.label, at, note: r.code === "settled" ? refusalWord(r) : `没送到：${refusalWord(r)}` });
        const refused = refuses(choice);
        settle({
          state: "done",
          choice: o.label,
          at,
          refused,
          note: refused ? (choice === "stop" ? "已告诉它，这一轮停下了" : "已告诉它，它不会这样做") : typed ? "已转告它" : a.apply ? "已允许，它会接着做" : "已告诉它",
        });
      });
    },
  });
  // Answered somewhere else while open here: say so in place.
  const elsewhere = (): AskAnswer | undefined => {
    const d = props.ask().decision;
    if (flow.answer() || d.state === "open") return undefined;
    if (d.state === "closed") return { state: "expired", choice: "" };
    return { state: "elsewhere", choice: d.text ?? props.ask().options.find((o) => o.id === d.choice)?.label ?? d.choice ?? "", at: hm(d.at) };
  };
  const agent = () => agentOf(s(), props.ask().agent);
  return (
    <AskCard
      tone={agent()?.tone ?? "blue"}
      look={agent()?.look}
      kind={askKindWord[props.ask().kind]}
      where={props.here ? "" : askWhere(props.ask(), s())}
      title={props.ask().title}
      options={cardOptions(props.ask())}
      free={props.ask().text}
      lead={props.lead}
      compact={props.compact}
      answer={flow.answer() ?? elsewhere()}
      note={flow.note()}
      onAnswer={flow.onAnswer}
      onUndo={flow.onUndo}
    />
  );
}

/** `items`: the asks to show (in scope); open ones and the ones answered here this run. */
/** `first`: the ask to put on top, answered or not (a notification led to it). `offer`: something to turn on, under the list. */
/** `aside`: more about one ask, under its card (a running-down clock, say); `empty`: what to say when none is open. */
export function AskList(props: { desk: Desk; items: AskView[]; compact?: boolean; limit?: number; title?: string; empty?: string; first?: AskRef; offer?: { text: string; label: string; onPress: () => void }; aside?: (a: AskView) => any }) {
  const isFirst = (a: AskView) => !!props.first && a.agent === props.first.agent && a.id === props.first.id;
  const shown = () => props.items.filter((a) => a.decision.state === "open" || answeredHere()[keyOf(a)] || isFirst(a)).sort((a, b) => Number(isFirst(b)) - Number(isFirst(a)));
  const open = () => shown().filter((a) => a.decision.state === "open" && !answeredHere()[keyOf(a)]);
  const visible = () => shown().slice(0, props.limit ?? shown().length);
  return (
    <Card gap={0}>
      <CardHead title={props.title ?? "等你"} count={open().length} />
      <If when={!shown().length}>
        <Text style={{ color: token("muted-foreground"), paddingTop: 8 }}>{props.empty ?? "没有在等你的事"}</Text>
      </If>
      <Each of={visible()} key={keyOf}>
        {(a, i) => (
          <View style={{ borderTopWidth: i() ? 1 : 0, borderColor: token("border") }}>
            <LiveAsk desk={props.desk} ask={a} lead={!!open()[0] && keyOf(open()[0]!) === keyOf(a())} compact={props.compact} />
            <If when={props.aside && a().decision.state === "open"}>
              <View style={{ paddingBottom: 12 }}>{props.aside!(a())}</View>
            </If>
          </View>
        )}
      </Each>
      <If when={props.limit && shown().length > props.limit}>
        <View style={{ paddingTop: 10 }}><Meta>{`还有 ${shown().length - props.limit!} 件`}</Meta></View>
      </If>
      <If when={props.offer}>
        {(o) => (
          <View class="flex-row flex-wrap items-center gap-2" style={{ borderTopWidth: 1, borderColor: token("border"), marginTop: 8, paddingTop: 12 }}>
            <Meta>{o().text}</Meta>
            <Action label={o().label} onPress={() => o().onPress()} />
          </View>
        )}
      </If>
    </Card>
  );
}
