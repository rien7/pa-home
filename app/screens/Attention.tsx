// 关注, on 提醒: what wakes each agent. Its concerns, the places where what
// comes in is judged first (by the judge set in 设置), how readily it wakes,
// and what the judge made of the last of it. What the agent changed itself
// says 它加的; every change is held five seconds, and is in 日志 to undo. On a
// phone each agent is a row that opens all of it, 停下 or 打开 at its foot.
import { signal, Text, token, View } from "nsh";

import { Label, Meta, Choices, ActRow, Button, Card, CardHead, Face, phone, Row, Tag, TextField, Action, type } from "../components";
import type { AttentionLevel, AttentionSource, AttentionView, Command, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, hm, judgedFrom, judgedWord, levelBody, levelWord, nextLook, refusalWord, sourceLine, sourcesFor } from "../data/words";
import { HeldBar, heldChange } from "./hold";
import { inScope, Quiet, type Scope } from "./parts";

const LEVELS: AttentionLevel[] = ["quiet", "normal", "eager"];
const keyOf = (x: AttentionSource) => (x.kind === "plugin" ? `plugin ${x.plugin}${x.event === undefined ? "" : ` ${x.event}`}` : x.kind === "group" ? `group ${x.stream}` : `contact ${x.contact}`);
type Change = Omit<Extract<Command, { kind: "attention_set" }>, "kind" | "agent">;

export function AttentionCard(props: { desk: Desk; scope: Scope }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const views = () => s().attention.filter((v) => inScope(props.scope, v.agent));
  const held = heldChange();
  const change = (v: AttentionView, what: string, c: Change) => {
    const { desk } = props;
    held.start(what, async () => {
      const r = await desk.command({ kind: "attention_set", agent: v.agent, ...c });
      return r.ok ? `${what}了：在日志里可以撤销` : { failed: `没${what}：${refusalWord(r)}` };
    });
  };
  return (
    <Card gap={0}>
      <CardHead icon="reminders" title="关注" />
      <View style={{ paddingTop: 4 }}>
        <HeldBar held={held} />
      </View>
      <If when={!s().judge}>
        <Quiet text="还没设判断用的模型。在「设置」的「判断」里设好，下面列出的地方来了东西，会先判断值不值得叫醒 agent" />
      </If>
      <Each of={views()} key={(v) => v.agent}>
        {(v, i) => (
          <If when={phone()} else={<One s={s()} v={v()} first={i() === 0} all={props.scope === "all"} change={(what, c) => change(v(), what, c)} />}>
            <ActRow
              title={`${nameOf(s(), v())}的关注`}
              first={i() === 0}
              detail={() => <One s={s()} v={v()} first all={false} footed change={(what, c) => change(v(), what, c)} />}
              acts={[{ label: v().on ? "停下" : "打开", name: `${v().on ? "停下" : "打开"}${nameOf(s(), v())}的关注`, onPress: () => change(v(), `${v().on ? "停下" : "打开"}${nameOf(s(), v())}的关注`, { on: !v().on }) }]}
            >
              <Face tone={agentOf(s(), v().agent)?.tone ?? "blue"} look={agentOf(s(), v().agent)?.look} mood="idle" size={20} />
              <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                <Text style={{ ...type.body, color: v().on ? token("foreground") : token("muted-foreground") }}>{nameOf(s(), v())}</Text>
                <Meta>{brief(v())}</Meta>
              </View>
            </ActRow>
          </If>
        )}
      </Each>
    </Card>
  );
}

const nameOf = (s: Snapshot, v: AttentionView) => agentOf(s, v.agent)?.name ?? v.agent;
/** A phone's row of it: how readily it wakes, and how much it watches. */
const brief = (v: AttentionView) =>
  v.on ? [levelWord[v.level], v.concerns.length ? `关注 ${v.concerns.length} 件事` : "", v.sources.length ? `${v.sources.length} 处先判断` : ""].filter(Boolean).join(" · ") : "停着";

