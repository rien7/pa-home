// 对话: the conversations an agent is in, and one opened, as bubbles. The near
// side (right) is ours: you in your chat; your agent where it speaks for you.
// The agent's bubbles are in its own colour, yours white, other people's grey.
// A run (one author, within five minutes) reads as one: 2pt apart, one tail,
// one face, and one line under it with the time, the messenger it came
// through and how the agent's turn over it stands. An ask is answered under
// the message that asked. You talk to an agent in its chat; the others are
// read here; you can give it files with what you say, sent to the daemon as
// soon as they are picked and with the message once it goes. History is fetched when one opens and again whenever its latest
// entry changes. In a narrow window the list comes first and one opened takes
// its place; on a phone it is a screen of its own, whole, with the tab bar out
// of the way (`onOpen` leads to it, and `open` is then all this page shows).
import { effect, keyboardFrame, Picker, type PickedFile, safeArea, Scroll, type ScrollRef, signal, Text, token, View, type ViewRef } from "nsh";

import { Back, Button, Face, Glyph, Icon, ListRow, Mark, narrow, num, padX, Page, phone, TextField, TextLink, toneFill, type, type Tone } from "../components";
import { type AgentView, type BridgeKind, FILE_MAX, FILE_PIECE, FILES_MAX, type Message, type Snapshot, type StreamView, type TurnView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, bridgeName, dayWord, fixWord, handledWord, hm, refusalWord, statusOf, streamLabel, turnOf, turnStatus } from "../data/words";
import { keptHere, LiveAsk } from "./Asks";
import { Failed, inScope, Quiet, type Scope } from "./parts";

const keyOf = (st: StreamView) => `${st.agent}/${st.id}`;

type Open = { agent: string; id: string; /** The message led here. */ seq?: number };

