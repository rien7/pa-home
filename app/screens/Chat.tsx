// 对话: the conversations an agent is in, and one opened, as bubbles. The near
// side (right) is ours: you in your chat; your agent where it speaks for you.
// The agent's bubbles are in its own colour, yours white, other people's grey.
// A run (one author, within five minutes) reads as one: 2pt apart, one tail,
// one face, and one line under it with the time, the messenger it came
// through and how the agent's turn over it stands. An ask is answered under
// the message that asked. You talk to an agent in its chat; the others are
// read here; you can give it files with what you say, sent to the daemon as
// soon as they are picked and with the message once it goes.
//
// It moves as ChatGPT's and Claude's do: the messages sit in one reading column
// and scroll under a field that floats at the foot (glass where the system
// draws it); what you say shows at once, on its way, and what comes in rises
// into place. At the newest the thread follows what comes; scrolled up, it
// stays where it is and a round button leads back down, saying how many came.
// History is fetched when one opens and again whenever its latest entry
// changes. In a narrow window the list comes first and one opened takes its
// place; on a phone it is a screen of its own, whole, with the tab bar out of
// the way (`onOpen` leads to it, and `open` is then all this page shows).
import { Clipboard, createMotion, effect, keyboardFrame, Picker, type PickedFile, platform, safeArea, Scroll, type ScrollRef, signal, Text, token, View, type ViewRef } from "nsh";
import { Button as Press, ContextMenu, TextView } from "nsh/base";

