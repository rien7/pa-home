// 诊断: what does not work, per agent; the end of the daemon's log; and a
// report to hand to someone else, shown before it goes anywhere.
import { Clipboard, effect, Scroll, signal, Text, token, untracked, View } from "nsh";

import { Button, Card, CardHead, Face, Fitted, Glyph, num, PageHead, padX, Row, TextLink, type } from "../components";
import type { DiagnosticsView, LogLine, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, dayShort, hm, linkSaid, refusalWord, type Trouble, troublesOf } from "../data/words";
import { Failed, inScope, Quiet, type Scope } from "./parts";

const SHOWN = 40;

export function DiagnosticsPage(props: { desk: Desk; scope: Scope; onBack: () => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const agents = () => s().agents.filter((a) => inScope(props.scope, a.id));
  const got = signal<DiagnosticsView | null | undefined>(undefined);
  const read = async () => got.set(await props.desk.diagnostics());
  // Read when the page opens, and again when the daemon goes or is back.
  effect(() => {
    props.desk.link();
    untracked(() => void read());
  });
  const wrong = () => agents().flatMap((a) => troublesOf(s(), a.id).map((t) => ({ agent: a, t })));
  return (
    <Scroll class="flex-1" contentClass="gap-6 pt-8 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
      <PageHead title="诊断" sub="哪里不对，daemon 记了什么，要找人帮忙时给什么">
        <Button label="回设置" onPress={props.onBack} />
      </PageHead>
      <View class="gap-4" style={{ width: "100%", maxWidth: 760 }}>
        <Card gap={0}>
          <CardHead title="不对的地方" count={wrong().length || ""} />
          <If when={wrong().length} else={<Quiet text={props.desk.link() === "live" ? "没有。agent、插件和消息平台都好好的" : "断开前没有"} />}>
            <Each of={wrong()} key={(x) => `${x.agent.id}/${x.t.id}`}>
              {(x, i) => <Wrong first={i() === 0} t={x().t} now={s().now} face={props.scope === "all" ? <Face tone={x().agent.tone} mood="idle" size={16} /> : null} />}
            </Each>
          </If>
        </Card>
        <Log s={s()} scope={props.scope} view={got()} unreachable={props.desk.link() !== "live" ? linkSaid(props.desk).title : null} onRead={() => void read()} />
        <If when={got()?.report ? got() : null}>{(v) => <Report desk={props.desk} view={v()} />}</If>
      </View>
    </Scroll>
  );
}

function Wrong(props: { t: Trouble; first: boolean; now: number; face: any }) {
  return (
    <Row first={props.first} top>
      <View style={{ paddingTop: 4 }}>
        <Glyph status={props.t.status} size={10} />
      </View>
      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
        <Text style={{ ...type.body, color: token("foreground") }}>{props.t.text}</Text>
        <If when={props.t.said}>
          <View selectable>
            <Text style={{ ...type.caption, ...num, color: token("foreground-secondary") }}>{props.t.said}</Text>
          </View>
        </If>
      </View>
      <If when={props.t.at}>
        <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), flexShrink: 0 }}>{`${dayShort(props.t.at!, props.now)} ${hm(props.t.at!)}`}</Text>
      </If>
      {props.face}
    </Row>
  );
}

/** The log's last lines, asked for on the screen that says the daemon did not start. */
export function WhyNot(props: { desk: Desk }) {
  const got = signal<DiagnosticsView | null | undefined>(undefined);
  const lines = () => (got()?.log ?? []).slice(-12);
  return (
    <If when={got() !== undefined} else={<TextLink label="看它的日志" onPress={() => void props.desk.diagnostics().then((v) => got.set(v))} />}>
      <View selectable style={{ maxWidth: 560, padding: 12, borderRadius: token("radius-row"), backgroundColor: token("muted") }}>
        <Text style={{ ...type.caption, ...num, color: token("foreground") }}>{lines().length ? lines().map((l) => `${hm(l.at)} ${l.text}`).join("\n") : "它什么都没记下"}</Text>
      </View>
    </If>
  );
}

