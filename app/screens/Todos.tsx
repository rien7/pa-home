// 待办 of one project, and which plugins hang on it. Each item says who does
// it, the owner or one of the agents that take part; the owner writes, changes, finishes and removes
// any of them, an agent only says that one of the owner's is done. On 我 are
// also those the owner is to do in every project, each with where it is from.
import { signal, Text, token, View } from "nsh";
import { Toggle } from "nsh/base";

import { ActRow, Button, Card, CardHead, Choices, Face, Glyph, Icon, type IconName, itemScreens, Tag, TextField, TextLink, type } from "../components";
import { type Command, type CommandResult, type GivenPlugin, type OnProject, type OwnPlugin, type ProjectView, type Snapshot, TODO_MAX, type TodoBy } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, authorIn, doesWord, type Hangable, hangable, mountThen, nameThen, ownOff, ownWord, privateWord, projectName, refusalWord, type TodoItem, todoLine, todoMount, todosFor } from "../data/words";
import { type Held, holdPrivate } from "./hold";
import { OwnValues } from "./OwnValues";
import { Failed, Quiet } from "./parts";

/** Who does an item: the owner, or an agent by its id. */
type Doer = { by: TodoBy; agent?: string };
const keyOf = (x: TodoItem) => `${x.p.id}/${x.t.id}`;
const ofGiven = (x: Hangable) => `${x.m.plugin}/${x.m.agent}/${x.m.name}`;
const refused = (r: Extract<CommandResult, { ok: false }>) => (r.code === "too_much" ? "没做完的太多了，先做完或者删掉一些" : r.code === "invalid" ? `最多 ${TODO_MAX} 个字` : refusalWord(r));

export function TodoCard(props: { desk: Desk; p: ProjectView; held: Held; /** The agent whose page it is on: the one meant by `agent 做`, at first. */ at?: string; /** One is being changed, at first (a design frame). */ editing?: string }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const mine = () => props.p.kind === "owner";
  const all = () => todosFor(s(), props.p);
  const open = () => all().filter((x) => !x.t.doneAt);
  const done = () => all().filter((x) => x.t.doneAt);
  const more = () => todoMount(props.p)?.more ?? 0;
  const showDone = signal(false);
  const adding = signal("");
  const who = signal<Doer>({ by: "owner" });
  const usual = () => (props.p.agents.includes(props.at ?? "") ? props.at : props.p.agents[0]);
  /** As it was picked, while that one takes part: one that left is given nothing new. */
  const doer = (): Doer => {
    const { by, agent } = who();
    if (by === "owner" || (agent !== undefined && props.p.agents.includes(agent))) return who();
    const other = usual();
    return other === undefined ? { by: "owner" } : { by, agent: other };
  };
  const editing = signal<string | null>(props.editing ? `${props.p.id}/${props.editing}` : null);
  const failed = signal<string | null>(null);
  const send = async (c: Command, what: string) => {
    failed.set(null);
    const r = await props.desk.command(c);
    if (!r.ok) failed.set(`${what}：${refused(r)}`);
    return r.ok;
  };
  const add = async () => {
    const text = adding().trim();
    if (text && (await send({ kind: "todo_add", project: props.p.id, text, ...doer() }, "没加上"))) adding.set("");
  };
  const remove = ({ p, t }: TodoItem) => {
    editing.set(null);
    const { id: project } = p;
    const { desk } = props;
    props.held.start(`删掉待办「${t.text}」`, async () => {
      const r = await desk.command({ kind: "todo_remove", project, todo: t.id, version: t.version });
      return r.ok ? `删掉了「${t.text}」` : { failed: `没删掉「${t.text}」：${refused(r)}` };
    });
  };
  const row = (x: () => TodoItem, i: () => number) => (
    <Item
      x={x()}
      s={s()}
      from={x().p.id === props.p.id ? undefined : projectName(x().p)}
      first={i() === 0}
      editing={editing() === keyOf(x())}
      onDone={(d) => void send({ kind: "todo_change", project: x().p.id, todo: x().t.id, version: x().t.version, done: d }, "没改成")}
      onEdit={() => editing.set(keyOf(x()))}
      onCancel={() => editing.set(null)}
      agents={x().p.agents}
      usual={props.at}
      onSave={async (text, who) => {
        const { p, t } = x();
        if ((text === t.text && who.by === t.by && who.agent === t.agent) || (await send({ kind: "todo_change", project: p.id, todo: t.id, version: t.version, text, ...who }, "没改成"))) editing.set(null);
      }}
      onRemove={() => remove(x())}
    />
  );
  return (
    <Card gap={0}>
      <CardHead icon="todos" title={mine() ? "我的待办" : "待办"} count={open().length || undefined} more={done().length ? (showDone() ? "收起做完的" : `做完的 ${done().length + more()} 件`) : undefined} onMore={() => showDone.set(!showDone())} />
      <If when={open().length} else={<Quiet text={mine() ? "没有等你做的事。各个项目里要你做的也会出现在这里" : "没有要做的事。写一条，或者跟 agent 说，它会记在这里"} />}>
        <View style={{ paddingTop: 4 }}>
          <Each of={open()} key={keyOf}>{row}</Each>
        </View>
      </If>
      <If when={showDone() && done().length}>
        <View style={{ paddingTop: 12 }}>
          <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground-secondary"), paddingBottom: 4 }}>做完的</Text>
          <Each of={done()} key={keyOf}>{row}</Each>
          <If when={more()}>
            <Quiet text={`更早的 ${more()} 件没列出来`} />
          </If>
        </View>
      </If>
      <If when={todoMount(props.p) && !props.p.archivedAt}>
        <View class="gap-2" style={{ paddingTop: 12 }}>
          <View class="flex-row items-center gap-2">
            <TextField grow max={TODO_MAX} label="加一件待办" placeholder={mine() ? "加一件你自己的事" : "加一件要做的事"} value={adding()} onChange={(v) => (failed.set(null), adding.set(v))} onSubmit={() => void add()} />
            <Button label="加上" onPress={() => void add()} />
          </View>
          <If when={adding().trim()}>
            <WhoDoes s={s()} agents={props.p.agents} usual={usual()} value={doer()} onChange={(x) => who.set(x)} />
          </If>
        </View>
      </If>
      <If when={failed()}>
        <View style={{ paddingTop: 8 }}>
          <Failed text={failed()} />
        </View>
      </If>
    </Card>
  );
}