export function ChatPage(props: { desk: Desk; scope: Scope; open?: Open; /** On a phone: opens one as a screen. */ onOpen?: (agent: string, id: string) => void; onTurn?: (agent: string, id: string) => void; onFix?: (runtime: string) => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const streams = () => s().streams.filter((x) => inScope(props.scope, x.agent)).sort((a, b) => (b.latest?.at ?? 0) - (a.latest?.at ?? 0));
  const picked = signal<string | null>(props.open ? `${props.open.agent}/${props.open.id}` : null);
  const open = () => streams().find((x) => keyOf(x) === picked()) ?? streams().find((x) => x.id === "chat") ?? streams()[0] ?? null;
  const pick = (x: StreamView) => (props.onOpen ? props.onOpen(x.agent, x.id) : picked.set(keyOf(x)));
  const rows = () => (
    <Each of={streams()} key={keyOf}>
      {(x) => (
        <ListRow selected={!narrow() && !phone() && open() === x()} onPress={() => pick(x())}>
          <Counterpart stream={x()} agent={agentOf(s(), x().agent)} size={36} />
          <View class="flex-1" style={{ minWidth: 0 }}>
            <View class="flex-row items-center gap-2">
              <Text class="flex-1" style={{ ...type.body, color: token("foreground"), fontWeight: "600", numberOfLines: 1 }}>
                {props.scope === "all" ? `${agentOf(s(), x().agent)?.name ?? x().agent} · ${streamLabel(x())}` : streamLabel(x())}
              </Text>
              <If when={x().latest}>
                <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{hm(x().latest!.at)}</Text>
              </If>
            </View>
            <View class="flex-row items-center gap-2">
              <Text class="flex-1" style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{x().latest?.text ?? "还没有消息"}</Text>
              <If when={x().unread}>
                <View class="items-center justify-center" style={{ minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: token("radius-pill"), backgroundColor: token("wait") }}>
                  <Text style={{ ...type.micro, ...num, fontWeight: "600", color: token("primary-foreground") }}>{x().unread}</Text>
                </View>
              </If>
            </View>
          </View>
        </ListRow>
      )}
    </Each>
  );
  // Built where each layout puts them, so a node is never in two places.
  const list = () => (
    <View style={narrow() ? { flex: 1 } : { width: token("width-list"), borderRightWidth: 1, borderColor: token("border") }}>
      <If when={!narrow()}>
        <View class="flex-row items-center" style={{ height: HEAD, paddingHorizontal: 20, borderBottomWidth: 1, borderColor: token("border") }}>
          <Text style={{ ...type.title, color: token("foreground") }}>对话</Text>
        </View>
      </If>
      <View class="gap-1" style={{ padding: 12 }}>
        {rows()}
      </View>
    </View>
  );
  const toChat = (agent: string) => (props.onOpen ? props.onOpen(agent, "chat") : picked.set(`${agent}/chat`));
  const nothing = () => <View style={{ padding: padX() }}><Quiet text={agentOf(s(), props.scope)?.state === "starting" ? "正在启动，马上就能说话" : "还没有对话"} /></View>;
  const thread = () => (
    <If when={open()} else={nothing()}>
      {(st) => <Thread desk={props.desk} stream={st()} at={props.open && keyOf(st()) === `${props.open.agent}/${props.open.id}` ? props.open.seq : undefined} onTurn={props.onTurn} onFix={props.onFix} onChat={() => toChat(st().agent)} />}
    </If>
  );
  if (phone())
    return (
      <If
        when={props.open}
        else={
          <Page>
            <View style={{ marginHorizontal: -8 }}>
              <If when={streams().length} else={nothing()}>{rows()}</If>
            </View>
          </Page>
        }
      >
        {(o) => <If when={s().streams.find((x) => x.agent === o().agent && x.id === o().id)} else={<Page><Quiet text="这段对话不在了" /></Page>}>{(st) => <Thread desk={props.desk} stream={st()} at={o().seq} onTurn={props.onTurn} onFix={props.onFix} onChat={() => toChat(st().agent)} />}</If>}
      </If>
    );
  // Wide: the list beside the one open. Narrow: the list, and one opened is a screen of its own with the way back.
  return (
    <If
      when={narrow()}
      else={
        <View class="flex-1 flex-row">
          {list()}
          {thread()}
        </View>
      }
    >
      <If when={picked() && open()} else={<Scroll class="flex-1">{list()}</Scroll>}>
        <View class="flex-1">
          <Back label="对话" onPress={() => picked.set(null)} />
          {thread()}
        </View>
      </If>
    </If>
  );
}

/** Of a phone's home indicator, unless the keyboard is over it. */
const under = () => (phone() && keyboardFrame().height === 0 ? safeArea().bottom : 0);
/** The list's head and the thread's are one line. */
const HEAD = 64;
/** A run: one author, no longer apart than this. */
const RUN = 5 * 60_000;

type ThreadProps = { desk: Desk; stream: StreamView; /** The message to show first. */ at?: number; onTurn?: (agent: string, id: string) => void; onFix?: (runtime: string) => void; onChat?: () => void };

function Thread(props: ThreadProps) {
  const s = () => props.desk.snapshot() as Snapshot;
  const agent = () => agentOf(s(), props.stream.agent);
  const tone = (): Tone => agent()?.tone ?? "blue";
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
  const isChat = () => props.stream.id === "chat";
  /** Ours: you in your chat; elsewhere you, and the agent speaking for you. */
  const ours = (m: Message) => m.author === s().owner.id || (!isChat() && !m.person && m.author === props.stream.agent);
  const theAgent = (m: Message) => !m.person && m.author === props.stream.agent;
  const runOf = (i: number) => {
    const ms = messages();
    return i > 0 && ms[i - 1]!.author === ms[i]!.author && ms[i]!.at - ms[i - 1]!.at < RUN && dayWord(ms[i - 1]!.at, s().now) === dayWord(ms[i]!.at, s().now);
  };
  const lastOfRun = (i: number) => i === messages().length - 1 || !runOf(i + 1);
  const runAt = (i: number) => {
    let j = i;
    while (runOf(j)) j--;
    return messages().slice(j, i + 1);
  };
  /** The asks of this conversation, each under the last message before it. */
  const asks = () => s().asks.filter((a) => a.agent === props.stream.agent && a.stream === props.stream.id && keptHere(a));
  const asksAfter = (i: number) => {
    const ms = messages();
    return asks().filter((a) => a.seq > ms[i]!.seq && (i === ms.length - 1 || a.seq < ms[i + 1]!.seq));
  };
  const leadAsk = () => asks().find((a) => a.decision.state === "open");
  /** Files picked for the next message: each on its way to the daemon from the moment it is picked. */
  const picked = signal<Picked[]>([]);
  const pick = async () => {
    failed.set(null);
    const room = FILES_MAX - picked().length;
    if (room <= 0) return failed.set(`一次最多 ${FILES_MAX} 个文件`);
    let files: PickedFile[];
    try {
      files = await Picker.pickFiles({ multiple: true, limit: room, maxSize: FILE_MAX });
    } catch {
      return failed.set("这里选不了文件");
    }
    for (const f of files) {
      if (f.status === "tooLarge" || !f.file) {
        failed.set(`「${f.name}」太大了，最多 ${FILE_MAX >> 20} MB`);
        continue;
      }
      if (!f.size) {
        failed.set(`「${f.name}」是空的`);
        continue;
      }
      const key = ++keys;
      const done = giveFile(props.desk, props.stream.agent, f).then((id) => {
        picked.set(picked().map((p) => (p.key === key ? { ...p, state: id ? "given" : "failed" } : p)));
        return id;
      });
      picked.set([...picked(), { key, name: f.name, state: "giving", done }]);
    }
  };
  const send = async () => {
    const text = draft().trim();
    const going = picked();
    if (!text && !going.length) return;
    failed.set(null);
    if (going.some((p) => p.state === "failed")) return failed.set("有文件没传上：移除它，或重新选");
    draft.set("");
    picked.set([]);
    // What is still on its way is waited for; the words and the files stay when it does not go, to send again.
    const back = (why: string) => {
      draft.set(text);
      picked.set([...going, ...picked()]);
      failed.set(why);
    };
    const ids = await Promise.all(going.map((p) => p.done));
    if (ids.some((id) => !id)) return back("有文件没传上：移除它，或重新选");
    const r = await props.desk.command({ kind: "text", agent: props.stream.agent, text, ...(ids.length ? { files: ids as string[] } : {}) });
    if (!r.ok) return back(`没送到：${refusalWord(r)}`);
    void props.desk.history(props.stream.agent, props.stream.id, 80).then((m) => messages.set(m));
  };
  // The agent is answering here only when its turn is about this conversation.
  const busy = () => !!agent()?.turn?.focus.includes(props.stream.id);
  const max = () => (narrow() ? "84%" : "68%");
  const nameOf = (m: Message) => (m.author === s().owner.id ? "你" : m.person ? m.author : theAgent(m) ? (agent()?.name ?? m.author) : m.author);
  /** The face or mark beside a run: ours shows only where the agent speaks for you. */
  const who = (m: Message) => (
    <If when={theAgent(m)} else={<Mark name={m.author === s().owner.id ? (s().owner.name ?? "你") : m.author} agent={!m.person} size={28} />}>
      <Face tone={tone()} mood="idle" size={28} />
    </If>
  );
  return (
    // On a phone the field rides on the keyboard and the messages above make room, instead of the whole screen being pushed up.
    <View class="flex-1" style={phone() ? { paddingBottom: "env(keyboard-inset-height)" } : undefined}>
      {/* On a phone the system's bar says whose it is. */}
      <If when={!phone()}>
        <View class="flex-row items-center gap-3" style={{ height: HEAD, paddingHorizontal: padX(), borderBottomWidth: 1, borderColor: token("border") }}>
          <Counterpart stream={props.stream} agent={agent()} size={32} />
          <View class="flex-1" style={{ minWidth: 0 }}>
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{streamLabel(props.stream)}</Text>
            <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{`${agent()?.name ?? props.stream.agent}${busy() ? " · 正在回复" : ""}`}</Text>
          </View>
        </View>
      </If>
      <Scroll ref={(r: ScrollRef) => (log = r)} class="flex-1" contentClass="pt-2 pb-8" contentStyle={{ paddingHorizontal: padX() }}>
        <If when={messages().length} else={<Quiet text="还没有消息" />}>
          <Each of={messages()} key={(m) => m.seq}>
            {(m, i) => {
              const mine = () => ours(m());
              const first = () => !runOf(i());
              const last = () => lastOfRun(i());
              // Faces stand on the far side always, on the near side only for the agent speaking for you.
              const face = () => !mine() || !isChat();
              const named = () => first() && props.stream.kind === "group" && !mine();
              return (
                <View>
                  <If when={i() === 0 || dayWord(messages()[i() - 1]!.at, s().now) !== dayWord(m().at, s().now)}>
                    <DayPill text={dayWord(m().at, s().now)} />
                  </If>
                  <View
                    ref={(r: ViewRef) => {
                      if (m().seq === props.at) target = r;
                    }}
                    class="flex-row items-end gap-2"
                    style={{
                      justifyContent: mine() ? "flex-end" : "flex-start",
                      marginTop: first() && i() ? 10 : 2,
                      marginHorizontal: -8,
                      padding: m().seq === props.at ? 8 : 0,
                      paddingHorizontal: 8,
                      borderRadius: token("radius"),
                      backgroundColor: m().seq === props.at ? token("accent") : "transparent",
                    }}
                  >
                    <If when={!mine()}>
                      <View style={{ width: 28 }}>
                        <If when={last()}>{who(m())}</If>
                      </View>
                    </If>
                    <View class="gap-1" style={{ maxWidth: max(), flexShrink: 1, alignItems: mine() ? "flex-end" : "flex-start" }}>
                      <If when={named()}>
                        <Text style={{ ...type.caption, color: token("muted-foreground"), paddingHorizontal: 4 }}>{nameOf(m())}</Text>
                      </If>
                      <Bubble m={m()} mine={mine()} tail={last()} fill={theAgent(m()) ? toneFill(tone()) : mine() ? token("card") : token("muted")} line={!theAgent(m())} />
                    </View>
                    <If when={mine() && face()}>
                      <View style={{ width: 28 }}>
                        <If when={last()}>{who(m())}</If>
                      </View>
                    </If>
                  </View>
                  <If when={last()}>
                    <RunLine
                      at={m().at}
                      via={isChat() ? m().via : undefined}
                      turns={runAt(i()).flatMap((x) => (turns().get(x.seq) ? [turns().get(x.seq)!] : []))}
                      mine={mine()}
                      inset={36}
                      onTurn={props.onTurn}
                    />
                  </If>
                  <Each of={asksAfter(i())} key={(a) => a.id}>
                    {(a) => (
                      <View style={{ paddingTop: 8, paddingLeft: 36, maxWidth: narrow() ? undefined : 560 }}>
                        <View style={{ paddingHorizontal: 16, borderRadius: token("radius"), backgroundColor: token("card"), borderWidth: 1, borderColor: a().decision.state === "open" ? token("wait-mark") : token("border") }}>
                          <LiveAsk desk={props.desk} ask={() => s().asks.find((x) => x.agent === a().agent && x.id === a().id) ?? a()} lead={leadAsk()?.id === a().id} compact />
                        </View>
                      </View>
                    )}
                  </Each>
                </View>
              );
            }}
          </Each>
        </If>
        <If when={busy()}>
          <Typing tone={tone()} />
        </If>
      </Scroll>
      <If when={isChat()} else={<ReadOnly stream={props.stream} agent={agent()} onChat={props.onChat} />}>
        <View class="gap-1 justify-center" style={{ minHeight: 64, paddingTop: 12, paddingBottom: 12 + under(), paddingHorizontal: padX(), borderTopWidth: 1, borderColor: token("border") }}>
          <If
            when={agent() && !agent()!.up}
            else={
              <View class="gap-2">
                <If when={picked().length}>
                  <View class="flex-row flex-wrap gap-2">
                    <Each of={picked()} key={(p) => p.key}>
                      {(p) => <FileChip name={p().name} note={p().state === "giving" ? "正在传" : p().state === "failed" ? "没传上" : undefined} failed={p().state === "failed"} onRemove={() => picked.set(picked().filter((x) => x.key !== p().key))} />}
                    </Each>
                  </View>
                </If>
                <View class="flex-row items-center gap-2">
                  <Button label="+" name="加文件" onPress={() => void pick()} />
                  <TextField grow placeholder={`跟${agent()?.name ?? "它"}说…`} label="消息" value={draft()} onChange={(v) => draft.set(v)} onSubmit={() => void send()} />
                  <Button label="发送" kind="primary" onPress={() => void send()} />
                </View>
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

/** One message: radius 12, the corner toward its author 4 on the last of a run. */
function Bubble(props: { m: Message; mine: boolean; tail: boolean; fill: string; line: boolean }) {
  const r = 12;
  return (
    <View
      class="gap-2"
      style={{
        paddingVertical: 8,
        paddingHorizontal: 12,
        backgroundColor: props.fill,
        borderWidth: 1,
        borderColor: props.line ? token("border") : "transparent",
        borderRadius: r,
        borderBottomLeftRadius: !props.mine && props.tail ? 4 : r,
        borderBottomRightRadius: props.mine && props.tail ? 4 : r,
      }}
    >
      <If when={props.m.text}>
        <Text style={{ ...type.body, color: token("foreground") }}>{props.m.text}</Text>
      </If>
      <Each of={props.m.files ?? []} key={(f) => f}>
        {(f) => <FileChip name={f()} />}
      </Each>
    </View>
  );
}

/** A file picked for the next message. */
type Picked = { key: number; name: string; state: "giving" | "given" | "failed"; /** Its id at the daemon once whole; null: it did not get there. */ done: Promise<string | null> };
let keys = 0;

/** A picked file to the agent's daemon, in pieces; its id there once whole, null when it did not get there. */
async function giveFile(desk: Desk, agent: string, f: PickedFile): Promise<string | null> {
  const all = await f.file!.arrayBuffer();
  let id: string | undefined;
  for (let from = 0; from < all.byteLength; ) {
    const bytes = all.slice(from, from + FILE_PIECE);
    const r = await desk.file(agent, { ...(id ? { id } : { name: f.name, type: f.type }), from, size: all.byteLength, bytes });
    if (!r.ok) return null;
    id = r.id;
    from += bytes.byteLength;
  }
  return id ?? null;
}

/** A file that came or went: its kind as a small tile (there is no file icon), and its name. Picked and not sent: how it is going, and the way to take it out. */
function FileChip(props: { name: string; note?: string; failed?: boolean; onRemove?: () => void }) {
  const ext = () => (props.name.includes(".") ? props.name.split(".").pop()!.toUpperCase().slice(0, 4) : "");
  return (
    <View class="flex-row items-center gap-2" style={{ padding: 6, paddingRight: 10, borderRadius: token("radius-row"), backgroundColor: token("card"), borderWidth: 1, borderColor: token("border") }}>
      <View class="items-center justify-center" style={{ width: 28, height: 32, borderRadius: 4, backgroundColor: token("muted") }}>
        <Text style={{ fontFamily: token("font-mono"), fontSize: 8, lineHeight: 10, fontWeight: "600", color: token("foreground-secondary") }}>{ext()}</Text>
      </View>
      <View style={{ flexShrink: 1 }}>
        <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{props.name}</Text>
        <If when={props.note}>
          <Text style={{ ...type.micro, color: props.failed ? token("destructive") : token("muted-foreground") }}>{props.note}</Text>
        </If>
      </View>
      <If when={props.onRemove}>
        <TextLink label="移除" name={`移除${props.name}`} onPress={props.onRemove} />
      </If>
    </View>
  );
}

/** Under a run: when, the messenger it came through (in your chat only: elsewhere the conversation says it), and each turn over it with the way there. */
function RunLine(props: { at: number; via?: string; turns: TurnView[]; mine: boolean; inset: number; onTurn?: (agent: string, id: string) => void }) {
  return (
    <View class="flex-row flex-wrap items-center gap-2" style={{ justifyContent: props.mine ? "flex-end" : "flex-start", paddingLeft: props.mine ? 0 : props.inset + 4, paddingRight: 4, paddingTop: 4 }}>
      <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{hm(props.at)}</Text>
      <If when={props.via}>
        <Text style={{ ...type.micro, color: token("muted-foreground") }}>{`从 ${bridgeName[props.via as BridgeKind] ?? props.via}`}</Text>
      </If>
      <Each of={props.turns} key={(t) => t.id}>
        {(t) => (
          <View class="flex-row items-center gap-1">
            <Glyph status={turnStatus(t())} size={10} />
            <TextLink inline label={handledWord(t())} onPress={() => props.onTurn?.(t().agent, t().id)} />
          </View>
        )}
      </Each>
    </View>
  );
}

/** Its turn is about this conversation: three dots beside its thinking face. */
function Typing(props: { tone: Tone }) {
  const dot = () => <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: token("muted-foreground") }} />;
  return (
    <View class="flex-row items-end gap-2" style={{ paddingTop: 10 }} accessibilityLabel="正在想怎么回">
      <Face tone={props.tone} mood="thinking" size={28} />
      <View class="flex-row items-center gap-1 animate-pulse" style={{ height: 36, paddingHorizontal: 14, borderRadius: 12, borderBottomLeftRadius: 4, backgroundColor: toneFill(props.tone) }}>
        {dot()}
        {dot()}
        {dot()}
      </View>
    </View>
  );
}

function DayPill(props: { text: string }) {
  return (
    <View class="items-center" style={{ paddingTop: 12, paddingBottom: 4 }}>
      <View style={{ paddingHorizontal: 10, paddingVertical: 2, borderRadius: token("radius-pill"), backgroundColor: token("muted") }}>
        <Text style={{ ...type.micro, color: token("muted-foreground") }}>{props.text}</Text>
      </View>
    </View>
  );
}

/** Not your chat: you read it here, and the way to the chat where you can talk. */
function ReadOnly(props: { stream: StreamView; agent?: AgentView; onChat?: () => void }) {
  const name = () => props.agent?.name ?? props.stream.agent;
  return (
    <View class="flex-row flex-wrap items-center justify-center gap-2" style={{ minHeight: 48, paddingVertical: 12, paddingHorizontal: padX(), borderTopWidth: 1, borderColor: token("border") }}>
      <Text style={{ ...type.caption, color: token("muted-foreground") }}>{props.stream.kind === "dm" || props.stream.kind === "group" ? `${name()}在这里替你说话，你在这里只看` : "你在这里只看"}</Text>
      <TextLink label={`去跟${name()}说`} onPress={props.onChat} />
    </View>
  );
}

/** Who a conversation is with, drawn as them: the agent's face for your chat, a person's mark, a group as its initial on a darker circle with people in a corner. */
function Counterpart(props: { stream: StreamView; agent?: AgentView; size: number }) {
  const z = () => props.size;
  const title = () => (props.stream.contact ?? props.stream.title ?? props.stream.id).split(" · ").pop()!;
  return (
    <If when={props.stream.kind !== "chat" && !props.stream.id.startsWith("memory:")} else={<Face tone={props.agent?.tone ?? "blue"} mood="idle" size={z()} />}>
      <If when={props.stream.kind === "group"} else={<Mark name={title()} size={z()} />}>
        <View style={{ width: z(), height: z() }}>
          <View class="items-center justify-center" style={{ width: z(), height: z(), borderRadius: z(), backgroundColor: token("accent") }}>
            <Text style={{ fontFamily: token("font-sans"), fontSize: z() * 0.42, lineHeight: z() * 0.5, fontWeight: "600", color: token("foreground-secondary") }}>{title().slice(0, 1)}</Text>
          </View>
          <View class="items-center justify-center" style={{ position: "absolute", right: -3, bottom: -3, width: 16, height: 16, borderRadius: 8, backgroundColor: token("card"), borderWidth: 1.5, borderColor: token("background") }}>
            <Icon name="contacts" size={9} color={token("foreground-secondary")} />
          </View>
        </View>
      </If>
    </If>
  );
}
