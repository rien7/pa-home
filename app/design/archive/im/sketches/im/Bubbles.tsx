// 对话 drawn as bubbles. Three looks share one layout rule:
// - the near side (right) is "us": you in your chat; your agent where it speaks for you;
// - bubbles in a run (same author, within 5 minutes) sit 2pt apart, only the
//   last keeps the small corner that points at its author, and the face or
//   mark stands once, beside that last bubble;
// - what is said about a run (time, from which messenger, the turn) is one
//   line under it, never beside each bubble.
import { Text, token, View } from "nsh";

import { AskCard, Back, Button, Face, Glyph, ListRow, Mark, narrow, num, padX, TextField, TextLink, type, toneFill, type Status } from "../../../../../components";
import type { BridgeKind, Snapshot } from "../../../../../../protocol/src/index.ts";
import { usual } from "../../../../../data/fixture";
import { askKindWord, askWhere, bridgeName, cardOptions, hm } from "../../../../../data/words";
import type { Said } from "./data";

/** ink: you in ink, the other side on paper. tone: the agent in its own colour. tight: no faces in a two-person chat, the time inside the bubble. */
export type Look = "ink" | "tone" | "tight";
export type Kind = "chat" | "dm" | "group";

const s = usual as Snapshot;
const OWNER = s.owner.id;

/** The turn over a message, as the sketch shows it (the app has it from turnOf). */
const turns: Record<number, { status: Status; word: string }> = {
  31: { status: "done", word: "做了 2 分钟" },
  37: { status: "done", word: "做了 8 秒" },
  40: { status: "waiting", word: "等你批准" },
  51: { status: "done", word: "做了 41 秒" },
  11: { status: "done", word: "做了 12 秒" },
  23: { status: "done", word: "做了 20 秒" },
};

const ours = (kind: Kind, m: Said) => (kind === "chat" ? m.author === OWNER : !m.person && m.author === "work");
// One that did not go ends its run, so its line is never hidden.
const runOf = (ms: Said[], i: number) => i > 0 && ms[i - 1]!.author === ms[i]!.author && ms[i]!.at - ms[i - 1]!.at < 5 * 60_000 && ms[i - 1]!.sending !== "failed";
/** The messages of the run ending at i. */
const runAt = (ms: Said[], i: number) => {
  let j = i;
  while (runOf(ms, j)) j--;
  return ms.slice(j, i + 1);
};
const lastOfRun = (ms: Said[], i: number) => i === ms.length - 1 || !runOf(ms, i + 1);

type Props = {
  look: Look;
  kind: Kind;
  messages: Said[];
  title: string;
  /** Who is in it, under the title. */
  sub: string;
  /** The open ask under the message it belongs to. */
  ask?: number;
  /** Its turn is about this conversation: the typing bubble. */
  busy?: boolean;
  /** You can write here (your chat), or only read (someone else's). */
  write?: boolean;
  /** The day pill above the first message. */
  day?: string;
  draft?: string;
  /** A phone: the way back above. */
  back?: boolean;
};