/** 你做, or an agent; which one, where several take part. */
function WhoDoes(props: { s: Snapshot; agents: string[]; /** The one meant at first. */ usual?: string; value: Doer; onChange: (d: Doer) => void }) {
  // One that left still has what it was given; the form for a new item never has it as its value.
  const all = () => [...props.agents, ...(props.value.agent !== undefined && !props.agents.includes(props.value.agent) ? [props.value.agent] : [])];
  const name = (agent?: string) => authorIn(props.s, "agent")({ agent });
  const by = () => [{ id: "owner", label: doesWord("owner") }, ...(all().length ? [{ id: "agent", label: doesWord("agent", all().length === 1 ? name(all()[0]) : undefined) }] : [])];
  return (
    <View class="gap-2">
      <Choices label="谁来做" items={by()} value={props.value.by} onChange={(x) => props.onChange(x === "owner" ? { by: "owner" } : { by: "agent", agent: props.value.agent ?? props.usual ?? all()[0] })} />
      <If when={props.value.by === "agent" && all().length > 1}>
        <Choices label="哪个 agent" items={all().map((id) => ({ id, label: name(id), lead: <Face tone={agentOf(props.s, id)?.tone ?? "blue"} mood="idle" size={20} /> }))} value={props.value.agent ?? null} onChange={(agent) => props.onChange({ by: "agent", agent })} />
      </If>
    </View>
  );
}

