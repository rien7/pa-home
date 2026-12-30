// A change held five seconds before it goes, with 撤回: the same hold an
// answer has, for changes the owner makes on a plugin page (a note's line, a
// grant taken back). `send` runs when the hold ends and says what came of it.
// Whoever leaves the page before that did not take it back: it goes then, and
// one that did not work is said on top of whatever page is open (`LeftBehind`).
// So `send` may run without its page: it takes what it needs before `start`,
// and what is to be done on the page after it goes in `after`.
import { cleanup, signal, Text, token, untracked, View } from "nsh";

import { Meter, padX, TextLink, type } from "../components";
import type { OnProject, ProjectView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { placeName, privateThen, refusalWord } from "../data/words";

export type Pending = { what: string; left: number; seconds: number };

/** What came of it, in words. */
export type Sent = string | { failed: string };

/** What is held, to those who show it. `after`: once it went, if the page is still there. */
export type Held = { pending: () => Pending | null; note: () => string | null; start: (what: string, send: () => Promise<Sent>, after?: (ok: boolean) => void) => void; undo: () => void };

/** What came of changes whose page is not there to say it. */
const behind = signal<{ title: string; text: string }[]>([]);
const BROKE = "应用里出错了，再试一次";

/** `telling`: what `send` returns tells whether it worked. An extension's is only words: when its page is gone they are said whatever they are. */
export function heldChange(hold = 5, telling = true): Held {
  type Asked = { what: string; send: () => Promise<Sent>; after?: (ok: boolean) => void };
  const pending = signal<Pending | null>(null);
  const note = signal<string | null>(null);
  let timer: number | undefined;
  let waiting: Asked | undefined;
  /** The one the note is about. */
  let last: Asked | undefined;
  let gone = false;
  const stop = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };
  const go = async (x: Asked) => {
    const { what } = x;
    const r = await (async () => x.send())().catch(() => null);
    const failed = r === null ? BROKE : typeof r === "string" ? null : r.failed;
    if (!gone) x.after?.(failed === null);
    if (!gone && last === x) return note.set(r === null ? `「${what}」没做成：${BROKE}` : (failed ?? (r as string)));
    if (failed !== null) behind.set([...behind(), { title: `「${what}」没做成`, text: failed }]);
    else if (!telling) behind.set([...behind(), { title: `「${what}」`, text: r as string }]);
  };
  const letGo = () => {
    const x = waiting;
    waiting = undefined;
    if (x) untracked(() => void go(x));
  };
  cleanup(() => {
    stop();
    gone = true;
    letGo();
  });
  const start: Held["start"] = (what, send, after) => {
    stop();
    // The one before it was asked for too: it goes now.
    letGo();
    waiting = last = { what, send, after };
    note.set(null);
    const started = Date.now();
    const tick = () => {
      const passed = (Date.now() - started) / 1000;
      if (passed >= hold) {
        stop();
        pending.set(null);
        letGo();
        return;
      }
      pending.set({ what, left: 1 - passed / hold, seconds: Math.ceil(hold - passed) });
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
export const stillSo = (desk: Desk, held: Held, project: { id: string; name: string }, at: number, after?: () => void) =>
  held.start(
    `记下「${project.name}」的现状还是这样`,
    async () => {
      const r = await desk.command({ kind: "project_status_confirm", project: project.id, at });
      return r.ok ? `记下了，「${project.name}」的现状还是这样` : { failed: `没记下：${r.code === "changed" ? "刚有人写了新的，先看看新的" : refusalWord(r)}` };
    },
    after,
  );

/** What hangs on a project, or its notes, is made private there, or not any more. `name`: what one that an agent was given is called. */
export const holdPrivate = (desk: Desk, held: Held, p: ProjectView, m: OnProject, to: boolean, name = "") => {
  const it = m.plugin === "server" || m.plugin === "package" ? { plugin: m.plugin, name } : { plugin: m.plugin };
  const what = privateThen(placeName(p), it, to);
  const project = p.id;
  held.start(what, async () => {
    const r = await desk.command({ kind: "mount_set", project, private: to, ...m });
    return r.ok ? privateThen(placeName(p), it, to, true) : { failed: `没${what}：${refusalWord(r)}` };
  });
};

/** What came of changes that went as their page was left, on top of the page that is open now. */
export function LeftBehind(props: { /** There at first (a design frame). */ first?: { title: string; text: string }[] }) {
  if (props.first) behind.set(props.first);
  return (
    <If when={behind().length}>
      <View style={{ paddingHorizontal: padX(), paddingTop: 16 }}>
        <View class="flex-row items-start gap-3" style={{ paddingHorizontal: 14, paddingVertical: 12, borderRadius: token("radius-row"), backgroundColor: token("muted") }} accessibilityLiveRegion="polite">
          <View class="flex-1 gap-2">
            <Each of={behind()}>
              {(x) => (
                <View>
                  <Text style={{ ...type.body, color: token("foreground") }}>{x().title}</Text>
                  <Text style={{ ...type.caption, color: token("foreground-secondary") }}>{x().text}</Text>
                </View>
              )}
            </Each>
          </View>
          <TextLink label="知道了" tone="strong" onPress={() => behind.set([])} />
        </View>
      </View>
    </If>
  );
}

/** The bar a held change shows while it waits, then the line saying what came of it. */
export function HeldBar(props: { held: Pick<Held, "pending" | "note" | "undo"> }) {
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
