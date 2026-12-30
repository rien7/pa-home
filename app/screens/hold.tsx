// A change held five seconds before it goes, with 撤回: the same hold an
// answer has, for changes the owner makes on a plugin page (a note's line, a
// grant taken back). `send` runs when the hold ends and says what came of it.
// Whoever leaves the page before that did not take it back: it goes then, so
// `send` is to do what was asked where it was asked, whatever is open by now.
import { cleanup, signal, Text, token, untracked, View } from "nsh";

import { Meter, TextLink, type } from "../components";
import type { Desk } from "../data/desk";
import { refusalWord } from "../data/words";

export type Pending = { what: string; left: number; seconds: number };

/** What is held, to those who show it. */
export type Held = { pending: () => Pending | null; note: () => string | null; start: (what: string, send: () => Promise<string>) => void; undo: () => void };

export function heldChange(hold = 5): Held {
  const pending = signal<Pending | null>(null);
  const note = signal<string | null>(null);
  let timer: number | undefined;
  let waiting: (() => Promise<string>) | undefined;
  const stop = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };
  cleanup(() => {
    stop();
    const send = waiting;
    waiting = undefined;
    if (send) untracked(() => void send());
  });
  const start = (what: string, send: () => Promise<string>) => {
    stop();
    // The one before it was asked for too: it goes now.
    void waiting?.();
    waiting = send;
    note.set(null);
    const started = Date.now();
    const tick = () => {
      const gone = (Date.now() - started) / 1000;
      if (gone >= hold) {
        stop();
        waiting = undefined;
        pending.set(null);
        void send().then((n) => note.set(n));
        return;
      }
      pending.set({ what, left: 1 - gone / hold, seconds: Math.ceil(hold - gone) });
    };
    tick();
    timer = setInterval(tick, 100);
  };
  const undo = () => {
    const p = pending();
    stop();
    waiting = undefined;
    pending.set(null);
    if (p) note.set(`撤回了「${p.what}」，还没改`);
  };
  return { pending, note, start, undo };
}

/** The owner says that a project still stands as it was written `at`. */
export const stillSo = (desk: Desk, held: Held, project: { id: string; name: string }, at: number, done?: () => void) =>
  held.start(`记下「${project.name}」的现状还是这样`, async () => {
    const r = await desk.command({ kind: "project_status_confirm", project: project.id, at });
    done?.();
    return r.ok ? `记下了，「${project.name}」的现状还是这样` : `没记下：${r.code === "changed" ? "刚有人写了新的，先看看新的" : refusalWord(r)}`;
  });

/** The bar a held change shows while it waits, then the line saying what came of it. */
export function HeldBar(props: { held: Held }) {
  return (
    <>
      <If when={props.held.pending()}>
        {(p) => (
          <View class="flex-row items-center gap-3" style={{ paddingHorizontal: 14, height: 44, borderRadius: token("radius-row"), backgroundColor: token("muted") }} accessibilityLiveRegion="polite">
            <Meter value={p().left} width={40} tone="plain" track />
            <Text class="flex-1" style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{`${p().seconds} 秒后${p().what}`}</Text>
            <TextLink label="撤回" tone="strong" onPress={props.held.undo} />
          </View>
        )}
      </If>
      <If when={!props.held.pending() && props.held.note()}>
        <Text style={{ ...type.caption, color: token("foreground-secondary") }} accessibilityLiveRegion="polite">
          {props.held.note()}
        </Text>
      </If>
    </>
  );
}
