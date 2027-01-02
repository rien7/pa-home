// What you say to an agent, in the manner of ChatGPT's and Claude's field: one
// surface floating over the messages, glass where the system draws it. The
// words grow it up to a few lines, then scroll inside it; the files picked wait
// on it above the words. On a desktop Return sends and Shift+Return breaks the
// line; on a phone Return breaks the line and the round button sends. Wide, the
// words take the whole width and +, send sit under them; on a phone + is a
// round glass button of its own beside a capsule that ends in send. What the
// words are about (a message quoted from elsewhere) waits above them with the
// files, and can be taken off.
import { createMotion, effect, type InputRef, type PasteEvent, signal, Text, token, View } from "nsh";
import { Button as Press, Input } from "nsh/base";

import { FILE_MAX } from "../../../protocol/src/index.ts";
import { glass, phone, ring, type, typed } from "../theme";
import { Action } from "../base/Button";
import { Icon } from "../base/Icon";
import { FileChip } from "./FileChip";

/** `image`: a picture's own address (an object URL), drawn small in its chip. */
export type ComposerFile = { key: number; name: string; note?: string; failed?: boolean; image?: string };

export function Composer(props: {
  placeholder: string;
  value: string;
  files: ComposerFile[];
  onChange: (v: string) => void;
  onSend: () => void;
  onPick: () => void;
  onRemove: (key: number) => void;
  /** Files pasted into the field: a screenshot's bytes, files copied in a file manager (`uris`), ones too large to read (`tooLarge`). Words pasted go in as words. */
  onPaste?: (e: PasteEvent) => void;
  /** A message from elsewhere the words are about: it waits above them, and goes before them. */
  quote?: string;
  onUnquote?: () => void;
  /** Changed, the words take the keyboard on a desktop (a conversation opened, words put back); on a phone that would raise the keyboard unasked. */
  focus?: number;
  /** The agent is answering: with nothing to send, send is a stop. `stopping`: asked, not yet over. */
  onStop?: () => void;
  stopping?: boolean;
}) {
  const tall = signal(0);
  let input: InputRef | undefined;
  effect(() => {
    void props.focus;
    if (props.focus !== undefined && !phone()) setTimeout(() => input?.focus(), 0);
  });
  const lh = () => type.body.lineHeight;
  /** The words' height: a line at least, `most` lines at most, then it scrolls inside. */
  const most = () => (phone() ? 5 : 8);
  const height = () => Math.min(Math.max(tall(), lh()), lh() * most());
  /** Past `most` lines the words scroll inside, and only then is there a bar to show. */
  const over = () => tall() > lh() * most() + 1;
  const can = () => !!props.value.trim() || props.files.length > 0;
  /** What an input method is still composing goes into the words first, so it is neither lost nor left behind once they are sent. */
  const send = () => {
    input?.commitComposition();
    props.onSend();
    // The button took the pointer's press: the words keep the keyboard, to go on.
    if (!phone()) input?.focus();
  };
  /** A file copied or a picture pasted is a file; words are words. */
  const paste = (e: PasteEvent) => {
    if (props.onPaste && (e.files.length || e.uris.length || e.tooLarge.length)) return props.onPaste(e);
    if (e.text) input?.insertText(e.text);
  };
  const button = (size: number) => (
    <If when={props.onStop && !can()} else={<Send size={size} can={can()} onPress={send} />}>
      <Stop size={size} stopping={!!props.stopping} onPress={() => props.onStop?.()} />
    </If>
  );
  const field = () => (
    <Input
      ref={(r: InputRef) => (input = r)}
      value={props.value}
      placeholder={props.placeholder}
      accessibilityLabel="消息"
      multiline
      scrollbar={over()}
      submitBehavior={phone() ? "newline" : "submit"}
      returnKeyType={phone() ? "default" : "send"}
      onChange={(e) => props.onChange(e.value)}
      onSubmit={() => can() && props.onSend()}
      onContentSizeChange={(e) => tall.set(e.size.height)}
      pasteBehavior="report"
      pasteMaxSize={FILE_MAX}
      onPaste={paste}
      style={{ ...typed(type.body), color: token("foreground"), height: height() + 2, minWidth: 0, flexGrow: 1, flexShrink: 1, padding: 0, backgroundColor: "transparent", borderWidth: 0 }}
    />
  );
  const chips = () => (
    <View class="flex-row flex-wrap gap-2">
      <Each of={props.files} key={(f) => f.key}>
        {(f) => <Arriving><FileChip name={f().name} note={f().note} failed={f().failed} image={f().image} onRemove={() => props.onRemove(f().key)} /></Arriving>}
      </Each>
    </View>
  );
  const quoted = () => (
    <If when={props.quote}>
      {(q) => (
        <Arriving>
          <View class="flex-row items-center gap-2" style={{ marginLeft: phone() ? 0 : 4, paddingLeft: 10, borderLeftWidth: 2, borderColor: token("muted-foreground") }}>
            <Text class="flex-1" style={{ ...type.caption, color: token("foreground-secondary"), numberOfLines: 2 }}>{q()}</Text>
            <Action label="移除" name="移除引用" onPress={() => props.onUnquote?.()} />
          </View>
        </Arriving>
      )}
    </If>
  );
  const above = () => !!props.quote || props.files.length > 0;
  if (phone())
    return (
      <View class="flex-row items-end gap-2">
        <Round name="加文件" size={44} glassy onPress={props.onPick}>
          <Icon name="plus" size={20} color={token("foreground")} />
        </Round>
        <View class="flex-1 gap-2" style={{ minHeight: 44, padding: 4, paddingLeft: 16, borderRadius: token("radius-composer"), ...glass() }}>
          <If when={above()}>
            <View class="gap-2" style={{ paddingTop: 4, paddingRight: 8 }}>
              {quoted()}
              <If when={props.files.length}>{chips()}</If>
            </View>
          </If>
          <View class="flex-row items-end gap-2">
            {/* The field is 2pt taller than its line, the room below it: its first line sits in the middle of send's 36. */}
            <View class="flex-1" style={{ paddingTop: (36 - lh()) / 2, paddingBottom: (36 - lh()) / 2 - 2 }}>{field()}</View>
            {button(36)}
          </View>
        </View>
      </View>
    );
  return (
    <View class="gap-2" style={{ padding: 8, paddingTop: 12, borderRadius: token("radius-composer"), ...glass() }}>
      <If when={above()}>
        <View class="gap-2" style={{ paddingHorizontal: 4 }}>
          {quoted()}
          <If when={props.files.length}>{chips()}</If>
        </View>
      </If>
      <View style={{ paddingHorizontal: 8 }}>{field()}</View>
      <View class="flex-row items-center justify-between">
        <Round name="加文件" size={32} onPress={props.onPick}>
          <Icon name="plus" size={18} color={token("foreground-secondary")} />
        </Round>
        {button(32)}
      </View>
    </View>
  );
}

