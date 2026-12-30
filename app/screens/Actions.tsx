// 日志 · 你做的: what the owner answered, took back, changed and connected, by
// day, newest first; searched by the words on screen. 撤销 is there while
// nothing done since was about the same thing.
import { effect, Scroll, signal, Text, token, untracked, View } from "nsh";

import { Card, CardHead, Face, Fitted, num, PageHead, padX, Row, TextField, TextLink, type } from "../components";
import type { ActionView, Snapshot } from "../../protocol/src/index.ts";
import { didWord, findActions, undoRefused } from "../data/actions";
import type { Desk } from "../data/desk";
import { agentOf, dayWord, hm } from "../data/words";
import { Failed, inScope, Quiet, type Scope } from "./parts";

const SHOWN = 60;

export function ActionList(props: { desk: Desk; scope: Scope; children?: any }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const got = signal<ActionView[] | null | undefined>(undefined);
  const said = signal("");
  const shown = signal(SHOWN);
  const failed = signal<{ id: number; text: string } | null>(null);
  const read = async () => {
    const all = await props.desk.actions();
    // What was read stays while the daemon is away.
    if (all || !got()) got.set(all);
  };
  let at = "";
  effect(() => {
    const now = `${s().actions}/${props.desk.link()}`;
    if (now === at) return;
    at = now;
    untracked(() => void read());
  });
  const mine = () => (got() ?? []).filter((a) => props.scope === "all" || (a.agent && inScope(props.scope, a.agent.id)));
  const found = () => findActions(mine(), said(), s());
  const days = () => {
    const out: { day: string; items: ActionView[] }[] = [];
    for (const a of found().slice(0, shown())) {
      const day = dayWord(a.at, s().now);
      if (out.at(-1)?.day === day) out.at(-1)!.items.push(a);
      else out.push({ day, items: [a] });
    }
    return out;
  };
  const undo = async (a: ActionView) => {
    failed.set(null);
    const r = await props.desk.command({ kind: "action_undo", id: a.id });
    if (!r.ok) failed.set({ id: a.id, text: undoRefused(r) });
    await read();
  };
  const empty = () => (got() === undefined ? "正在读" : got() === null ? "没读到。连上 daemon 就会再读" : said().trim() ? `没有提到「${said().trim()}」的` : "你答了什么、改了什么，会记在这里");
  return (
    <Scroll class="flex-1" contentClass="gap-6 pt-8 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
      <PageHead title="日志" sub="你答过、改过、收回过的，还有 agent 自己挂上和卸下的插件。能撤的，在这里撤销">
        {props.children}
      </PageHead>
      <View class="gap-4" style={{ width: "100%", maxWidth: 760 }}>
        <If when={mine().length}>
          <View class="flex-row">
            <TextField grow label="找你做过的事" placeholder="找：agent 的名字、说过的话、改了什么" value={said()} onChange={(v) => { said.set(v); shown.set(SHOWN); }} />
          </View>
        </If>
        <If when={found().length} else={<Card><Quiet text={empty()} /></Card>}>
          <Each of={days()} key={(d) => d.day}>
            {(d) => (
              <Fitted>
                {(wide) => (
                  <Card gap={0}>
                    <CardHead title={d().day} />
                    <Each of={d().items} key={(a) => a.id}>
                      {(a, i) => <Done wide={wide()} first={i() === 0} a={a()} s={s()} all={props.scope === "all"} failed={failed()?.id === a().id ? failed()!.text : null} onUndo={() => void undo(a())} />}
                    </Each>
                  </Card>
                )}
              </Fitted>
            )}
          </Each>
          <If when={found().length > shown()}>
            <View class="flex-row">
              <TextLink label={`再看更早的 ${Math.min(SHOWN, found().length - shown())} 条`} onPress={() => shown.set(shown() + SHOWN)} />
            </View>
          </If>
        </If>
      </View>
    </Scroll>
  );
}

/** With the room, when it was and whose in columns before it; without, the time ends its first line. */
function Done(props: { a: ActionView; s: Snapshot; all: boolean; wide: boolean; first: boolean; failed: string | null; onUndo: () => void }) {
  const word = () => didWord(props.a.did, props.s);
  const under = () => [props.all ? props.a.agent?.name : undefined, word().detail].filter(Boolean).join(word().detail?.includes("\n") ? "\n" : " · ");
  return (
    <Row first={props.first} top>
      <If when={props.wide}>
        <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 40, flexShrink: 0, paddingTop: 2 }}>{hm(props.a.at)}</Text>
      </If>
      <If when={props.all}>
        <View style={{ width: 16, paddingTop: 3 }}>
          <If when={props.a.agent && agentOf(props.s, props.a.agent.id)}>{(g) => <Face tone={g().tone} mood="idle" size={16} />}</If>
        </View>
      </If>
      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
        <View class="flex-row items-start gap-2">
          <Text class="flex-1" style={{ ...type.body, color: props.a.undoneAt ? token("muted-foreground") : token("foreground") }}>{word().text}</Text>
          <If when={!props.wide}>
            <Text style={{ ...type.micro, ...num, color: token("muted-foreground"), flexShrink: 0, paddingTop: 2 }}>{hm(props.a.at)}</Text>
          </If>
        </View>
        <If when={under()}>
          <Text style={{ ...type.caption, color: token("muted-foreground") }}>{under()}</Text>
        </If>
        <Failed text={props.failed} />
      </View>
      <If when={props.a.undo} else={<If when={props.a.undoneAt}><Text style={{ ...type.caption, color: token("muted-foreground"), flexShrink: 0, paddingTop: 2 }}>撤销了</Text></If>}>
        <TextLink label="撤销" onPress={props.onUndo} />
      </If>
    </Row>
  );
}
