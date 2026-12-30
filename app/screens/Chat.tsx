// 对话: the conversations an agent is in, and one opened. You talk to an agent
// in its chat; other conversations read as their log. History is fetched
// when one opens and again whenever its latest entry changes. Beside a message
// is how the agent's turn over it stands, and the way to that turn.
import { effect, Scroll, type ScrollRef, signal, Text, token, View, type ViewRef } from "nsh";

import { Button, Face, Glyph, ListRow, Mark, narrow, num, padX, TextField, TextLink, type } from "../components";
import type { BridgeKind, Message, Snapshot, StreamView, TurnView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, bridgeName, dayWord, fixWord, handledWord, hm, refusalWord, statusOf, streamLabel, turnOf, turnStatus } from "../data/words";
import { Failed, inScope, Quiet, type Scope } from "./parts";

const keyOf = (st: StreamView) => `${st.agent}/${st.id}`;

type Open = { agent: string; id: string; /** The message led here. */ seq?: number };

export function ChatPage(props: { desk: Desk; scope: Scope; open?: Open; onTurn?: (agent: string, id: string) => void; onFix?: (runtime: string) => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const streams = () => s().streams.filter((x) => inScope(props.scope, x.agent)).sort((a, b) => (b.latest?.at ?? 0) - (a.latest?.at ?? 0));
  const picked = signal<string | null>(props.open ? `${props.open.agent}/${props.open.id}` : null);
  const open = () => streams().find((x) => keyOf(x) === picked()) ?? streams().find((x) => x.id === "chat") ?? streams()[0] ?? null;
  return (
    <View class="flex-1 flex-row">
      <If when={!narrow()}>
        <View class="gap-1" style={{ width: token("width-list"), borderRightWidth: 1, borderColor: token("border"), paddingVertical: 24, paddingHorizontal: 12 }}>
          <Text style={{ ...type.title, color: token("foreground"), paddingHorizontal: 8, paddingBottom: 12 }}>对话</Text>
          <Each of={streams()} key={keyOf}>
            {(x) => (
              <ListRow selected={open() === x()} onPress={() => picked.set(keyOf(x()))}>
                <View style={{ paddingTop: 2 }}>
                  <Face tone={agentOf(s(), x().agent)?.tone ?? "blue"} mood="idle" size={20} />
                </View>
                <View class="flex-1" style={{ minWidth: 0 }}>
                  <View class="flex-row items-center gap-2">
                    <Text class="flex-1" style={{ ...type.body, color: token("foreground"), fontWeight: "600", numberOfLines: 1 }}>
                      {props.scope === "all" ? `${agentOf(s(), x().agent)?.name ?? x().agent} · ${streamLabel(x())}` : streamLabel(x())}
                    </Text>
                    <If when={x().latest}>
                      <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{hm(x().latest!.at)}</Text>
                    </If>
                  </View>
                  <View class="flex-row items-center gap-2">
                    <Text class="flex-1" style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{x().latest?.text ?? "还没有消息"}</Text>
                    <If when={x().unread}>
                      <Text style={{ ...type.caption, ...num, color: token("wait"), fontWeight: "600" }}>{x().unread}</Text>
                    </If>
                  </View>
                </View>
              </ListRow>
            )}
          </Each>
        </View>
      </If>
      <If when={open()} else={<View style={{ padding: padX() }}><Quiet text={agentOf(s(), props.scope)?.state === "starting" ? "正在启动，马上就能说话" : "还没有对话"} /></View>}>
        {(st) => <Thread desk={props.desk} stream={st()} at={props.open && keyOf(st()) === `${props.open.agent}/${props.open.id}` ? props.open.seq : undefined} onTurn={props.onTurn} onFix={props.onFix} />}
      </If>
    </View>
  );
}

function Thread(props: { desk: Desk; stream: StreamView; /** The message to show first. */ at?: number; onTurn?: (agent: string, id: string) => void; onFix?: (runtime: string) => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const agent = () => agentOf(s(), props.stream.agent);
  const messages = signal<Message[]>([]);
  const draft = signal("");
  const failed = signal<string | null>(null);
  let log: ScrollRef | undefined;
  let target: ViewRef | undefined;
  let shown = false;
  // Fetch again when the stream or its latest entry changes.
  effect(() => {
    const st = props.stream;
    void st.latest?.at;
    void props.desk.history(st.agent, st.id, 80).then((m) => {
      messages.set(m);
      setTimeout(() => {
        // The message led here comes first, once; then the newest.
        if (props.at !== undefined && !shown && target) target.reveal({ vertical: "center", animated: false });
        else log?.scrollTo({ y: 1e6, animated: false });
        shown = true;
      }, 0);
    });
  });
  /** By message, the turn over it: told once, at the first message of a turn. */
  const turns = () => {
    const seen = new Set<string>();
    const by = new Map<number, TurnView>();
    for (const m of messages()) {
      const t = turnOf(s(), props.stream.agent, props.stream.id, m.seq);
      if (t && !seen.has(t.id)) by.set(m.seq, t);
      if (t) seen.add(t.id);
    }
    return by;
  };
  const canSend = () => props.stream.id === "chat";
  const send = () => {
    const text = draft().trim();
    if (!text) return;
    draft.set("");
    failed.set(null);
    void props.desk.command({ kind: "text", agent: props.stream.agent, text }).then((r) => {
      if (!r.ok) {
        // The words stay, to send again.
        draft.set(text);
        failed.set(`没送到：${refusalWord(r)}`);
        return;
      }
      void props.desk.history(props.stream.agent, props.stream.id, 80).then((m) => messages.set(m));
    });
  };
  const busy = () => !!agent()?.turn;
  return (
    <View class="flex-1">
      <View class="flex-row items-center gap-3" style={{ height: 72, paddingHorizontal: padX(), borderBottomWidth: 1, borderColor: token("border") }}>
        <View class="flex-1 gap-1">
          <Text style={{ ...type.title, color: token("foreground") }}>{streamLabel(props.stream)}</Text>
          <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`${agent()?.name ?? props.stream.agent}${busy() ? " · 正在回复" : ""}`}</Text>
        </View>
      </View>
      <Scroll ref={(r: ScrollRef) => (log = r)} class="flex-1" contentClass="pt-4 pb-8" contentStyle={{ paddingHorizontal: padX() }}>
        <If when={messages().length} else={<Quiet text="还没有消息" />}>
          <Each of={messages()} key={(m) => m.seq}>
            {(m, i) => (
              <View>
                <If when={i() === 0 || dayWord(messages()[i() - 1]!.at, s().now) !== dayWord(m().at, s().now)}>
                  <DayBreak text={dayWord(m().at, s().now)} />
                </If>
                <View
                  ref={(r: ViewRef) => {
                    if (m().seq === props.at) target = r;
                  }}
                  class="flex-row items-start gap-3"
                  style={{ paddingVertical: 10, marginHorizontal: -8, paddingHorizontal: 8, borderRadius: token("radius-row"), backgroundColor: m().seq === props.at ? token("accent") : "transparent" }}
                >
                  <If when={m().person} else={<Face tone={agent()?.tone ?? "blue"} mood="idle" size={24} />}>
                    <Mark name={m().author === s().owner.id ? (s().owner.name ?? "你") : m().author} size={24} />
                  </If>
                  <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                    <View class="flex-row items-center gap-3">
                      <View class="flex-1 flex-row items-center gap-2" style={{ minWidth: 0 }}>
                        <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground"), numberOfLines: 1, flexShrink: 1 }}>{`${m().author === s().owner.id ? "你" : m().person ? m().author : (agent()?.name ?? m().author)}${m().via ? ` · ${bridgeName[m().via as BridgeKind] ?? m().via}` : ""}`}</Text>
                        <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{hm(m().at)}</Text>
                      </View>
                      <If when={turns().get(m().seq)}>
                        {(t) => (
                          <View class="flex-row items-center gap-2" style={{ flexShrink: 0 }}>
                            <Glyph status={turnStatus(t())} size={10} />
                            <TextLink label={handledWord(t())} onPress={() => props.onTurn?.(t().agent, t().id)} />
                          </View>
                        )}
                      </If>
                    </View>
                    <If when={m().text}>
                      <Text style={{ ...type.read, color: token("foreground") }}>{m().text}</Text>
                    </If>
                    <If when={m().files?.length}>
                      <Text style={{ ...type.caption, color: token("foreground-secondary") }}>{`附件：${m().files!.join("、")}`}</Text>
                    </If>
                  </View>
                </View>
              </View>
            )}
          </Each>
        </If>
        <If when={busy()}>
          <View class="flex-row items-center gap-2" style={{ paddingLeft: 36, paddingTop: 4 }}>
            <Glyph status="live" size={10} />
            <Text style={{ ...type.caption, color: token("foreground-secondary") }}>正在想怎么回</Text>
          </View>
        </If>
      </Scroll>
      <If when={canSend()}>
        <View class="gap-1 justify-center" style={{ minHeight: 64, paddingVertical: 12, paddingHorizontal: padX(), borderTopWidth: 1, borderColor: token("border") }}>
          <If
            when={agent() && !agent()!.up}
            else={
              <View class="flex-row items-center gap-2">
                <TextField grow placeholder={`跟${agent()?.name ?? "它"}说…`} label="消息" value={draft()} onChange={(v) => draft.set(v)} onSubmit={send} />
                <Button label="发送" kind="primary" onPress={send} />
              </View>
            }
          >
            <View class="flex-row items-center gap-2" accessibilityLiveRegion="polite">
              <Glyph status="held" size={10} />
              <Text class="flex-1" style={{ ...type.body, color: token("foreground-secondary") }}>{`${statusOf(agent()!, s())}，现在收不到消息`}</Text>
              <If when={fixWord(agent()!)}>{(label) => <Button label={label()} onPress={() => props.onFix?.(agent()!.runtime)} />}</If>
            </View>
          </If>
          <Failed text={failed()} />
        </View>
      </If>
    </View>
  );
}

function DayBreak(props: { text: string }) {
  return (
    <View class="flex-row items-center gap-3" style={{ paddingTop: 16, paddingBottom: 8 }}>
      <View class="flex-1" style={{ height: 1, backgroundColor: token("border") }} />
      <Text style={{ ...type.caption, color: token("muted-foreground") }}>{props.text}</Text>
      <View class="flex-1" style={{ height: 1, backgroundColor: token("border") }} />
    </View>
  );
}