export function Thread(p: Props) {
  const max = () => (narrow() ? "84%" : "68%");
  const twoOfUs = () => p.kind !== "group";
  const faces = () => !(p.look === "tight" && twoOfUs());
  return (
    <View class="flex-1" style={{ backgroundColor: token("background") }}>
      <If when={p.back}>
        <Back label="对话" />
      </If>
      <Head title={p.title} sub={p.sub} busy={p.busy} kind={p.kind} />
      <View class="flex-1" style={{ paddingHorizontal: padX(), paddingTop: 8, paddingBottom: 16 }}>
        <If when={p.messages.length} else={<Empty write={p.write} />}>
          <DayPill text={p.day ?? "今天"} />
          <Each of={p.messages} key={(m) => m.seq}>
            {(m, i) => {
              const mine = () => ours(p.kind, m());
              const first = () => !runOf(p.messages, i());
              const last = () => lastOfRun(p.messages, i());
              return (
                <View style={{ paddingTop: first() && i() ? 12 : 2 }}>
                  <View class="flex-row items-end gap-2" style={{ justifyContent: mine() ? "flex-end" : "flex-start" }}>
                    <If when={!mine() && faces()}>
                      <View style={{ width: 28 }}>
                        <If when={last()}>
                          <Who m={m()} />
                        </If>
                      </View>
                    </If>
                    <View class="gap-1" style={{ maxWidth: max(), alignItems: mine() ? "flex-end" : "flex-start", flexShrink: 1 }}>
                      <If when={first() && p.kind === "group" && !mine() && p.look !== "tight"}>
                        <Text style={{ ...type.caption, color: token("muted-foreground"), paddingHorizontal: 4 }}>{nameOf(m())}</Text>
                      </If>
                      <Bubble look={p.look} kind={p.kind} m={m()} mine={mine()} last={last()} tail={last()} name={first() && p.kind === "group" && !mine() && p.look === "tight" ? nameOf(m()) : undefined} />
                    </View>
                    <If when={mine() && faces() && p.kind !== "chat"}>
                      <View style={{ width: 28 }}>
                        <If when={last()}>
                          <Who m={m()} />
                        </If>
                      </View>
                    </If>
                  </View>
                  <If when={last() && (p.look !== "tight" || runAt(p.messages, i()).some((x) => turns[x.seq]) || m().sending === "failed")}>
                    <Meta look={p.look} kind={p.kind} m={m()} run={runAt(p.messages, i())} mine={mine()} indent={!mine() && faces() ? 36 : 0} right={mine() && faces() && p.kind !== "chat" ? 36 : 0} />
                  </If>
                  <If when={p.ask === m().seq}>
                    <View style={{ paddingTop: 8, paddingLeft: faces() ? 36 : 0, maxWidth: narrow() ? "100%" : 520 }}>
                      <InlineAsk />
                    </View>
                  </If>
                </View>
              );
            }}
          </Each>
          <If when={p.busy}>
            <Typing faces={faces()} />
          </If>
        </If>
      </View>
      <If when={p.write} else={<ReadOnly kind={p.kind} />}>
        <Composer draft={p.draft} />
      </If>
    </View>
  );
}

const nameOf = (m: Said) => (m.author === OWNER ? "你" : m.person ? m.author : m.author === "work" ? "工作 PA" : m.author);

function Who(props: { m: Said }) {
  return (
    <If when={!props.m.person && props.m.author === "work"} else={<Mark name={props.m.author === OWNER ? (s.owner.name ?? "你") : props.m.author} agent={!props.m.person} size={28} />}>
      <Face tone="blue" mood="idle" size={28} />
    </If>
  );
}

function colours(look: Look, kind: Kind, m: Said, mine: boolean) {
  const agent = !m.person && m.author === "work";
  if (look === "tone") {
    if (agent) return { bg: toneFill("blue"), fg: token("foreground"), line: "transparent" };
    if (mine) return { bg: token("card"), fg: token("foreground"), line: token("border") };
    return { bg: token("muted"), fg: token("foreground"), line: "transparent" };
  }
  if (mine) return { bg: token("primary"), fg: token("primary-foreground"), line: "transparent" };
  return { bg: token("card"), fg: token("foreground"), line: token("border") };
}