/** `footed`: 停下 or 打开 is at the foot of its screen, not here. */
function One(props: { s: Snapshot; v: AttentionView; first: boolean; all: boolean; footed?: boolean; change: (what: string, c: Change) => void }) {
  const typed = signal("");
  const v = () => props.v;
  const name = () => agentOf(props.s, v().agent)?.name ?? v().agent;
  const same = (a: AttentionSource, b: AttentionSource) => keyOf(a) === keyOf(b);
  const sources = () => v().sources.map(({ by: _, ...x }) => x as AttentionSource);
  const add = () => {
    const label = typed().trim();
    if (!label) return;
    props.change(`关注「${label}」`, { concerns: [...v().concerns.map(({ id, label, about }) => ({ id, label, ...(about ? { about } : {}) })), { label }] });
    typed.set("");
  };
  return (
    <View class="gap-3" style={{ paddingTop: props.first ? 8 : 20 }}>
      <View class="flex-row flex-wrap items-center gap-3">
        <If when={props.all}>
          <View class="flex-row items-center gap-2">
            <Face tone={agentOf(props.s, v().agent)?.tone ?? "blue"} look={agentOf(props.s, v().agent)?.look} mood="idle" size={20} />
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{name()}</Text>
          </View>
        </If>
        <Choices label={`${name()}的关注`} items={LEVELS.map((l) => ({ id: l, label: levelWord[l] }))} value={v().level} onChange={(id) => props.change(`把${name()}的关注调成「${levelWord[id as AttentionLevel]}」`, { level: id as AttentionLevel })} />
        <Text class="flex-1" style={{ ...type.caption, color: token("muted-foreground"), minWidth: 120 }}>
          {v().on ? levelBody[v().level] : "停着：什么都不先判断，来了就照常叫醒它"}
        </Text>
        <If when={!props.footed}>
          <Action label={v().on ? "停下" : "打开"} name={`${v().on ? "停下" : "打开"}${name()}的关注`} onPress={() => props.change(`${v().on ? "停下" : "打开"}${name()}的关注`, { on: !v().on })} />
        </If>
      </View>

      <View>
        <Label>关注的事</Label>
        <If when={v().concerns.length} else={<Quiet text="还没写。没写的时候，跟你有关、要人去做的才叫醒它" />}>
          <Each of={v().concerns} key={(c) => c.id}>
            {(c, i) => (
              <Row first={i() === 0} top>
                <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                  <View class="flex-row flex-wrap items-center gap-2">
                    <Text style={{ ...type.body, color: token("foreground") }}>{c().label}</Text>
                    <If when={c().by === "agent"}>
                      <Tag text="它加的" />
                    </If>
                  </View>
                  <If when={c().about}>{(about) => <Meta>{about()}</Meta>}</If>
                </View>
                <Action label="去掉" name={`不再关注「${c().label}」`} onPress={() => props.change(`不再关注「${c().label}」`, { concerns: v().concerns.filter((x) => x.id !== c().id).map(({ id, label, about }) => ({ id, label, ...(about ? { about } : {}) })) })} />
              </Row>
            )}
          </Each>
        </If>
        <View class="flex-row items-center gap-2" style={{ paddingTop: 8 }}>
          <TextField small grow label={`${name()}再关注一件事`} placeholder="再关注一件事，比如「快递」" max={80} value={typed()} onChange={(t) => typed.set(t)} onSubmit={add} />
          <If when={typed().trim()}>
            <Button small label="加上" onPress={add} />
          </If>
        </View>
      </View>

      <View>
        <Label>先判断再叫醒</Label>
        <If when={v().sources.length} else={<Quiet text="一个也没有：群里有人说话就叫醒它，联系人来了消息也是，插件说的只给规则看" />}>
          <Each of={v().sources} key={keyOf}>
            {(x, i) => (
              <Row first={i() === 0}>
                <View class="flex-1 flex-row flex-wrap items-center gap-2" style={{ minWidth: 0 }}>
                  <Text style={{ ...type.body, color: token("foreground") }}>{sourceLine(props.s, x(), v().agent)}</Text>
                  <If when={x().by === "agent"}>
                    <Tag text="它加的" />
                  </If>
                </View>
                <Action label="移出" name={`${sourceLine(props.s, x(), v().agent)}不再先判断`} onPress={() => props.change(`${sourceLine(props.s, x(), v().agent)}不再先判断`, { sources: sources().filter((y) => !same(y, x())) })} />
              </Row>
            )}
          </Each>
        </If>
        <If when={sourcesFor(props.s, v().agent).length}>
          <View class="flex-row flex-wrap items-center gap-3" style={{ paddingTop: 8 }}>
            <Meta>还可以加：</Meta>
            <Each of={sourcesFor(props.s, v().agent)} key={keyOf}>
              {(x) => <Action label={sourceLine(props.s, x(), v().agent)} name={`${sourceLine(props.s, x(), v().agent)}先判断再叫醒`} onPress={() => props.change(`${sourceLine(props.s, x(), v().agent)}先判断再叫醒`, { sources: [...sources(), x()] })} />}
            </Each>
          </View>
        </If>
      </View>

      <If when={v().next.length}>
        <View>
          <Label>接下来会看</Label>
          <Each of={v().next.slice(0, 5)} key={(x) => `${x.at}/${x.look}/${x.about}`}>
            {(x, i) => (
              <Row first={i() === 0} dense>
                <View class="flex-1 flex-row flex-wrap items-baseline gap-2" style={{ minWidth: 0 }}>
                  <Text style={{ ...type.body, color: token("foreground") }}>{nextLook(x(), props.s.now).what}</Text>
                  <Meta>{nextLook(x(), props.s.now).when}</Meta>
                </View>
              </Row>
            )}
          </Each>
        </View>
      </If>

      <If when={v().recent.length}>
        <View>
          <Label>刚才判断的</Label>
          <Each of={v().recent.slice(0, 5)} key={(j) => `${j.at}/${j.look ?? ""}/${j.source ? keyOf(j.source) : ""}`}>
            {(j, i) => (
              <Row first={i() === 0} dense>
                <View class="flex-1 flex-row flex-wrap items-baseline gap-2" style={{ minWidth: 0 }}>
                  <Text style={{ ...type.body, color: token("foreground") }}>{`${judgedFrom(props.s, j(), v().agent)}：${judgedWord(j(), v())}`}</Text>
                  <Meta>{hm(j().at)}</Meta>
                </View>
              </Row>
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}