/** The newest line first, so what just happened is where one looks. */
function Log(props: { s: Snapshot; scope: Scope; view: DiagnosticsView | null | undefined; unreachable: string | null; onRead: () => void }) {
  const all = signal(false);
  const lines = () => (props.view?.log ?? []).filter((l) => !l.agent || inScope(props.scope, l.agent)).reverse();
  const shown = () => (all() ? lines() : lines().slice(0, SHOWN));
  const empty = () => (props.unreachable ? `${props.unreachable}，读不到它的日志` : props.view === undefined ? "正在读" : props.view === null ? "没读到，再读一次试试" : "还没记过什么");
  const who = (l: LogLine) => (l.agent ? (agentOf(props.s, l.agent)?.name ?? l.agent) : "daemon");
  const at = (l: LogLine) => `${dayShort(l.at, props.s.now)} ${hm(l.at)}`;
  return (
    <Fitted>
      {(wide) => (
        <Card gap={0}>
          <View class="flex-row items-center gap-3">
            <View class="flex-1">
              <CardHead title="daemon 日志" count={props.view ? "新的在上" : ""} />
            </View>
            <TextLink label="再读一次" onPress={props.onRead} />
          </View>
          <If when={shown().length} else={<Quiet text={empty()} />}>
            <Each of={shown()} key={(l, i) => `${l.at}/${i}/${l.text}`}>
              {(l, i) => (
                <Row first={i() === 0} top dense>
                  <If when={wide()}>
                    <Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 88, flexShrink: 0 }}>{at(l())}</Text>
                  </If>
                  <View class="flex-1" style={{ minWidth: 0 }}>
                    <View class="flex-row items-center gap-2">
                      <Text class="flex-1" style={{ ...type.micro, color: token("muted-foreground"), numberOfLines: 1 }}>{who(l())}</Text>
                      <If when={!wide()}>
                        <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{at(l())}</Text>
                      </If>
                    </View>
                    <View selectable>
                      <Text style={{ ...type.caption, ...num, color: token("foreground") }}>{l().text}</Text>
                    </View>
                  </View>
                </Row>
              )}
            </Each>
            <If when={lines().length > shown().length}>
              <View class="flex-row" style={{ paddingTop: 8 }}>
                <TextLink label={`再看 ${lines().length - shown().length} 行`} onPress={() => all.set(true)} />
              </View>
            </If>
          </If>
          <If when={props.view?.path}>
            <Text style={{ ...type.micro, ...num, color: token("muted-foreground"), paddingTop: 8 }}>{props.view!.path}</Text>
          </If>
        </Card>
      )}
    </Fitted>
  );
}

function Report(props: { desk: Desk; view: DiagnosticsView }) {
  const open = signal(false);
  const copied = signal(false);
  const saved = signal<string | null>(null);
  const failed = signal<string | null>(null);
  const copy = () => void Clipboard.writeText(props.view.report).then((w) => copied.set(w !== "failed"), () => undefined);
  const save = async () => {
    const r = await props.desk.command({ kind: "diagnostics_save" });
    saved.set(r.ok ? (r.path ?? null) : null);
    failed.set(r.ok ? null : `没存成：${refusalWord(r)}`);
  };
  return (
    <Card>
      <CardHead title="给帮忙的人" />
      <Text style={{ ...type.body, color: token("foreground-secondary") }}>一份 JSON：版本、各个 agent 的状态、出错的轮次和上面的日志。对话、记忆、任务内容都不在里面；名字、邮箱、目录、网址和密钥换掉了。它只存在 daemon 那台电脑上，发给谁由你。发之前先看一眼。</Text>
      <View class="flex-row flex-wrap items-center gap-3">
        <Button label={open() ? "收起来" : "看看里面"} onPress={() => open.set(!open())} />
        <Button label={copied() ? "拷贝好了" : "拷贝"} onPress={copy} />
        <Button label="存成文件" onPress={() => void save()} />
      </View>
      <If when={saved()}>
        <View selectable accessibilityLiveRegion="polite">
          <Text style={{ ...type.caption, ...num, color: token("foreground") }}>{`存在 ${saved()}`}</Text>
        </View>
      </If>
      <Failed text={failed()} />
      <If when={open()}>
        <Scroll style={{ maxHeight: 360, borderRadius: token("radius-row"), backgroundColor: token("muted") }} contentStyle={{ padding: 12 }}>
          <View selectable>
            <Text style={{ ...type.caption, ...num, color: token("foreground") }}>{props.view.report}</Text>
          </View>
        </Scroll>
      </If>
    </Card>
  );
}