function Bubble(props: { look: Look; kind: Kind; m: Said; mine: boolean; tail: boolean; last: boolean; name?: string }) {
  const c = () => colours(props.look, props.kind, props.m, props.mine);
  const r = 12;
  const small = 4;
  const inside = () => props.look === "tight";
  const faint = () => (props.mine && props.look !== "tone" ? token("primary-foreground") : token("muted-foreground"));
  return (
    <View
      class="gap-2"
      style={{
        paddingVertical: 8,
        paddingHorizontal: 12,
        backgroundColor: c().bg,
        borderWidth: 1,
        borderColor: c().line,
        borderRadius: r,
        borderBottomLeftRadius: !props.mine && props.tail ? small : r,
        borderBottomRightRadius: props.mine && props.tail ? small : r,
        opacity: props.m.sending === "sending" ? 0.6 : 1,
      }}
    >
      <If when={props.name}>
        <Text style={{ ...type.caption, fontWeight: "600", color: token("agent-blue-face") }}>{props.name}</Text>
      </If>
      <If when={props.m.text}>
        <Text style={{ ...type.body, color: c().fg }}>{props.m.text}</Text>
      </If>
      <Each of={props.m.files ?? []} key={(f) => f}>
        {(f) => <FileChip name={f()} mine={props.mine && props.look !== "tone"} />}
      </Each>
      <If when={inside()}>
        <View class="flex-row items-center gap-1" style={{ alignSelf: "flex-end", marginTop: -4, opacity: 0.75 }}>
          <If when={props.m.via && props.kind === "chat"}>
            <Text style={{ ...type.micro, color: faint() }}>{bridgeName[props.m.via as BridgeKind] ?? props.m.via}</Text>
          </If>
          <Text style={{ ...type.micro, ...num, color: faint() }}>{props.m.sending === "sending" ? "发送中" : hm(props.m.at)}</Text>
        </View>
      </If>
    </View>
  );
}

/** A file: its kind as a small tile, and its name. */
function FileChip(props: { name: string; mine: boolean }) {
  const ext = () => (props.name.split(".").pop() ?? "").toUpperCase().slice(0, 4);
  return (
    <View class="flex-row items-center gap-2" style={{ padding: 6, paddingRight: 10, borderRadius: token("radius-row"), backgroundColor: props.mine ? token("card") : token("muted") }}>
      <View class="items-center justify-center" style={{ width: 28, height: 32, borderRadius: 4, backgroundColor: token("card"), borderWidth: 1, borderColor: token("border") }}>
        <Text style={{ fontFamily: token("font-mono"), fontSize: 8, lineHeight: 10, fontWeight: "600", color: token("foreground-secondary") }}>{ext()}</Text>
      </View>
      <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground"), numberOfLines: 1, flexShrink: 1 }}>{props.name}</Text>
    </View>
  );
}

/** Under a run: when, from where, and the turn with the way to it. A message that did not go says so here. */
function Meta(props: { look: Look; kind: Kind; m: Said; run: Said[]; mine: boolean; indent: number; right: number }) {
  // The turn over any message of the run; the messenger only where it is not the conversation's own.
  const t = () => props.run.map((x) => turns[x.seq]).find(Boolean);
  const via = () => (props.kind === "chat" ? props.m.via : undefined);
  return (
    <View class="flex-row items-center gap-2" style={{ justifyContent: props.mine ? "flex-end" : "flex-start", paddingLeft: props.indent + 4, paddingRight: props.right + 4, paddingTop: 4 }}>
      <If when={props.m.sending === "failed"}>
        <Glyph status="failed" size={10} />
        <Text style={{ ...type.micro, color: token("destructive") }}>没送到</Text>
        <TextLink label="重发" />
      </If>
      <If when={props.look !== "tight" && props.m.sending !== "failed"}>
        <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{`${props.m.sending === "sending" ? "发送中" : hm(props.m.at)}${via() ? ` · 从${bridgeName[via() as BridgeKind] ?? via()}` : ""}`}</Text>
      </If>
      <If when={t()}>
        {(x) => (
          <View class="flex-row items-center gap-1">
            <Glyph status={x().status} size={10} />
            <TextLink label={x().word} />
          </View>
        )}
      </If>
    </View>
  );
}

/** The ask, answered where it was asked: the real card, from the fixture's k1. */
function InlineAsk() {
  const a = s.asks.find((x) => x.id === "k1")!;
  return (
    <View style={{ padding: 4, paddingHorizontal: 16, borderRadius: token("radius"), backgroundColor: token("card"), borderWidth: 1, borderColor: token("wait-mark") }}>
      <AskCard tone="blue" kind={askKindWord[a.kind]} where={askWhere(a, s)} title={a.title} options={cardOptions(a)} lead compact />
    </View>
  );
}