/** Send: an ink circle with the arrow up; grey and still while there is nothing to send. Pops a little when there comes to be. */
function Send(props: { size: number; can: boolean; onPress: () => void }) {
  const pop = createMotion();
  let was = props.can;
  effect(() => {
    const can = props.can;
    if (can && !was) void pop.play({ keyframes: { scale: [0.85, 1] }, spring: { stiffness: 520, damping: 22 } });
    was = can;
  });
  return (
    <View style={pop.style}>
      <Round name="发送" size={props.size} fill={props.can ? token("primary") : token("accent")} disabled={!props.can} onPress={props.onPress}>
        <Icon name="up" size={props.size * 0.5} color={props.can ? token("primary-foreground") : token("muted-foreground")} />
      </Round>
    </View>
  );
}

/** While the agent answers and nothing is typed: an ink circle with a square, which stops it; grey and still once asked. */
function Stop(props: { size: number; stopping: boolean; onPress: () => void }) {
  return (
    <Round name={props.stopping ? "正在停下" : "停下"} size={props.size} fill={props.stopping ? token("accent") : token("primary")} disabled={props.stopping} onPress={props.onPress}>
      <View style={{ width: props.size * 0.3, height: props.size * 0.3, borderRadius: 2, backgroundColor: props.stopping ? token("muted-foreground") : token("primary-foreground") }} />
    </Round>
  );
}

/** A round button with a drawn mark: a wash on hover, a ring on focus, glass of its own on a phone. */
export function Round(props: { name: string; size: number; fill?: string; glassy?: boolean; disabled?: boolean; onPress?: () => void; children: any }) {
  return (
    <Press
      accessibilityLabel={props.name}
      disabled={props.disabled}
      onPress={props.onPress}
      hitSlop={props.size < 44 && phone() ? (44 - props.size) / 2 : undefined}
      class="items-center justify-center"
      style={{ width: props.size, height: props.size, borderRadius: token("radius-pill"), ...(props.glassy ? glass(true) : { backgroundColor: props.fill ?? "transparent" }) }}
      hoverStyle={props.fill || props.glassy ? undefined : { backgroundColor: token("muted") }}
      activeStyle={{ opacity: 0.7 }}
      focusVisibleStyle={ring()}
    >
      {props.children}
    </Press>
  );
}

/** Something that has just come: it pops into place (still, when less motion is asked for). */
export function Arriving(props: { children: any; from?: "below" | "start" | "end" }) {
  const m = createMotion({
    enter: {
      keyframes: props.from === "start" ? { opacity: [0, 1], translateX: [-12, 0] } : props.from === "end" ? { opacity: [0, 1], translateX: [12, 0], translateY: [8, 0], scale: [0.96, 1] } : { opacity: [0, 1], scale: [0.9, 1] },
      spring: { stiffness: 380, damping: 30 },
    },
  });
  return <View style={m.style}>{props.children}</View>;
}
