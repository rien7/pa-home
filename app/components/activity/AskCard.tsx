// Something waiting on you: which agent, what kind of ask, where it came from,
// when it expires, the question, and its answers as buttons. The first ask in a
// list leads (bold title, filled primary); a question can take free text.
//
// Once answered it collapses in place, so the list never jumps under your
// hand: what you chose, then what became of it. An answer is held for a few
// seconds before it is sent (a bar runs down, with 撤回); after that it is
// final, and a lasting grant is taken back with 收回 instead. Undoing reopens
// the card with a line saying so (and what you typed still in the field).
import { type Signal, signal, Text, token, View } from "nsh";

import { Face } from "../agent/Face";
import { Button } from "../base/Button";
import { TextField } from "../base/TextField";
import { Action } from "../base/Button";
import { Glyph } from "../status/Glyph";
import { Meter } from "../status/Meter";
import { num, type, type Status, type Tone, type Look } from "../theme";
import { CallLine } from "./CallLine";
import { Meta } from "../base/Words";

/** `typed`: an answer in the person's own words (the free field), its label the words in 「」. */
export type AskOption = { label: string; primary?: boolean; recommended?: boolean; stop?: boolean; typed?: boolean };

/** What became of an answer.
 * sending: held before it is sent, can be undone; running: the allowed call runs now;
 * done: finished (or, for a refusal, the agent was told); failed: allowed but it did not work;
 * expired: nobody answered in time; elsewhere: answered on another device or channel. */
export type AskAnswerState = "sending" | "running" | "done" | "failed" | "expired" | "elsewhere";

export type AskAnswer = {
  state: AskAnswerState;
  /** The option chosen, or the words typed. Empty when it expired. */
  choice: string;
  /** A refusal or a stop: drawn as held, not as done. */
  refused?: boolean;
  /** A grant that outlives this call (这一周都允许): offers 收回 once final. */
  lasting?: boolean;
  /** When it happened, or how long the hold has left (with `left`). */
  at?: string;
  /** Sending only: share of the hold left (0..1) and the seconds it stands for. */
  left?: number;
  seconds?: number;
  /** The result, why it failed, or where it was answered. */
  note?: string;
  /** Running only: the call doing the work. */
  call?: { tool: string; title: string; since?: string };
};

type Props = {
  tone: Tone;
  look?: Look;
  kind: string;
  where: string;
  expires?: string;
  title: string;
  detail?: string;
  options: AskOption[];
  free?: boolean;
  lead?: boolean;
  compact?: boolean;
  /** Shown above the answers of an open card: why it is open again. */
  note?: string;
  answer?: AskAnswer;
  onAnswer?: (option: AskOption, index: number) => void;
  onUndo?: () => void;
  onRevoke?: () => void;
  onRetry?: () => void;
};

const glyphOf = (a: AskAnswer): Status =>
  a.state === "sending" ? "planned" : a.state === "running" ? "live" : a.state === "failed" ? "failed" : a.state === "expired" ? "planned" : a.refused ? "held" : "done";

const headOf = (a: AskAnswer) =>
  a.state === "expired" ? "过期了，没有执行" : a.state === "elsewhere" ? `${a.choice}（在别处答了）` : a.state === "running" ? `${a.choice} · 正在执行` : a.choice;