function Typing(props: { faces: boolean }) {
  return (
    <View class="flex-row items-end gap-2" style={{ paddingTop: 12 }} accessibilityLabel="正在想怎么回">
      <If when={props.faces}>
        <Face tone="blue" mood="thinking" size={28} />
      </If>
      <View class="flex-row items-center gap-1 animate-pulse" style={{ height: 36, paddingHorizontal: 14, borderRadius: 12, borderBottomLeftRadius: 4, backgroundColor: token("card"), borderWidth: 1, borderColor: token("border") }}>
        <Dot />
        <Dot />
        <Dot />
      </View>
    </View>
  );
}

const Dot = () => <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: token("muted-foreground") }} />;

function DayPill(props: { text: string }) {
  return (
    <View class="items-center" style={{ paddingVertical: 8 }}>
      <Text style={{ ...type.micro, color: token("muted-foreground"), backgroundColor: token("muted"), borderRadius: token("radius-pill"), paddingHorizontal: 10, paddingVertical: 2 }}>{props.text}</Text>
    </View>
  );
}

function Head(props: { title: string; sub: string; busy?: boolean; kind: Kind }) {
  return (
    <View class="flex-row items-center gap-3" style={{ height: 64, paddingHorizontal: padX(), borderBottomWidth: 1, borderColor: token("border") }}>
      <Counterpart kind={props.kind} size={32} />
      <View class="flex-1" style={{ minWidth: 0 }}>
        <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{props.title}</Text>
        <Text style={{ ...type.caption, color: props.busy ? token("foreground-secondary") : token("muted-foreground"), numberOfLines: 1 }}>{props.busy ? "正在回复…" : props.sub}</Text>
      </View>
    </View>
  );
}

/** Who a conversation is with, drawn as them: the agent's face for your chat, a person's mark with the messenger in a corner, a group as two marks. */
export function Counterpart(props: { kind: Kind; size: number; name?: string }) {
  const z = props.size;
  return (
    <View style={{ width: z, height: z }}>
      <If when={props.kind === "chat"}>
        <Face tone={props.name === "生活 PA" ? "green" : "blue"} mood="idle" size={z} />
      </If>
      <If when={props.kind === "dm"}>
        <Mark name={props.name ?? "Ann"} size={z} />
      </If>
      <If when={props.kind === "group"}>
        <Group name={props.name ?? "设"} size={z} people={5} />
      </If>
    </View>
  );
}

/** A group: its initial in a circle a shade darker than a person's, and how many are in it in a corner. */
function Group(props: { name: string; size: number; people: number }) {
  const z = () => props.size;
  return (
    <View>
      <View class="items-center justify-center" style={{ width: z(), height: z(), borderRadius: z(), backgroundColor: token("accent") }}>
        <Text style={{ fontFamily: token("font-sans"), fontSize: z() * 0.42, lineHeight: z() * 0.5, fontWeight: "600", color: token("foreground-secondary") }}>{props.name.slice(0, 1)}</Text>
      </View>
      <View class="items-center justify-center" style={{ position: "absolute", right: -3, bottom: -3, minWidth: 16, height: 16, paddingHorizontal: 3, borderRadius: 8, backgroundColor: token("card"), borderWidth: 1.5, borderColor: token("background") }}>
        <Text style={{ fontFamily: token("font-mono"), fontSize: 9, lineHeight: 11, fontWeight: "600", color: token("foreground-secondary") }}>{props.people}</Text>
      </View>
    </View>
  );
}

function Composer(props: { draft?: string }) {
  return (
    <View class="flex-row items-end gap-2" style={{ paddingVertical: 12, paddingHorizontal: padX(), borderTopWidth: 1, borderColor: token("border") }}>
      <Button label="+" name="加文件" />
      <TextField grow lines={1} placeholder="跟工作 PA 说…" label="消息" value={props.draft} />
      <Button label="发送" kind="primary" />
    </View>
  );
}

