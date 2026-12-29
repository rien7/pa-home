// 待办 of one project, and which plugins hang on it. Each item says who does
// it, the owner or an agent; the owner writes, changes, finishes and removes
// any of them, an agent only says that one of the owner's is done. On 我 are
// also those the owner is to do in every project, each with where it is from.
import { signal, Text, token, View } from "nsh";
import { Toggle } from "nsh/base";

import { Button, Card, CardHead, Choices, Glyph, Icon, type IconName, Row, TextField, TextLink, type } from "../components";
import { type Command, type CommandResult, type OwnPlugin, type ProjectView, type Snapshot, TODO_MAX, type TodoBy } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { authorIn, mountWord, packageName, projectName, refusalWord, todoByWord, type TodoItem, todoLine, todoMount, todosFor } from "../data/words";
import type { Held } from "./hold";
import { Failed, Quiet } from "./parts";

const BY: { id: TodoBy; label: string }[] = [
  { id: "owner", label: todoByWord.owner },
  { id: "agent", label: todoByWord.agent },
];
const keyOf = (x: TodoItem) => `${x.p.id}/${x.t.id}`;
const refused = (r: Extract<CommandResult, { ok: false }>) => (r.code === "too_much" ? "没做完的太多了，先做完或者删掉一些" : r.code === "invalid" ? `最多 ${TODO_MAX} 个字` : refusalWord(r));

export function TodoCard(props: { desk: Desk; p: ProjectView; held: Held; /** One is being changed, at first (a design frame). */ editing?: string }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const mine = () => props.p.kind === "owner";
  const all = () => todosFor(s(), props.p);
  const open = () => all().filter((x) => !x.t.doneAt);
  const done = () => all().filter((x) => x.t.doneAt);
  const more = () => todoMount(props.p)?.more ?? 0;
  const showDone = signal(false);
  const adding = signal("");
  const by = signal<TodoBy>("owner");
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
    if (text && (await send({ kind: "todo_add", project: props.p.id, text, by: by() }, "没加上"))) adding.set("");
  };
  const remove = ({ p, t }: TodoItem) => {
    editing.set(null);
    const { id: project } = p;
    props.held.start(`删掉待办「${t.text}」`, async () => {
      const r = await props.desk.command({ kind: "todo_remove", project, todo: t.id, version: t.version });
      return r.ok ? `删掉了「${t.text}」` : `没删掉「${t.text}」：${refused(r)}`;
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
      onSave={async (text, who) => {
        const { p, t } = x();
        if ((text === t.text && who === t.by) || (await send({ kind: "todo_change", project: p.id, todo: t.id, version: t.version, text, by: who }, "没改成"))) editing.set(null);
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
            <Choices label="谁来做" items={BY} value={by()} onChange={(x) => by.set(x as TodoBy)} />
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

function Item(props: { x: TodoItem; s: Snapshot; from?: string; first: boolean; editing: boolean; onDone: (done: boolean) => void; onEdit: () => void; onCancel: () => void; onSave: (text: string, by: TodoBy) => void; onRemove: () => void }) {
  const t = () => props.x.t;
  const text = signal(props.x.t.text);
  const by = signal<TodoBy>(props.x.t.by);
  const edit = () => {
    text.set(t().text);
    by.set(t().by);
    props.onEdit();
  };
  const save = () => text().trim() && props.onSave(text().trim(), by());
  return (
    <If
      when={props.editing}
      else={
        <Row first={props.first} top>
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
          <TextLink label="修改" name={`修改：${t().text}`} onPress={edit} />
        </Row>
      }
    >
      <View class="gap-3" style={{ paddingVertical: 12, borderTopWidth: props.first ? 0 : 1, borderColor: token("border") }}>
        <View class="flex-row">
          <TextField grow max={TODO_MAX} label="改这一件" placeholder="要做什么" value={text()} onChange={(v) => text.set(v)} onSubmit={save} />
        </View>
        <Choices label="谁来做" items={BY} value={by()} onChange={(x) => by.set(x as TodoBy)} />
        <View class="flex-row items-center gap-2">
          <Button small label="保存" kind="primary" onPress={save} />
          <Button small label="删掉" kind="danger" onPress={props.onRemove} />
          <Button small label="取消" kind="quiet" onPress={props.onCancel} />
        </View>
      </View>
    </If>
  );
}

const OWN: { plugin: OwnPlugin; icon: IconName }[] = [
  { plugin: "memory", icon: "memory" },
  { plugin: "todo", icon: "todos" },
];

/** What hangs on a project: pa-home's own plugins, on or off, and those an agent brought. */
export function MountsCard(props: { desk: Desk; p: ProjectView; held: Held }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const on = (plugin: OwnPlugin) => props.p.mounts.find((m) => m.plugin === plugin);
  const others = () => props.p.mounts.flatMap((m) => (m.plugin === "server" ? [m.name] : m.plugin === "package" ? [packageName(s(), m.name)] : []));
  /** The notes about the owner and an agent's own are always there. */
  const fixed = (plugin: OwnPlugin) => plugin === "memory" && props.p.kind !== "project";
  const under = (plugin: OwnPlugin) => {
    const m = on(plugin);
    if (!m) return plugin === "todo" ? "没挂。挂上就能在这里记要做的事" : "没挂。写过的都留着，挂上就回来";
    if (m.plugin === "todo") return ((n) => (n ? `${n} 件没做完` : "没有要做的"))(m.items.filter((t) => !t.doneAt).length);
    return fixed(plugin) ? "一直都在" : m.plugin === "memory" && m.lines ? `${m.notes} 份笔记 · ${m.lines} 条` : "还没写什么";
  };
  const set = (plugin: OwnPlugin, to: boolean) => {
    const { id } = props.p;
    const what = `${to ? "挂上" : "卸下"}${mountWord[plugin]}`;
    props.held.start(what, async () => {
      const r = await props.desk.command({ kind: "plugin_mount", project: id, plugin, on: to });
      return r.ok ? (to ? `挂上了${mountWord[plugin]}` : `卸下了${mountWord[plugin]}，里面的都留着`) : `没${what}：${refusalWord(r)}`;
    });
  };
  return (
    <Card gap={0}>
      <CardHead icon="plugins" title="挂着的插件" />
      <View style={{ paddingTop: 4 }}>
        <Each of={OWN} key={(x) => x.plugin}>
          {(x, i) => (
            <Row first={i() === 0}>
              <Icon name={x().icon} />
              <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                <Text style={{ ...type.body, color: on(x().plugin) ? token("foreground") : token("muted-foreground") }}>{mountWord[x().plugin]}</Text>
                <Text style={{ ...type.caption, color: token("muted-foreground") }}>{under(x().plugin)}</Text>
              </View>
              <If when={!fixed(x().plugin) && !props.p.archivedAt}>
                <TextLink label={`${on(x().plugin) ? "卸下" : "挂上"}${mountWord[x().plugin]}`} onPress={() => set(x().plugin, !on(x().plugin))} />
              </If>
            </Row>
          )}
        </Each>
        <Each of={others()} key={(name) => name}>
          {(name) => (
            <Row>
              <Icon name="plugins" />
              <Text class="flex-1" style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{name()}</Text>
            </Row>
          )}
        </Each>
      </View>
      <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: 8 }}>agent 也会自己挂上和卸下，日志里看得到，也能在那里撤销</Text>
    </Card>
  );
}
