// 对话: the conversations an agent is in, and one opened, as bubbles. The near
// side (right) is ours: you in your chat; your agent where it speaks for you.
// The agent's bubbles are in its own colour, yours white, other people's grey.
// A run (one author, within five minutes) reads as one: 2pt apart, one tail,
// one face, and one line under it with the time (where the next is a while
// later; else under the pointer), the messenger it came through and how the
// agent's turn over it stands. What the system wrote is a line in the middle.
// An ask is answered under the message that asked. You talk to an agent in its chat; the others are
// read here; you can give it files with what you say, sent to the daemon as
// soon as they are picked and with the message once it goes.
//
// It moves as ChatGPT's and Claude's do: the messages sit in one reading column
// and scroll under a field that floats at the foot (glass where the system
// draws it); what you say shows at once, on its way, and what comes in rises
// into place. At the newest the thread follows what comes; scrolled up, it
// stays where it is and a round button leads back down, saying how many came.
// What did not go stays where it was said, to send again or to edit.
// History is fetched when one opens and again whenever its latest entry
// changes; scrolled to the top, the page before it. In a narrow window the list comes first and one opened takes its
// place; on a phone it is a screen of its own, whole, with the tab bar out of
// the way (`onOpen` leads to it, and `open` is then all this page shows).
import { Clipboard, createMotion, effect, keyboardFrame, Picker, type PickedFile, platform, safeArea, Scroll, type ScrollRef, signal, Text, token, untracked, View, type ViewRef } from "nsh";
import { Button as Press, ContextMenu, TextView } from "nsh/base";

import { Action, Actions, Arriving, Back, Button, Composer, Face, FileChip, glass, Glyph, Icon, ListRow, Mark, Meta, narrow, nativeGlass, num, padX, Page, phone, ring, toneFill, type, type Tone, type Look } from "../components";
import { type AgentView, type BridgeKind, FILE_MAX, FILE_PIECE, FILES_MAX, type Message, type Snapshot, type StreamView, type TurnView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, bridgeName, dayWord, fixWord, handledWord, hm, joined, refusalWord, statusOf, streamLabel, turnOf, turnStatus } from "../data/words";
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
                      <View class="items-center justify-center" style={{ minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: token("radius-pill"), backgroundColor: token("primary") }}>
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
/** Further from the next than this, a run says its time under it; nearer, under the pointer (on a phone, over a held bubble's menu). */
const APART = 15 * 60_000;
/** Further from the newest than this, the thread no longer follows what comes. */
const AWAY = 120;
/** Nearer the top than this, the messages before are fetched. */
const TOP = 240;
/** Messages asked for at a time: the newest, then each page before. */
const PAGE = 80;
/** How many pages back a message led to is looked for. */
const REACH = 10;
/** How far a message's row reaches past the reading column on each side, for the highlight of the one led to. */
const GUTTER = 8;

/** What the owner began to say in a conversation and has not sent: it stays there while another is open. */
const drafts = new Map<string, string>();

/** Said here: on its way, or it did not go and says why. */
type Said = Message & { failed?: string };

type ThreadProps = { desk: Desk; stream: StreamView; /** The message to show first. */ at?: number; onTurn?: (agent: string, id: string) => void; onFix?: (runtime: string) => void; onChat?: () => void };