function Answered(props: Props & { answer: AskAnswer }) {
  const a = () => props.answer;
  const quiet = () => a().state === "expired" || a().state === "elsewhere";
  const headColor = () => (a().state === "failed" ? token("destructive") : quiet() ? token("muted-foreground") : token("foreground"));
  return (
    <View class="gap-1" style={{ paddingVertical: 12 }} accessibilityLiveRegion="polite">
      <View class="flex-row items-center gap-2">
        <Face tone={props.tone} look={props.look} mood="idle" size={18} />
        <Glyph status={glyphOf(a())} size={10} />
        <Text style={{ ...type.caption, color: headColor(), fontWeight: "600", maxWidth: "55%", numberOfLines: 1 }}>{headOf(a())}</Text>
        <If when={props.where}>
          <Meta one>{props.where}</Meta>
        </If>
        <View class="flex-1" />
        <If when={a().at && a().state !== "sending"}>
          <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), numberOfLines: 1 }}>{a().at}</Text>
        </If>
      </View>
      <View style={{ paddingLeft: 26 }} class="gap-2">
        <Text style={{ ...type.body, color: token("muted-foreground"), numberOfLines: 1 }}>{props.title}</Text>
        <If when={a().state === "sending"}>
          <View class="flex-row items-center gap-3">
            <Meter value={a().left ?? 1} width={64} label={`${a().seconds ?? 0} 秒后发出`} />
            <Text class="flex-1" style={{ ...type.caption, ...num, color: token("muted-foreground"), numberOfLines: 1 }}>{`${a().seconds ?? 0} 秒后发出`}</Text>
            <Action tone="strong" label="撤回" onPress={props.onUndo} />
          </View>
        </If>
        <If when={a().state === "running" && a().call}>
          <CallLine tool={a().call!.tool} title={a().call!.title} since={a().call!.since} live />
        </If>
        <If when={a().note || (a().state === "done" && a().lasting) || a().state === "failed"}>
          <View class="flex-row items-center gap-3">
            <Text class="flex-1" style={{ ...type.caption, color: a().state === "failed" ? token("destructive") : token("muted-foreground") }}>
              {a().note ?? ""}
            </Text>
            <If when={a().state === "done" && a().lasting}>
              <Action label="收回" onPress={props.onRevoke} />
            </If>
            <If when={a().state === "failed"}>
              <Button small label="重试" onPress={props.onRetry} />
            </If>
          </View>
        </If>
      </View>
    </View>
  );
}

function Open(props: Props & { draft: Signal<string> }) {
  const send = () => {
    const t = props.draft().trim();
    if (t && props.onAnswer) props.onAnswer({ label: `「${t}」`, typed: true }, -1);
  };
  return (
    <View class="gap-2" style={{ paddingVertical: 12 }}>
      <View class="flex-row items-center gap-2">
        <Face tone={props.tone} look={props.look} mood="idle" size={18} />
        <Glyph status="waiting" size={10} />
        <Text style={{ ...type.caption, color: token("wait"), fontWeight: "600", maxWidth: "40%", numberOfLines: 1 }}>{props.kind}</Text>
        <If when={props.where}>
          <Meta one>{props.where}</Meta>
        </If>
        <View class="flex-1" />
        <If when={props.expires}>
          <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), maxWidth: "40%", numberOfLines: 1 }}>{`${props.expires} 过期`}</Text>
        </If>
      </View>
      <Text style={{ ...type.read, fontWeight: props.lead ? "600" : "400", color: token("foreground") }}>{props.title}</Text>
      <If when={!props.compact && props.detail}>
        <Text style={{ ...type.body, color: token("foreground-secondary") }}>{props.detail}</Text>
      </If>
      <If when={props.note}>
        <Text style={{ ...type.caption, color: token("foreground-secondary") }} accessibilityLiveRegion="polite">
          {props.note}
        </Text>
      </If>
      <View class="flex-row flex-wrap items-center gap-2 pt-1">
        <Each of={props.options}>
          {(o, i) => (
            <Button
              small
              label={o().recommended ? `${o().label} · 推荐` : o().label}
              kind={o().primary && props.lead ? "primary" : o().stop ? "danger" : "secondary"}
              onPress={props.onAnswer ? () => props.onAnswer!(o(), i()) : undefined}
            />
          )}
        </Each>
        <If when={props.free}>
          <View class="flex-row items-center gap-2" style={{ flexGrow: 1, flexBasis: 160, minWidth: 0 }}>
            <TextField small grow placeholder="其他想法…" label="用自己的话回答" value={props.draft()} onChange={(v) => props.draft.set(v)} onSubmit={send} />
            <If when={props.draft().trim()}>
              <Button small label="发送" onPress={send} />
            </If>
          </View>
        </If>
      </View>
    </View>
  );
}

export function AskCard(props: Props) {
  // The words typed survive an undo: the card reopens with them still there.
  const draft = signal("");
  return (
    <If when={props.answer} else={<Open {...props} draft={draft} />}>
      <Answered {...props} answer={props.answer!} />
    </If>
  );
}