function Item(props: { /** Those that take part in its project. */ agents: string[]; usual?: string; x: TodoItem; s: Snapshot; from?: string; first: boolean; editing: boolean; onDone: (done: boolean) => void; onEdit: () => void; onCancel: () => void; onSave: (text: string, who: Doer) => void; onRemove: () => void }) {
  const t = () => props.x.t;
  const text = signal(props.x.t.text);
  const doer = (): Doer => ({ by: t().by, ...(t().agent === undefined ? {} : { agent: t().agent }) });
  const who = signal<Doer>(doer());
  const edit = () => {
    text.set(t().text);
    who.set(doer());
    props.onEdit();
  };
  const save = () => text().trim() && props.onSave(text().trim(), who());
  return (
    <If
      when={props.editing}
      else={
        <ActRow title="待办" first={props.first} top acts={[{ label: "修改", name: `修改：${t().text}`, onPress: edit }]}>
          <Toggle
            pressed={!!t().doneAt}
            onChange={(e: { pressed: boolean }) => props.onDone(e.pressed)}
            accessibilityLabel={`做完了：${t().text}`}
            hitSlop={8}
            class="items-center justify-center"
            style={{ width: 20, height: 20, flexShrink: 0, borderRadius: token("radius-pill") }}
            hoverStyle={{ backgroundColor: token("muted") }}
            focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
          >
            <Glyph status={t().doneAt ? "done" : "planned"} size={16} />
          </Toggle>
          <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
            <Text style={{ ...type.body, color: t().doneAt ? token("muted-foreground") : token("foreground") }}>{t().text}</Text>
            <Text style={{ ...type.caption, color: token("muted-foreground") }}>{[props.from, todoLine(t(), authorIn(props.s, "agent"), props.s.now)].filter(Boolean).join(" · ")}</Text>
          </View>
        </ActRow>
      }
    >
      <View class="gap-3" style={{ paddingVertical: 12, borderTopWidth: props.first ? 0 : 1, borderColor: token("border") }}>
        <View class="flex-row">
          <TextField grow max={TODO_MAX} label="改这一件" placeholder="要做什么" value={text()} onChange={(v) => text.set(v)} onSubmit={save} />
        </View>
        <WhoDoes s={props.s} agents={props.agents} usual={props.agents.includes(props.usual ?? "") ? props.usual : props.agents[0]} value={who()} onChange={(x) => who.set(x)} />
        <View class="flex-row items-center gap-2">
          <Button small label="保存" kind="primary" onPress={save} />
          <Button small label="删掉" kind="danger" onPress={props.onRemove} />
          <Button small label="取消" kind="quiet" onPress={props.onCancel} />
        </View>
      </View>
    </If>
  );
}

const OWN: { plugin: OwnPlugin; icon: IconName }[] = [{ plugin: "todo", icon: "todos" }];

/** One plugin, hung or not. `still`: the project is put away, and nothing changes there. */
function Hung(props: { icon: IconName; name: string; line: string; /** What it has of its own there. */ own?: string; /** That is what is not well. */ off?: boolean; onOwn?: () => void; on: boolean; first?: boolean; still: boolean; /** It hangs there, and is private. */ private?: boolean; onPrivate: (to: boolean) => void; /** To hang it, or take it off; none for what is always there. */ label?: string; onPress?: () => void }) {
  const screens = itemScreens();
  const acts = () => [
    !!props.onOwn && { label: ownWord(!!props.own), name: nameThen(props.name, ownWord(!!props.own)), onPress: () => props.onOwn?.() },
    props.on && { label: privateWord(!props.private), name: nameThen(props.name, privateWord(!props.private)), onPress: () => props.onPrivate(!props.private) },
    !!props.label && { label: props.label, onPress: () => props.onPress?.() },
  ];
  return (
    <ActRow title={props.name} first={props.first} acts={screens && !props.still ? acts() : []}>
      <Icon name={props.icon} />
      {/* What can be done goes under what it is where both do not fit beside each other. */}
      <View class="flex-1 flex-row flex-wrap items-center gap-3" style={{ minWidth: 0 }}>
        <View class="gap-1" style={{ flexGrow: 1, flexShrink: 1, flexBasis: 180, minWidth: 0 }}>
          <View class="flex-row flex-wrap items-center gap-2">
            <Text style={{ ...type.body, color: props.on ? token("foreground") : token("muted-foreground") }}>{props.name}</Text>
            <If when={props.private}>
              <Tag text="私密" />
            </If>
          </View>
          <Text style={{ ...type.caption, color: token("muted-foreground") }}>{props.line}</Text>
          <If when={props.own}>{(t) => <Text accessibilityLiveRegion="polite" style={{ ...type.caption, color: props.off ? token("destructive") : token("muted-foreground") }}>{t()}</Text>}</If>
        </View>
        <If when={!screens && !props.still}>
          <View class="flex-row flex-wrap items-center gap-3">
            <If when={props.onOwn}>{(go) => <TextLink label={ownWord(!!props.own)} name={nameThen(props.name, ownWord(!!props.own))} onPress={() => go()()} />}</If>
            <If when={props.on}>
              <TextLink label={privateWord(!props.private)} name={nameThen(props.name, privateWord(!props.private))} onPress={() => props.onPrivate(!props.private)} />
            </If>
            <If when={props.label}>{(label) => <TextLink label={label()} onPress={props.onPress} />}</If>
          </View>
        </If>
      </View>
    </ActRow>
  );
}