function Thread(props: ThreadProps) {
  const s = () => props.desk.snapshot() as Snapshot;
  const agent = () => agentOf(s(), props.stream.agent);
  const name = () => agent()?.name ?? props.stream.agent;
  const tone = (): Tone => agent()?.tone ?? "blue";
  const messages = signal<Message[]>([]);
  /** Said here and not in the history yet: on its way, or it did not go. */
  const sending = signal<Said[]>([]);
  const all = (): Said[] => [...messages(), ...sending()];
  const draft = signal(drafts.get(keyOf(props.stream)) ?? "");
  const write = (v: string) => {
    drafts.set(keyOf(props.stream), v);
    draft.set(v);
  };
  const failed = signal<string | null>(null);
  /** Asks the field for the keyboard: a conversation opened, words put back in it. */
  const focus = signal(0);
  /** Scrolled up from the newest, and how many came since. */
  const away = signal(false);
  const fresh = signal(0);
  /** There may be messages before the first shown; they are being fetched. */
  const more = signal(true);
  const fetching = signal(false);
  /** The height of what floats at the foot: the messages end above it. */
  const dock = signal(96);
  const log = signal<ScrollRef | undefined>(undefined);
  let offset = 0;
  let column: ViewRef | undefined;
  let target: ViewRef | undefined;
  /** The conversation shown, once its history came: until then nothing moves in. */
  let shown: string | null = null;
  let moving = false;
  /** The newest message when it was shown: only what comes after rises into place, not what is fetched from before. */
  let newestShown = Infinity;
  /** Messages that were on their way: they take their place without rising again. */
  const calm = new Set<number>();
  /** What did not go, to send again or to put back in the field. */
  const unsent = new Map<number, { text: string; files: Picked[]; again: boolean }>();
  const older = async (keep: boolean) => {
    const first = messages()[0];
    if (!first || fetching() || !more()) return;
    const key = keyOf(props.stream);
    fetching.set(true);
    const h0 = keep ? (await column?.measure())?.bounds.size.height : undefined;
    const got = await props.desk.history(props.stream.agent, props.stream.id, PAGE, first.seq).catch(() => null);
    fetching.set(false);
    if (key !== keyOf(props.stream) || messages()[0] !== first || !got) return;
    const before = got.filter((x) => x.seq < first.seq);
    if (!before.length) return more.set(false);
    messages.set([...before, ...messages()]);
    // Where it was read stays in place as what came before is put above it.
    const h1 = h0 === undefined ? undefined : (await column?.measure())?.bounds.size.height;
    if (h0 !== undefined && h1 !== undefined) log()?.scrollTo({ y: offset + h1 - h0, animated: false });
  };
  /** The message led to, when it is further back than the newest: fetched to. */
  const reach = async () => {
    const at = props.at;
    for (let i = 0; i < REACH && at !== undefined && more() && !messages().some((x) => x.seq === at) && (messages()[0]?.seq ?? 0) > at; i++) await older(false);
  };
  const take = (key: string, m: Message[]) => {
    if (key !== keyOf(props.stream)) return;
    const first = shown !== key;
    if (first) {
      moving = false;
      sending.set([]);
      unsent.clear();
      away.set(false);
      fresh.set(0);
      more.set(true);
    }
    const before = first ? [] : messages();
    const newest = before.length ? before[before.length - 1]!.seq : -1;
    // What was on its way is there now (or something newer is, so it never will be in these words); what did not go stays.
    const left: Said[] = [];
    for (const p of sending()) {
      if (p.failed) {
        left.push(p);
        continue;
      }
      const there = m.find((x) => x.author === p.author && x.text === p.text && x.seq > newest && !calm.has(x.seq));
      if (there) calm.add(there.seq);
      else if (!m.some((x) => x.at > p.at && x.seq > newest)) left.push(p);
    }
    sending.set(left);
    const came = first ? 0 : m.filter((x) => x.seq > newest && !calm.has(x.seq)).length;
    // The newest again: what was fetched from before them stays.
    messages.set([...before.filter((x) => !m.length || x.seq < m[0]!.seq), ...m]);
    setTimeout(async () => {
      if (first) {
        await reach();
        if (key !== keyOf(props.stream)) return;
        // The message led here comes first, once; then the newest.
        if (props.at !== undefined && target) target.reveal({ vertical: "center", animated: false });
        else log()?.scrollTo({ y: 1e6, animated: false });
        shown = key;
        newestShown = messages()[messages().length - 1]?.seq ?? -1;
        moving = true;
        // A page not full may be all there is: asked once, the room kept above goes when nothing is before.
        if (messages().length < PAGE) void older(true);
      } else if (!away()) log()?.scrollTo({ y: 1e6, animated: true });
      else if (came) fresh.set(fresh() + came);
    }, 0);
  };
  // Fetch again when the stream or its latest entry changes.
  effect(() => {
    const st = props.stream;
    void st.latest?.at;
    const key = keyOf(st);
    void props.desk.history(st.agent, st.id, PAGE).then((m) => take(key, m));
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
  const theAgent = (m: Message) => !m.person && !m.system && m.author === props.stream.agent;
  const sameDay = (a: Message, b: Message) => dayWord(a.at, s().now) === dayWord(b.at, s().now);
  const runOf = (i: number) => {
    const ms = all();
    const [a, b] = [ms[i - 1], ms[i]!];
    return !!a && a.author === b.author && !a.system && !b.system && !a.failed && !b.failed && b.at - a.at < RUN && sameDay(a, b);
  };
  const lastOfRun = (i: number) => i === all().length - 1 || !runOf(i + 1);
  const runAt = (i: number) => {
    let j = i;
    while (runOf(j)) j--;
    return all().slice(j, i + 1);
  };
  /** Its time is said under it: the last, or the next is a while later. */
  const stamped = (i: number) => {
    const ms = all();
    const next = ms[i + 1];
    return !next || next.at - ms[i]!.at >= APART || !sameDay(ms[i]!, next);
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
  // Another conversation: its own words in the field, and nothing picked or failed for the one before (those files are at its agent's daemon).
  let was = keyOf(props.stream);
  effect(() => {
    const key = keyOf(props.stream);
    if (key === was) return;
    was = key;
    untracked(() => {
      draft.set(drafts.get(key) ?? "");
      picked.set([]);
      failed.set(null);
      focus.set(focus() + 1);
    });
  });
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
  /** To the agent: shown at once, on its way; when it does not go it stays where it is and says why. `again`: one that did not go. */
  const deliver = async (text: string, going: Picked[], again?: number) => {
    const to = props.stream.agent;
    const key = keyOf(props.stream);
    const seq = again ?? -++keys;
    if (again === undefined) {
      const said: Said = { seq, at: Math.max(s().now, messages()[messages().length - 1]?.at ?? 0), author: s().owner.id, person: true, text, ...(going.length ? { files: going.map((p) => p.name) } : {}) };
      sending.set([...sending(), said]);
    } else sending.set(sending().map((x) => (x.seq === seq ? { ...x, failed: undefined } : x)));
    away.set(false);
    fresh.set(0);
    setTimeout(() => log()?.scrollTo({ y: 1e6, animated: true }), 0);
    const fail = (why: string, again: boolean) => {
      if (key !== keyOf(props.stream)) return;
      unsent.set(seq, { text, files: going, again });
      sending.set(sending().map((x) => (x.seq === seq ? { ...x, failed: why } : x)));
    };
    // What is still on its way is waited for.
    const ids = await Promise.all(going.map((p) => p.done));
    if (ids.some((id) => !id)) return fail("有文件没传上", false);
    const r = await props.desk.command({ kind: "text", agent: to, text, ...(ids.length ? { files: ids as string[] } : {}) });
    if (!r.ok) return fail(`没送到：${refusalWord(r)}`, true);
    if (key !== keyOf(props.stream)) return;
    void props.desk.history(to, props.stream.id, PAGE).then((m) => take(key, m));
  };
  const send = () => {
    const text = draft().trim();
    const going = picked();
    if (!text && !going.length) return;
    failed.set(null);
    if (going.some((p) => p.state === "failed")) return failed.set("有文件没传上：移除它，或重新选");
    write("");
    picked.set([]);
    void deliver(text, going);
  };
  const retry = (m: Said) => {
    const u = unsent.get(m.seq);
    if (!u?.again) return;
    unsent.delete(m.seq);
    void deliver(u.text, u.files, m.seq);
  };
  /** Back in the field, to change and send again: before what is being written there now. */
  const edit = (m: Said) => {
    const u = unsent.get(m.seq);
    unsent.delete(m.seq);
    sending.set(sending().filter((x) => x.seq !== m.seq));
    if (!u) return;
    write([u.text, draft()].filter(Boolean).join("\n"));
    picked.set([...u.files.filter((f) => !picked().some((p) => p.key === f.key)), ...picked()]);
    focus.set(focus() + 1);
  };
  // The agent is answering here only when its turn is about this conversation.
  const busy = () => !!agent()?.turn?.focus.includes(props.stream.id);
  const max = () => (narrow() ? "84%" : "76%");
  const nameOf = (m: Message) => (m.author === s().owner.id ? "你" : m.person ? m.author : theAgent(m) ? name() : m.author);
  /** The face or mark beside a run: ours shows only where the agent speaks for you. */
  const who = (m: Message) => (
    <If when={theAgent(m)} else={<Mark name={m.author === s().owner.id ? (s().owner.name ?? "你") : m.author} agent={!m.person} size={28} />}>
      <Face tone={tone()} look={agent()?.look} mood="idle" size={28} />
    </If>
  );
  /** Under the floating field the messages fade out, and under the head on a desktop; the system's glass on iOS has its own edge for that. */
  const bg = () => token("background").slice(0, 7);
  const fade = () => (nativeGlass() ? undefined : `linear-gradient(to bottom, ${bg()}00 0px, ${bg()} 28px)`);
  return (
    // On a phone the field rides on the keyboard and the messages above make room, instead of the whole screen being pushed up.
    <View class="flex-1" style={phone() ? { paddingBottom: "env(keyboard-inset-height)" } : undefined}>
      {/* On a phone the system's bar says whose it is. Your chat is the agent; another is who it is with, and the agent in it. */}
      <If when={!phone()}>
        <View class="flex-row items-center gap-3" style={{ height: HEAD, paddingHorizontal: padX(), borderBottomWidth: 1, borderColor: token("border") }}>
          <Counterpart stream={props.stream} agent={agent()} size={32} />
          <View class="flex-1" style={{ minWidth: 0 }}>
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{isChat() ? name() : streamLabel(props.stream)}</Text>
            <If when={busy()} else={<If when={!isChat()}><Meta one>{name()}</Meta></If>}>
              <Text style={{ ...type.caption, color: token("live"), numberOfLines: 1 }}>{isChat() ? "正在回复" : `${name()} · 正在回复`}</Text>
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
            offset = e.offset.y;
            const off = e.contentSize.height - e.offset.y - e.size.height > AWAY;
            if (off !== away()) away.set(off);
            if (!off && fresh()) fresh.set(0);
            if (moving && e.offset.y < TOP) void older(true);
          }}
          scrollbarInset={{ bottom: dock() }}
          contentStyle={{ paddingTop: 8, paddingBottom: dock() + 16, paddingHorizontal: padX() - GUTTER, alignItems: "center" }}
        >
          {/* A row's highlight reaches into the gutter, which is the column's own: what the thread holds is never wider than the screen, or it pans sideways on iOS. */}
          <View ref={(r: ViewRef) => (column = r)} style={{ width: "100%", maxWidth: token("width-thread") + 2 * GUTTER, paddingHorizontal: GUTTER }}>
            {/* Room kept above while there may be more, so what is read does not jump as the line comes and goes. */}
            <If when={messages().length && more()}>
              <View class="items-center justify-center" style={{ height: 28 }}>
                <If when={fetching()}>
                  <Text style={{ ...type.micro, color: token("muted-foreground") }}>正在取更早的…</Text>
                </If>
              </View>
            </If>
            <If when={all().length} else={<Hello stream={props.stream} agent={agent()} />}>
              <Each of={all()} key={(m) => m.seq}>
                {(m, i) => {
                  const mine = () => ours(m());
                  const first = () => !runOf(i());
                  const last = () => lastOfRun(i());
                  const going = () => m().seq < 0 && !m().failed;
                  // Faces stand on the far side always, on the near side only for the agent speaking for you.
                  const face = () => !mine() || !isChat();
                  const named = () => first() && props.stream.kind === "group" && !mine();
                  const hover = signal(false);
                  const aside = () => (
                    <If when={hover() && !phone() && m().seq > 0}>
                      <Aside at={m().at} text={m().text} />
                    </If>
                  );
                  const bubbleRow = () => (
                    <View>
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
                        <If when={mine()}>{aside()}</If>
                        <View class="gap-1" style={{ maxWidth: max(), flexShrink: 1, alignItems: mine() ? "flex-end" : "flex-start" }}>
                          <If when={named()}>
                            <Text style={{ ...type.caption, color: token("muted-foreground"), paddingHorizontal: 4 }}>{nameOf(m())}</Text>
                          </If>
                          <Bubble m={m()} when={`${dayWord(m().at, s().now)} ${hm(m().at)}`} mine={mine()} tail={last()} going={going() || !!m().failed} rich={!m().person} fill={theAgent(m()) ? toneFill(tone()) : mine() ? token("card") : token("muted")} line={!theAgent(m())} />
                        </View>
                        <If when={!mine()}>{aside()}</If>
                        <If when={mine() && face()}>
                          <View style={{ width: 28 }}>
                            <If when={last()}>{who(m())}</If>
                          </View>
                        </If>
                      </View>
                      <If when={last()}>
                        <RunLine
                          at={stamped(i()) ? m().at : undefined}
                          going={going()}
                          failed={m().failed}
                          via={isChat() ? m().via : undefined}
                          turns={runAt(i()).flatMap((x) => (turns().get(x.seq) ? [turns().get(x.seq)!] : []))}
                          mine={mine()}
                          inset={36}
                          onTurn={props.onTurn}
                          onRetry={unsent.get(m().seq)?.again ? () => retry(m()) : undefined}
                          onEdit={() => edit(m())}
                        />
                      </If>
                    </View>
                  );
                  const row = (
                    <View>
                      <If when={i() === 0 || dayWord(all()[i() - 1]!.at, s().now) !== dayWord(m().at, s().now)}>
                        <DayPill text={dayWord(m().at, s().now)} />
                      </If>
                      <If when={m().system} else={bubbleRow()}>
                        <SystemLine m={m()} at={stamped(i()) ? m().at : undefined} />
                      </If>
                      <Each of={asksAfter(i())} key={(a) => a.id}>
                        {(a) => (
                          <View style={{ paddingTop: 8, paddingLeft: 36, maxWidth: narrow() ? undefined : 560 }}>
                            <View style={{ paddingHorizontal: 16, borderRadius: token("radius"), backgroundColor: token("card"), borderWidth: 1, borderColor: a().decision.state === "open" ? token("wait-mark") : token("border") }}>
                              <LiveAsk desk={props.desk} ask={() => s().asks.find((x) => x.agent === a().agent && x.id === a().id) ?? a()} lead={leadAsk()?.id === a().id} compact here />
                            </View>
                          </View>
                        )}
                      </Each>
                    </View>
                  );
                  // What comes after the thread was shown rises into place; what was on its way is already there, and what was fetched from before is simply put above.
                  return moving && (m().seq < 0 || m().seq > newestShown) && !calm.has(m().seq) ? <Arriving from={mine() ? "end" : "start"}>{row}</Arriving> : row;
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
        {/* Under the head on a desktop the messages fade in, as they fade out under the field. */}
        <If when={!phone() && !nativeGlass()}>
          <View style={{ pointerEvents: "none", position: "absolute", top: 0, left: 0, right: 0, height: 20, backgroundImage: `linear-gradient(to top, ${bg()}00 0px, ${bg()} 20px)` }} />
        </If>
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
                    placeholder={joined("跟", name(), "说…")}
                    value={draft()}
                    focus={focus()}
                    files={picked().map((p) => ({ key: p.key, name: p.name, note: p.state === "giving" ? "正在传" : p.state === "failed" ? "没传上" : undefined, failed: p.state === "failed" }))}
                    onChange={write}
                    onSend={send}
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

/** One message: radius 12, the corner toward its author 4 on the last of a run. On its way, a little faded. An agent's markdown is drawn as such. Its words can be selected; on a phone a held finger offers 复制, under when it was said. */
function Bubble(props: { m: Message; when: string; mine: boolean; tail: boolean; fill: string; line: boolean; going?: boolean; rich?: boolean }) {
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
      <ContextMenu trigger={bubble()} title={props.when} items={[{ id: "copy", label: "复制", icon: "doc.on.doc" }]} onSelect={() => void Clipboard.writeText(props.m.text)} />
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

/** Beside a bubble under the pointer: when it was said, and its words to the clipboard, then 已复制 for a moment. */
function Aside(props: { at: number; text: string }) {
  const done = signal(false);
  return (
    <View class="flex-row items-center gap-1" style={{ paddingBottom: 6 }}>
      <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{hm(props.at)}</Text>
      <If when={props.text}>
        <Action
          label={done() ? "已复制" : "复制"}
          name="复制这条"
          onPress={() => {
            void Clipboard.writeText(props.text);
            done.set(true);
            setTimeout(() => done.set(false), 1500);
          }}
        />
      </If>
    </View>
  );
}

/** What the system wrote into the conversation (a held call that ran): a line of its own in the middle, not anyone's bubble, with what the call came to behind 结果. */
function SystemLine(props: { m: Message; at?: number }) {
  const open = signal(false);
  return (
    <View class="items-center gap-1" style={{ paddingTop: 12, paddingHorizontal: 36 }}>
      <View class="flex-row flex-wrap items-center justify-center gap-2">
        <If when={props.at !== undefined}>
          <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{hm(props.at ?? 0)}</Text>
        </If>
        <Text style={{ ...type.caption, color: token("muted-foreground"), textAlign: "center" }}>{props.m.text}</Text>
        <If when={props.m.result}>
          <Action label={open() ? "收起结果" : "结果"} onPress={() => open.set(!open())} />
        </If>
      </View>
      <If when={open() && props.m.result}>
        <View selectable={!phone()} style={{ alignSelf: "stretch", padding: 12, borderRadius: token("radius-row"), backgroundColor: token("muted") }}>
          <Text style={{ ...type.caption, fontFamily: token("font-mono"), color: token("muted-foreground") }}>
            {props.m.result!.length > RESULT_MAX ? `${props.m.result!.slice(0, RESULT_MAX - 1)}…` : props.m.result!}
          </Text>
        </View>
      </If>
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

/** Under a run: when (where it is a while before the next), that it is on its way or did not go (with 重发 and 编辑), the messenger it came through (in your chat only: elsewhere the conversation says it), and each turn over it with the way there, as small as the time. Nothing to say, no line. */
function RunLine(props: { at?: number; going?: boolean; failed?: string; via?: string; turns: TurnView[]; mine: boolean; inset: number; onTurn?: (agent: string, id: string) => void; onRetry?: () => void; onEdit?: () => void }) {
  return (
    <If when={props.at !== undefined || props.going || props.failed || props.via || props.turns.length}>
      <View class="flex-row flex-wrap items-center gap-2" style={{ justifyContent: props.mine ? "flex-end" : "flex-start", paddingLeft: props.mine ? 0 : props.inset + 4, paddingRight: 4, paddingTop: 4 }}>
        <If when={props.failed}>
          <Text style={{ ...type.micro, color: token("destructive") }} accessibilityLiveRegion="polite">{props.failed}</Text>
          <Actions>
            <If when={props.onRetry}>
              <Action label="重发" onPress={props.onRetry} />
            </If>
            <Action label="编辑" onPress={props.onEdit} />
          </Actions>
        </If>
        <If when={props.going}>
          <Text style={{ ...type.micro, color: token("muted-foreground") }}>正在送…</Text>
        </If>
        <If when={!props.going && !props.failed && props.at !== undefined}>
          <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{hm(props.at ?? 0)}</Text>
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
    </If>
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
      <Text style={{ ...type.title, color: token("foreground") }}>{props.stream.id === "chat" ? joined("跟", props.agent?.name ?? "它", "说点什么") : "还没有消息"}</Text>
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
      <Meta>{props.stream.kind === "dm" || props.stream.kind === "group" ? joined(name(), "在这里替你说话，你在这里只看") : "你在这里只看"}</Meta>
      <Action go label={joined("去跟", name(), "说")} onPress={props.onChat} />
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