import { Action, Arriving, Back, Button, Composer, Face, FileChip, glass, Glyph, Icon, ListRow, Mark, Meta, narrow, nativeGlass, num, padX, Page, phone, ring, toneFill, type, type Tone, type Look } from "../components";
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
  /** By the day of their latest message, newest first; those with none last, under no day. */
  const days = () => {
    const out: { day: string; of: StreamView[] }[] = [];
    for (const x of streams()) {
      const day = x.latest ? dayWord(x.latest.at, s().now) : "";
      const last = out[out.length - 1];
      if (last && last.day === day) last.of.push(x);
      else out.push({ day, of: [x] });
    }
    return out;
  };
  /** Its agent is answering in it now. */
  const answering = (x: StreamView) => !!agentOf(s(), x.agent)?.turn?.focus.includes(x.id);
  const rows = () => (
    <Each of={days()} key={(d) => d.day}>
      {(d) => (
        <View class="gap-1">
          <If when={d().day && days().length > 1}>
            <Text style={{ ...type.micro, color: token("muted-foreground"), paddingHorizontal: 8, paddingTop: 8 }}>{d().day}</Text>
          </If>
          <Each of={d().of} key={keyOf}>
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
                    <If
                      when={answering(x())}
                      else={<Text class="flex-1" style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{x().latest?.text ?? "还没有消息"}</Text>}
                    >
                      <Text class="flex-1" style={{ ...type.caption, color: token("live"), numberOfLines: 1 }}>正在回复…</Text>
                    </If>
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
        </View>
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
/** Further from the newest than this, the thread no longer follows what comes. */
const AWAY = 120;
/** How far a message's row reaches past the reading column on each side, for the highlight of the one led to. */
const GUTTER = 8;

type ThreadProps = { desk: Desk; stream: StreamView; /** The message to show first. */ at?: number; onTurn?: (agent: string, id: string) => void; onFix?: (runtime: string) => void; onChat?: () => void };

function Thread(props: ThreadProps) {
  const s = () => props.desk.snapshot() as Snapshot;
  const agent = () => agentOf(s(), props.stream.agent);
  const tone = (): Tone => agent()?.tone ?? "blue";
  const messages = signal<Message[]>([]);
  /** Said here and on its way: shown at once, until the history has it. */
  const sending = signal<Message[]>([]);
  const all = () => [...messages(), ...sending()];
  const draft = signal("");
  const failed = signal<string | null>(null);
  /** Scrolled up from the newest, and how many came since. */
  const away = signal(false);
  const fresh = signal(0);
  /** The height of what floats at the foot: the messages end above it. */
  const dock = signal(96);
  const log = signal<ScrollRef | undefined>(undefined);
  let target: ViewRef | undefined;
  /** The conversation shown, once its history came: until then nothing moves in. */
  let shown: string | null = null;
  let moving = false;
  /** Messages that were on their way: they take their place without rising again. */
  const calm = new Set<number>();
  const take = (key: string, m: Message[]) => {
    if (key !== keyOf(props.stream)) return;
    const first = shown !== key;
    if (first) {
      moving = false;
      sending.set([]);
      away.set(false);
      fresh.set(0);
    }
    const before = messages();
    const newest = before.length ? before[before.length - 1]!.seq : -1;
    // What was on its way is there now (or something newer is, so it never will be in these words).
    const left: Message[] = [];
    for (const p of sending()) {
      const there = m.find((x) => x.author === p.author && x.text === p.text && x.seq > newest && !calm.has(x.seq));
      if (there) calm.add(there.seq);
      else if (!m.some((x) => x.at > p.at && x.seq > newest)) left.push(p);
    }
    sending.set(left);
    const came = first ? 0 : m.filter((x) => x.seq > newest && !calm.has(x.seq)).length;
    messages.set(m);
    setTimeout(() => {
      if (first) {
        // The message led here comes first, once; then the newest.
        if (props.at !== undefined && target) target.reveal({ vertical: "center", animated: false });
        else log()?.scrollTo({ y: 1e6, animated: false });
        shown = key;
        moving = true;
      } else if (!away()) log()?.scrollTo({ y: 1e6, animated: true });
      else if (came) fresh.set(fresh() + came);
    }, 0);
  };
  // Fetch again when the stream or its latest entry changes.
  effect(() => {
    const st = props.stream;
    void st.latest?.at;
    const key = keyOf(st);
    void props.desk.history(st.agent, st.id, 80).then((m) => take(key, m));
  });
  const down = () => {
    fresh.set(0);
    log()?.scrollTo({ y: 1e6, animated: true });
  };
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
    const ms = all();
    return i > 0 && ms[i - 1]!.author === ms[i]!.author && ms[i]!.at - ms[i - 1]!.at < RUN && dayWord(ms[i - 1]!.at, s().now) === dayWord(ms[i]!.at, s().now);
  };
  const lastOfRun = (i: number) => i === all().length - 1 || !runOf(i + 1);
  const runAt = (i: number) => {
    let j = i;
    while (runOf(j)) j--;
    return all().slice(j, i + 1);
  };
  /** The asks of this conversation, each under the last message before it. */
  const asks = () => s().asks.filter((a) => a.agent === props.stream.agent && a.stream === props.stream.id && keptHere(a));
  const asksAfter = (i: number) => {
    const ms = messages();
    if (i >= ms.length) return [];
    return asks().filter((a) => a.seq > ms[i]!.seq && (i === ms.length - 1 || a.seq < ms[i + 1]!.seq));
  };
  const leadAsk = () => asks().find((a) => a.decision.state === "open");
  /** Files picked for the next message: each on its way to the daemon from the moment it is picked. */
  const picked = signal<Picked[]>([]);
  const give = (files: { name: string; type?: string; size?: number; file: File | null; tooLarge?: boolean }[]) => {
    const room = FILES_MAX - picked().length;
    if (files.length > room) failed.set(`一次最多 ${FILES_MAX} 个文件`);
    for (const f of files.slice(0, Math.max(room, 0))) {
      if (f.tooLarge || !f.file || f.file.size > FILE_MAX) {
        failed.set(`「${f.name}」太大了，最多 ${FILE_MAX >> 20} MB`);
        continue;
      }
      if (!f.file.size) {
        failed.set(`「${f.name}」是空的`);
        continue;
      }
      const key = ++keys;
      const done = giveFile(props.desk, props.stream.agent, f.name, f.type ?? f.file.type, f.file).then((id) => {
        picked.set(picked().map((p) => (p.key === key ? { ...p, state: id ? "given" : "failed" } : p)));
        return id;
      });
      picked.set([...picked(), { key, name: f.name, state: "giving", done }]);
    }
  };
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
    give(files.map((f) => ({ name: f.name, type: f.type, file: f.file ?? null, tooLarge: f.status === "tooLarge" })));
  };
  const send = async () => {
    const text = draft().trim();
    const going = picked();
    if (!text && !going.length) return;
    failed.set(null);
    if (going.some((p) => p.state === "failed")) return failed.set("有文件没传上：移除它，或重新选");
    draft.set("");
    picked.set([]);
    // Shown at once, on its way; the thread goes down to it.
    const said: Message = { seq: -++keys, at: Math.max(s().now, messages()[messages().length - 1]?.at ?? 0), author: s().owner.id, person: true, text, ...(going.length ? { files: going.map((p) => p.name) } : {}) };
    sending.set([...sending(), said]);
    away.set(false);
    fresh.set(0);
    setTimeout(() => log()?.scrollTo({ y: 1e6, animated: true }), 0);
    // What is still on its way is waited for; the words and the files stay when it does not go, to send again.
    const back = (why: string) => {
      sending.set(sending().filter((x) => x !== said));
      draft.set(text);
      picked.set([...going, ...picked()]);
      failed.set(why);
    };
    const ids = await Promise.all(going.map((p) => p.done));
    if (ids.some((id) => !id)) return back("有文件没传上：移除它，或重新选");
    const r = await props.desk.command({ kind: "text", agent: props.stream.agent, text, ...(ids.length ? { files: ids as string[] } : {}) });
    if (!r.ok) return back(`没送到：${refusalWord(r)}`);
    const key = keyOf(props.stream);
    void props.desk.history(props.stream.agent, props.stream.id, 80).then((m) => take(key, m));
  };
  // The agent is answering here only when its turn is about this conversation.
  const busy = () => !!agent()?.turn?.focus.includes(props.stream.id);
  const max = () => (narrow() ? "84%" : "76%");
  const nameOf = (m: Message) => (m.author === s().owner.id ? "你" : m.person ? m.author : theAgent(m) ? (agent()?.name ?? m.author) : m.author);
  /** The face or mark beside a run: ours shows only where the agent speaks for you. */
  const who = (m: Message) => (
    <If when={theAgent(m)} else={<Mark name={m.author === s().owner.id ? (s().owner.name ?? "你") : m.author} agent={!m.person} size={28} />}>
      <Face tone={tone()} look={agent()?.look} mood="idle" size={28} />
    </If>
  );
  /** Under the floating field the messages fade out; the system's glass on iOS has its own edge for that. */
  const fade = () => {
    if (nativeGlass()) return undefined;
    const bg = token("background").slice(0, 7);
    return `linear-gradient(to bottom, ${bg}00 0px, ${bg} 28px)`;
  };
  return (
    // On a phone the field rides on the keyboard and the messages above make room, instead of the whole screen being pushed up.
    <View class="flex-1" style={phone() ? { paddingBottom: "env(keyboard-inset-height)" } : undefined}>
      {/* On a phone the system's bar says whose it is. */}
      <If when={!phone()}>
        <View class="flex-row items-center gap-3" style={{ height: HEAD, paddingHorizontal: padX(), borderBottomWidth: 1, borderColor: token("border") }}>
          <Counterpart stream={props.stream} agent={agent()} size={32} />
          <View class="flex-1" style={{ minWidth: 0 }}>
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{streamLabel(props.stream)}</Text>
            <If when={busy()} else={<Meta one>{agent()?.name ?? props.stream.agent}</Meta>}>
              <Text style={{ ...type.caption, color: token("live"), numberOfLines: 1 }}>{`${agent()?.name ?? props.stream.agent} · 正在回复`}</Text>
            </If>
          </View>
        </View>
      </If>
      <View class="flex-1">
        <Scroll
          ref={(r: ScrollRef) => log.set(r)}
          testID="thread"
          class="flex-1"
          keyboardDismissMode="interactive"
          scrollEventThrottle={50}
          onScroll={(e) => {
            const off = e.contentSize.height - e.offset.y - e.size.height > AWAY;
            if (off !== away()) away.set(off);
            if (!off && fresh()) fresh.set(0);
          }}
          scrollbarInset={{ bottom: dock() }}
          contentStyle={{ paddingTop: 8, paddingBottom: dock() + 16, paddingHorizontal: padX() - GUTTER, alignItems: "center" }}
        >
          {/* A row's highlight reaches into the gutter, which is the column's own: what the thread holds is never wider than the screen, or it pans sideways on iOS. */}
          <View style={{ width: "100%", maxWidth: token("width-thread") + 2 * GUTTER, paddingHorizontal: GUTTER }}>
            <If when={all().length} else={<Hello stream={props.stream} agent={agent()} />}>
              <Each of={all()} key={(m) => m.seq}>
                {(m, i) => {
                  const mine = () => ours(m());
                  const first = () => !runOf(i());
                  const last = () => lastOfRun(i());
                  const going = () => m().seq < 0;
                  // Faces stand on the far side always, on the near side only for the agent speaking for you.
                  const face = () => !mine() || !isChat();
                  const named = () => first() && props.stream.kind === "group" && !mine();
                  const hover = signal(false);
                  const row = (
                    <View>
                      <If when={i() === 0 || dayWord(all()[i() - 1]!.at, s().now) !== dayWord(m().at, s().now)}>
                        <DayPill text={dayWord(m().at, s().now)} />
                      </If>
                      <View
                        ref={(r: ViewRef) => {
                          if (m().seq === props.at) target = r;
                        }}
                        class="flex-row items-end gap-2"
                        onMouseEnter={() => hover.set(true)}
                        onMouseLeave={() => hover.set(false)}
                        style={{
                          justifyContent: mine() ? "flex-end" : "flex-start",
                          marginTop: first() && i() ? 12 : 2,
                          marginHorizontal: -GUTTER,
                          padding: m().seq === props.at ? 8 : 0,
                          paddingHorizontal: GUTTER,
                          borderRadius: token("radius"),
                          backgroundColor: m().seq === props.at ? token("accent") : "transparent",
                        }}
                      >
                        <If when={!mine()}>
                          <View style={{ width: 28 }}>
                            <If when={last()}>{who(m())}</If>
                          </View>
                        </If>
                        <If when={mine() && hover() && m().text && !phone()}>
                          <Copy text={m().text} />
                        </If>
                        <View class="gap-1" style={{ maxWidth: max(), flexShrink: 1, alignItems: mine() ? "flex-end" : "flex-start" }}>
                          <If when={named()}>
                            <Text style={{ ...type.caption, color: token("muted-foreground"), paddingHorizontal: 4 }}>{nameOf(m())}</Text>
                          </If>
                          <Bubble m={m()} mine={mine()} tail={last()} going={going()} rich={!m().person} fill={theAgent(m()) ? toneFill(tone()) : mine() ? token("card") : token("muted")} line={!theAgent(m())} />
                        </View>
                        <If when={!mine() && hover() && m().text && !phone()}>
                          <Copy text={m().text} />
                        </If>
                        <If when={mine() && face()}>
                          <View style={{ width: 28 }}>
                            <If when={last()}>{who(m())}</If>
                          </View>
                        </If>
                      </View>
                      <If when={last()}>
                        <RunLine
                          at={m().at}
                          going={going()}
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
                  // What comes after the thread was shown rises into place; what was on its way is already there.
                  return moving && !calm.has(m().seq) ? <Arriving from={mine() ? "end" : "start"}>{row}</Arriving> : row;
                }}
              </Each>
            </If>
            <If when={busy()}>
              <Arriving from="start">
                <Typing tone={tone()} look={agent()?.look} />
              </Arriving>
            </If>
          </View>
        </Scroll>
        {/* The foot floats over the messages: the way down to the newest, then the field (or why there is none). */}
        <View
          onLayout={(e) => dock.set(e.bounds.size.height)}
          ios={{ scrollEdgeElement: log() ? { scrollView: log()!, edge: "bottom" } : undefined }}
          style={{ pointerEvents: "box-none", position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center", paddingTop: nativeGlass() ? 8 : 28, paddingBottom: 12 + under(), paddingHorizontal: padX(), backgroundImage: fade() }}
        >
          <If when={away()}>
            <View style={{ pointerEvents: "box-none", position: "absolute", top: -40, left: 0, right: 0, alignItems: "center" }}>
              <Arriving>
                <Press
                  accessibilityLabel={fresh() ? `${fresh()} 条新消息，到最新` : "到最新"}
                  onPress={down}
                  class="flex-row items-center justify-center gap-1"
                  style={{ height: 36, minWidth: 36, paddingHorizontal: fresh() ? 14 : 0, borderRadius: token("radius-pill"), ...glass(true) }}
                  activeStyle={{ opacity: 0.7 }}
                  focusVisibleStyle={ring()}
                >
                  <If when={fresh()}>
                    <Text style={{ ...type.caption, fontWeight: "500", color: token("foreground") }}>{`${fresh()} 条新消息`}</Text>
                  </If>
                  <Icon name="down" size={16} color={token("foreground")} />
                </Press>
              </Arriving>
            </View>
          </If>
          <View class="gap-2" style={{ width: "100%", maxWidth: token("width-thread") }}>
            <If when={isChat()} else={<ReadOnly stream={props.stream} agent={agent()} onChat={props.onChat} />}>
              <If
                when={agent() && !agent()!.up}
                else={
                  <Composer
                    placeholder={`跟${agent()?.name ?? "它"}说…`}
                    value={draft()}
                    files={picked().map((p) => ({ key: p.key, name: p.name, note: p.state === "giving" ? "正在传" : p.state === "failed" ? "没传上" : undefined, failed: p.state === "failed" }))}
                    onChange={(v) => draft.set(v)}
                    onSend={() => void send()}
                    onPick={() => void pick()}
                    onRemove={(key) => picked.set(picked().filter((x) => x.key !== key))}
                    onPaste={(files) => {
                      failed.set(null);
                      give(files.map((f) => ({ name: f.name || "粘贴的图片.png", type: f.type, file: f })));
                    }}
                  />
                }
              >
                <View class="flex-row items-center gap-2" accessibilityLiveRegion="polite" style={{ minHeight: 52, paddingVertical: 8, paddingHorizontal: 16, borderRadius: token("radius-composer"), ...glass() }}>
                  <Glyph status="held" size={10} />
                  <Text class="flex-1" style={{ ...type.body, color: token("foreground-secondary") }}>{`${statusOf(agent()!, s())}，现在收不到消息`}</Text>
                  <If when={fixWord(agent()!)}>{(label) => <Button label={label()} onPress={() => props.onFix?.(agent()!.runtime)} />}</If>
                </View>
              </If>
            </If>
            <Failed text={failed()} />
          </View>
        </View>
      </View>
    </View>
  );
}

/** Markdown an agent wrote: a list, emphasis, code, a heading, a link. Plain words stay plain text. */
const marked = (t: string) => /(^|\n)\s*([-*+] |\d+\. |#{1,6} |> |```)|\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)/.test(t);

/** One message: radius 12, the corner toward its author 4 on the last of a run. On its way, a little faded. An agent's markdown is drawn as such. Its words can be selected; on a phone a held finger offers 复制. */
function Bubble(props: { m: Message; mine: boolean; tail: boolean; fill: string; line: boolean; going?: boolean; rich?: boolean }) {
  const r = 12;
  const words = () => (
    <If when={props.rich && marked(props.m.text)} else={<Text style={{ ...type.body, color: token("foreground") }}>{props.m.text}</Text>}>
      <TextView
        markdown={props.m.text}
        selectable={!phone()}
        links="open"
        styles={{
          root: { ...type.body, color: token("foreground") },
          paragraph: { ...type.body, marginTop: 0, marginBottom: 0 },
          heading: { ...type.body, fontWeight: "600", marginTop: 0, marginBottom: 0 },
          list: { marginTop: 0, marginBottom: 0 },
          listItem: { ...type.body, marginTop: 0, marginBottom: 0, paddingVertical: 0 },
          code: { fontFamily: token("font-mono"), fontSize: type.caption.fontSize },
          codeBlock: { borderRadius: token("radius-row"), borderColor: token("border"), backgroundColor: token("card") },
        }}
      />
    </If>
  );
  const bubble = () => (
    <View
      class="gap-2"
      selectable={!phone()}
      style={{
        paddingVertical: 8,
        paddingHorizontal: 12,
        backgroundColor: props.fill,
        borderWidth: 1,
        borderColor: props.line ? token("border") : "transparent",
        borderRadius: r,
        borderBottomLeftRadius: !props.mine && props.tail ? 4 : r,
        borderBottomRightRadius: props.mine && props.tail ? 4 : r,
        opacity: props.going ? 0.7 : 1,
        transitionProperty: "opacity",
        transitionDuration: 200,
      }}
    >
      <If when={props.m.text}>{words()}</If>
      <If when={props.m.result}>
        <Result text={props.m.result!} />
      </If>
      <Each of={props.m.files ?? []} key={(f) => f}>
        {(f) => <FileChip name={f()} />}
      </Each>
    </View>
  );
  // The system's own menu on a held bubble, where there is one.
  return (
    <If when={(platform.os === "ios" || platform.os === "android") && props.m.text} else={bubble()}>
      <ContextMenu trigger={bubble()} items={[{ id: "copy", label: "复制", icon: "doc.on.doc" }]} onSelect={() => void Clipboard.writeText(props.m.text)} />
    </If>
  );
}

/** How much of a call's result is shown when it is opened: the rest is in the turn. */
const RESULT_MAX = 2000;

/** What a call the owner allowed came to, which the agent was told: closed, as it may be long and is not for reading. */
function Result(props: { text: string }) {
  const open = signal(false);
  return (
    <View class="gap-1" style={{ alignItems: "flex-start" }}>
      <Action label={open() ? "收起结果" : "结果"} edge="start" onPress={() => open.set(!open())} />
      <If when={open()}>
        <Text style={{ ...type.caption, fontFamily: token("font-mono"), color: token("muted-foreground") }}>
          {props.text.length > RESULT_MAX ? `${props.text.slice(0, RESULT_MAX - 1)}…` : props.text}
        </Text>
      </If>
    </View>
  );
}

/** Beside a bubble under the pointer: its words to the clipboard, then 已复制 for a moment. */
function Copy(props: { text: string }) {
  const done = signal(false);
  return (
    <View style={{ paddingBottom: 6 }}>
      <Action
        label={done() ? "已复制" : "复制"}
        name="复制这条"
        onPress={() => {
          void Clipboard.writeText(props.text);
          done.set(true);
          setTimeout(() => done.set(false), 1500);
        }}
      />
    </View>
  );
}

/** A file picked for the next message. */
type Picked = { key: number; name: string; state: "giving" | "given" | "failed"; /** Its id at the daemon once whole; null: it did not get there. */ done: Promise<string | null> };
let keys = 0;

/** A file to the agent's daemon, in pieces; its id there once whole, null when it did not get there. */
async function giveFile(desk: Desk, agent: string, name: string, type: string | undefined, file: File): Promise<string | null> {
  const all = await file.arrayBuffer();
  let id: string | undefined;
  for (let from = 0; from < all.byteLength; ) {
    const bytes = all.slice(from, from + FILE_PIECE);
    const r = await desk.file(agent, { ...(id ? { id } : { name, type }), from, size: all.byteLength, bytes });
    if (!r.ok) return null;
    id = r.id;
    from += bytes.byteLength;
  }
  return id ?? null;
}

/** Under a run: when (or that it is on its way), the messenger it came through (in your chat only: elsewhere the conversation says it), and each turn over it with the way there, as small as the time. */
function RunLine(props: { at: number; going?: boolean; via?: string; turns: TurnView[]; mine: boolean; inset: number; onTurn?: (agent: string, id: string) => void }) {
  return (
    <View class="flex-row flex-wrap items-center gap-2" style={{ justifyContent: props.mine ? "flex-end" : "flex-start", paddingLeft: props.mine ? 0 : props.inset + 4, paddingRight: 4, paddingTop: 4 }}>
      <If when={!props.going} else={<Text style={{ ...type.micro, color: token("muted-foreground") }}>正在送…</Text>}>
        <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{hm(props.at)}</Text>
      </If>
      <If when={props.via}>
        <Text style={{ ...type.micro, color: token("muted-foreground") }}>{`从 ${bridgeName[props.via as BridgeKind] ?? props.via}`}</Text>
      </If>
      <Each of={props.turns} key={(t) => t.id}>
        {(t) => (
          <Press
            accessibilityLabel={handledWord(t())}
            onPress={() => props.onTurn?.(t().agent, t().id)}
            hitSlop={phone() ? 12 : 4}
            class="flex-row items-center gap-1"
            style={{ height: 20, paddingHorizontal: 6, marginHorizontal: -2, borderRadius: token("radius-pill") }}
            hoverStyle={{ backgroundColor: token("muted") }}
            activeStyle={{ opacity: 0.7 }}
            focusVisibleStyle={ring()}
          >
            <Glyph status={turnStatus(t())} size={10} />
            <Text style={{ ...type.micro, fontWeight: "500", color: token("foreground-secondary") }}>{handledWord(t())}</Text>
            <Icon name="chevron" size={10} color={token("muted-foreground")} />
          </Press>
        )}
      </Each>
    </View>
  );
}

/** Its turn is about this conversation: three dots, one after another, beside its face. */
function Typing(props: { tone: Tone; look?: Look }) {
  const dot = (i: number) => {
    const m = createMotion();
    void m.play({ keyframes: { translateY: [0, -3, 0, 0], opacity: [0.5, 1, 0.5, 0.5] }, duration: 1200, iterations: "infinite" }, { delay: i * 160 });
    return <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: token("muted-foreground"), ...m.style }} />;
  };
  return (
    <View class="flex-row items-end gap-2" style={{ paddingTop: 12 }} accessibilityLabel="正在想怎么回">
      <Face tone={props.tone} look={props.look} mood="thinking" size={28} />
      <View class="flex-row items-center gap-1" style={{ height: 36, paddingHorizontal: 14, borderRadius: 12, borderBottomLeftRadius: 4, backgroundColor: toneFill(props.tone) }}>
        {dot(0)}
        {dot(1)}
        {dot(2)}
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

/** Nothing said yet: who it is with, large, in the middle, and what to do. */
function Hello(props: { stream: StreamView; agent?: AgentView }) {
  return (
    <View class="items-center gap-3" style={{ paddingTop: 96 }}>
      <Counterpart stream={props.stream} agent={props.agent} size={56} />
      <Text style={{ ...type.title, color: token("foreground") }}>{props.stream.id === "chat" ? `跟${props.agent?.name ?? "它"}说点什么` : "还没有消息"}</Text>
      <If when={props.stream.id === "chat"}>
        <Meta>{phone() ? "可以带上文件" : "回车发送，Shift + 回车换行，可以粘贴或加文件"}</Meta>
      </If>
    </View>
  );
}

/** Not your chat: you read it here, and the way to the chat where you can talk. */
function ReadOnly(props: { stream: StreamView; agent?: AgentView; onChat?: () => void }) {
  const name = () => props.agent?.name ?? props.stream.agent;
  return (
    <View class="flex-row flex-wrap items-center justify-center gap-2" style={{ minHeight: 52, alignContent: "center", paddingVertical: 8, paddingHorizontal: 16, borderRadius: token("radius-composer"), ...glass() }}>
      <Meta>{props.stream.kind === "dm" || props.stream.kind === "group" ? `${name()}在这里替你说话，你在这里只看` : "你在这里只看"}</Meta>
      <Action go label={`去跟${name()}说`} onPress={props.onChat} />
    </View>
  );
}

/** Who a conversation is with, drawn as them: the agent's face for your chat, a person's mark, a group as its initial on a darker circle with people in a corner. */
function Counterpart(props: { stream: StreamView; agent?: AgentView; size: number }) {
  const z = () => props.size;
  const title = () => (props.stream.contact ?? props.stream.title ?? props.stream.id).split(" · ").pop()!;
  return (
    <If when={props.stream.kind !== "chat" && !props.stream.id.startsWith("memory:")} else={<Face tone={props.agent?.tone ?? "blue"} look={props.agent?.look} mood="idle" size={z()} />}>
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