/** What hangs on a project and what could: pa-home's own plugins, and those of the agents that take part. Its notes are none of them: they are always there. */
export function MountsCard(props: { desk: Desk; p: ProjectView; held: Held; /** What one is given there is being filled in, at first (a design frame). */ own?: string }) {
  /** Of which one, by what `ofGiven` calls it. */
  const filling = signal<string | null>(props.own ?? null);
  const s = () => props.desk.snapshot() as Snapshot;
  const own = (plugin: OwnPlugin) => props.p.mounts.find((m) => m.plugin === plugin);
  const notes = () => props.p.mounts.find((m) => m.plugin === "memory");
  /** Every agent begins with what is written about the owner. */
  const open = () => props.p.kind === "owner" && notes()?.private === false;
  const under = () => {
    const m = todoMount(props.p);
    if (!m) return "没挂。挂上就能在这里记要做的事";
    const n = m.items.filter((t) => !t.doneAt).length;
    return n ? `${n} 件没做完` : "没有要做的";
  };
  const hide = (m: OnProject, to: boolean, name = "") => holdPrivate(props.desk, props.held, props.p, m, to, name);
  /** `name`: what one that an agent was given is called. */
  const set = (m: { plugin: OwnPlugin } | GivenPlugin, to: boolean, name = "") => {
    const { id } = props.p;
    const say = (verb: string) => mountThen(verb, m.plugin === "todo" ? m : { plugin: m.plugin, name });
    const what = say(to ? "挂上" : "卸下");
    const { desk } = props;
    props.held.start(what, async () => {
      const r = await desk.command({ kind: "plugin_mount", project: id, ...m, on: to });
      return r.ok ? (to ? say("挂上了") : `${say("卸下了")}${m.plugin === "todo" ? "，里面的都留着" : "，在这个项目里用不了它了"}`) : { failed: `没${what}：${refusalWord(r)}` };
    });
  };
  return (
    <Card gap={0}>
      <CardHead icon="plugins" title="挂着的插件" />
      <View style={{ paddingTop: 4 }}>
        <Hung icon="memory" name={mountThen("", { plugin: "memory" })} line={open() ? "读过外来内容的 agent 也能直接写进来，而每个 agent 每次开始都会读它" : props.p.kind === "home" && notes()?.private ? "一直都在；关于联系人和群的那几篇不算私密" : "一直都在"} on first still={!!props.p.archivedAt} private={notes()?.private} onPrivate={(to) => hide({ plugin: "memory" }, to)} />
        <Each of={OWN} key={(x) => x.plugin}>
          {(x) => (
            <Hung icon={x().icon} name={mountThen("", x())} line={under()} on={!!own(x().plugin)} still={!!props.p.archivedAt} private={own(x().plugin)?.private} onPrivate={(to) => hide({ plugin: x().plugin }, to)} label={mountThen(own(x().plugin) ? "卸下" : "挂上", x())} onPress={() => set({ plugin: x().plugin }, !own(x().plugin))} />
          )}
        </Each>
        <Each of={hangable(s(), props.p)} key={ofGiven}>
          {(x) => (
            <>
              <Hung own={x().ownLine} off={ownOff(x())} onOwn={x().on && filling() !== ofGiven(x()) && (x().takes.more || x().takes.names.length) ? () => filling.set(ofGiven(x())) : undefined} icon="plugins" name={x().name} line={x().on ? x().line : `没挂 · ${x().line}`} on={x().on} still={!!props.p.archivedAt} private={x().private} onPrivate={(to) => hide(x().m, to, x().name)} label={mountThen(x().on ? "卸下" : "挂上", { plugin: x().m.plugin, name: x().name })} onPress={() => set(x().m, !x().on, x().name)} />
              <If when={x().on && !props.p.archivedAt && filling() === ofGiven(x())}>
                <OwnValues x={x()} p={props.p} desk={props.desk} onDone={() => filling.set(null)} />
              </If>
            </>
          )}
        </Each>
      </View>
      <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: 8 }}>agent 也会自己挂上和卸下，日志里看得到，也能在那里撤销</Text>
      <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: 4 }}>标着「私密」的，agent 读过外来的内容（别人或 worker 的话、网页、外部工具的结果）以后要往里写，会先问你</Text>
    </Card>
  );
}