function ReadOnly(props: { kind: Kind }) {
  return (
    <View class="flex-row items-center justify-center gap-2" style={{ paddingVertical: 14, paddingHorizontal: padX(), borderTopWidth: 1, borderColor: token("border") }}>
      <Text style={{ ...type.caption, color: token("muted-foreground") }}>{props.kind === "group" ? "工作 PA 替你在群里说话，这里只看" : "工作 PA 替你在回 Ann，这里只看"}</Text>
      <TextLink label="去跟工作 PA 说" />
    </View>
  );
}

function Empty(props: { write?: boolean }) {
  return (
    <View class="flex-1 items-center justify-center gap-3">
      <Face tone="blue" mood="idle" size={48} />
      <Text style={{ ...type.body, color: token("foreground-secondary") }}>{props.write ? "还没说过话。说点什么，它就开始做" : "还没有消息"}</Text>
    </View>
  );
}

// The list, by who each conversation is with.

export type Row = { key: string; kind: Kind; name: string; via?: string; last: string; at: string; unread?: number; waiting?: boolean; picked?: boolean; busy?: boolean };

export const rows: Row[] = [
  { key: "chat", kind: "chat", name: "和你的对话", last: "第 52 周周报写好了，发到团队频道前要你点头", at: "14:02", waiting: true, picked: true },
  { key: "ann", kind: "dm", name: "Ann", via: "飞书", last: "报价表今天能给吗？", at: "14:19", unread: 1 },
  { key: "review", kind: "group", name: "设计评审", via: "飞书群", last: "Ann：纪要收到了", at: "10:20" },
];

export function List(props: { rows: Row[]; pick?: string }) {
  return (
    <View style={narrow() ? { flex: 1, backgroundColor: token("background") } : { width: token("width-list"), borderRightWidth: 1, borderColor: token("border") }}>
      <View class="flex-row items-center" style={{ height: 64, paddingHorizontal: 20, borderBottomWidth: 1, borderColor: token("border") }}>
        <Text style={{ ...type.title, color: token("foreground") }}>对话</Text>
      </View>
      <View class="gap-1" style={{ padding: 12 }}>
        <Each of={props.rows} key={(r) => r.key}>
          {(r) => (
            <ListRow selected={!narrow() && (props.pick ? props.pick === r().key : r().picked)}>
              <Counterpart kind={r().kind} size={36} name={r().name === "设计评审" ? "设" : r().name} />
              <View class="flex-1" style={{ minWidth: 0 }}>
                <View class="flex-row items-center gap-2">
                  <Text class="flex-1" style={{ ...type.body, color: token("foreground"), fontWeight: "600", numberOfLines: 1 }}>{r().name}</Text>
                  <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{r().at}</Text>
                </View>
                <View class="flex-row items-center gap-2">
                  <If when={r().waiting}>
                    <Glyph status="waiting" size={10} />
                  </If>
                  <Text class="flex-1" style={{ ...type.caption, color: r().waiting ? token("wait") : token("muted-foreground"), numberOfLines: 1 }}>{`${r().via ? `${r().via} · ` : ""}${r().last}`}</Text>
                  <If when={r().unread}>
                    <View class="items-center justify-center" style={{ minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: token("radius-pill"), backgroundColor: token("wait") }}>
                      <Text style={{ ...type.micro, ...num, fontWeight: "600", color: token("primary-foreground") }}>{r().unread}</Text>
                    </View>
                  </If>
                </View>
              </View>
            </ListRow>
          )}
        </Each>
      </View>
    </View>
  );
}

/** List and thread side by side, the two heads one line. */
export function Desk(props: Props & { pick?: string }) {
  return (
    <View class="flex-1 flex-row" style={{ backgroundColor: token("background") }}>
      <List rows={rows} pick={props.pick} />
      <Thread {...props} />
    </View>
  );
}

