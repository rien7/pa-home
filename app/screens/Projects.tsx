// 项目: what agents work on over many sessions, each with notes of its own and
// where it stands. First what is about the owner (我), then the projects of the
// owner's making, then those put away. One opens as a page of its own: where
// it stands, which the owner and the agents write over each other, what there is
// to do, its notes, where the owner's own lines are marked, and which plugins
// hang on it. An agent's own project is under 记忆.
import { type ScrollRef, signal, Text, token, View } from "nsh";

import { Button, Card, CardHead, Choices, Face, Field, Icon, ListRow, Page, PageHead, phone, Tag, TextField, Action, Actions, Toggles, type } from "../components";
import type { AgentView, GivenPlugin, ProjectView, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import type { Hosts } from "../data/hosts";
import { awayOf, hostOf } from "../data/ids";
import { fieldWord, inHand, projectLine, projectName, refusalWord, todoMount, todosFor, standsNow, untouched } from "../data/words";
import { HeldBar, type Held, heldChange } from "./hold";
import { NotesView } from "./Memory";
import { Quiet, type Scope } from "./parts";
import { MountsCard, TodoCard } from "./Todos";

/** `project` absent: a new one, on the computer `host` (by its key). */
type Form = { project?: string; host: string; name: string; agents: string[]; cwd: string };

const HERE = "here";
const membersOf = (s: Snapshot, p: ProjectView) => s.agents.filter((a) => p.agents.includes(a.id));

export function ProjectsPage(props: { desk: Desk; hosts?: Hosts; scope: Scope; /** The one that is open, by id. */ open?: string; /** A form open at first (a design frame). */ form?: Partial<Form>; /** Where the open one stands is being written, at first (a design frame). */ writing?: boolean; /** The item of its 待办 that is being changed, at first (a design frame). */ editing?: string; onOpen: (id?: string) => void; /** To the page of a plugin an agent was given, where its values are. */ onPlugin?: (m: GivenPlugin) => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const held = heldChange();
  const form = signal<Form | null>(props.form ? { host: "", name: "", agents: [], cwd: "", ...props.form } : null);
  const open = () => (props.open ? s().projects.find((p) => p.id === props.open) : undefined);
  const saved = (id?: string) => {
    form.set(null);
    if (id) props.onOpen(id);
  };
  const create = () => {
    const at = props.scope === "all" ? "" : hostOf(props.scope)[0];
    form.set({ host: at, name: "", agents: props.scope === "all" ? [] : [props.scope], cwd: "" });
  };
  return (
    <If when={open()} else={<List desk={props.desk} hosts={props.hosts} scope={props.scope} held={held} form={form()} onForm={(f) => form.set(f)} onNew={create} onSaved={saved} onOpen={props.onOpen} />}>
      {(p) => <ProjectPage desk={props.desk} hosts={props.hosts} p={p()} held={held} writing={props.writing} onPlugin={props.onPlugin} at={props.scope === "all" ? undefined : props.scope} editing={props.editing} form={form()} onForm={(f) => form.set(f)} onSaved={() => saved()} onBack={() => (form.set(null), props.onOpen())} />}
    </If>
  );
}

function List(props: { desk: Desk; hosts?: Hosts; scope: Scope; held: Held; form: Form | null; onForm: (f: Form | null) => void; onNew: () => void; onSaved: (id?: string) => void; onOpen: (id: string) => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const mine = () => s().projects.filter((p) => p.kind !== "home" && (props.scope === "all" || p.agents.includes(props.scope)));
  const owner = () => mine().filter((p) => p.kind === "owner");
  const going = () => mine().filter((p) => p.kind === "project" && !p.archivedAt);
  const away = () => mine().filter((p) => p.kind === "project" && p.archivedAt);
  const row = (p: () => ProjectView) => (
    <ListRow inCard onPress={() => props.onOpen(p().id)}>
      <View style={{ paddingTop: 2 }}>
        <Icon name={p().kind === "owner" ? "contacts" : "projects"} />
      </View>
      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
        <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{projectName(p())}</Text>
        <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 2 }}>{projectLine(p(), s())}</Text>
      </View>
      <If when={untouched(p())}>
        <Tag tone="wait" text="可能过时" />
      </If>
      <If when={p().kind === "project" && p().open}>
        <Tag tone="live" text="开着" />
      </If>
      <If when={p().kind === "project"}>
        <View class="flex-row gap-1" accessibilityLabel={membersOf(s(), p()).map((a) => a.name).join("、")}>
          <Each of={membersOf(s(), p())} key={(a) => a.id}>
            {(a) => <Face tone={a().tone} look={a().look} mood="idle" size={20} />}
          </Each>
        </View>
      </If>
    </ListRow>
  );
  return (
    <Page>
      <PageHead title="项目" sub="要做一阵子的事，各有各的笔记和现状；参与的 agent 每次开始都看得到有哪些">
        <If when={!props.form}>
          <Button kind="primary" label="新项目" onPress={props.onNew} />
        </If>
      </PageHead>
      <HeldBar held={props.held} />
      <View class="gap-4" style={{ width: "100%", maxWidth: 760 }}>
        <If when={props.form && !props.form.project ? props.form : null}>
          {(f) => (
            <Card gap={16}>
              <CardHead title="新项目" />
              <ProjectForm desk={props.desk} hosts={props.hosts} form={f()} onForm={props.onForm} onSaved={props.onSaved} />
            </Card>
          )}
        </If>
        <Card gap={0}>
          <Each of={owner()} key={(p) => p.id}>{row}</Each>
        </Card>
        <Card gap={0}>
          <CardHead title="在做的" count={going().length || undefined} />
          <If when={going().length} else={<Quiet text="还没有。一件事要分好几次做、或者几个 agent 一起做，就给它建一个" />}>
            <View style={{ paddingTop: 4 }}>
              <Each of={going()} key={(p) => p.id}>{row}</Each>
            </View>
          </If>
        </Card>
        <If when={away().length}>
          <Card gap={0}>
            <CardHead title="收起来的" count={away().length} />
            <View style={{ paddingTop: 4 }}>
              <Each of={away()} key={(p) => p.id}>{row}</Each>
            </View>
          </Card>
        </If>
      </View>
    </Page>
  );
}

function ProjectPage(props: { desk: Desk; hosts?: Hosts; p: ProjectView; held: Held; writing?: boolean; onPlugin?: (m: GivenPlugin) => void; /** The agent in view, by id. */ at?: string; editing?: string; form: Form | null; onForm: (f: Form | null) => void; onSaved: () => void; onBack: () => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const p = () => props.p;
  const owner = () => p().kind === "owner";
  const sub = () => (owner() ? "关于你的事。每个 agent 开始时都会读，也会把听到的记在这里" : [membersOf(s(), p()).map((a) => a.name).join("、") || "还没有 agent 参与", p().archivedAt ? "收起来了，agent 看不到它" : inHand(s(), p()), p().cwd ? `worker 在 ${p().cwd} 干活` : ""].filter(Boolean).join(" · "));
  /** Who wrote a line that does not say it. */
  const writer = () => (!owner() && membersOf(s(), p()).length === 1 ? membersOf(s(), p())[0]!.name : "agent");
  const notes = () => p().mounts.find((m) => m.plugin === "memory");
  // What is the owner's to do elsewhere is there also when nothing of their own is.
  const toDo = () => (
    <If when={todoMount(p()) || (owner() && todosFor(s(), p()).length)}>
      <TodoCard desk={props.desk} p={p()} held={props.held} at={props.at} editing={props.editing} />
    </If>
  );
  const away = () => {
    const { id, name } = p();
    const { desk } = props;
    props.held.start(`收起「${name}」`, async () => {
      const r = await desk.command({ kind: "project_archive", project: id });
      return r.ok ? `收起了「${name}」，笔记都还在，随时能拿回来` : { failed: `没收起「${name}」：${refusalWord(r)}` };
    });
  };
  const back = () => {
    const { id, name } = p();
    const { desk } = props;
    props.held.start(`拿回「${name}」`, async () => {
      const r = await desk.command({ kind: "project_restore", project: id });
      return r.ok ? `「${name}」回来了` : { failed: `没拿回「${name}」：${refusalWord(r)}` };
    });
  };
  let page: ScrollRef | undefined;
  const change = () => {
    props.onForm({ project: p().id, host: hostOf(p().id)[0], name: p().name, agents: p().agents, cwd: p().cwd ?? "" });
    // The form is at the top, and on a phone what opens it is at the end.
    if (phone()) page?.scrollTo({ y: 0, animated: true });
  };
  return (
    <Page onScroller={(r) => (page = r)}>
      <If when={!phone()}>
        <View class="flex-row"><Action lead="back" edge="start" label="项目" name="回到项目" onPress={props.onBack} /></View>
      </If>
      <PageHead title={projectName(p())} sub={sub()}>
        <If when={!owner() && !phone()}>
          <Actions buttons>
            <If when={!p().archivedAt} else={<Button small label="拿回来" onPress={back} />}>
              <Button small label="改名字、agent 和目录" onPress={change} />
              <Button small label="收起来" onPress={away} />
            </If>
          </Actions>
        </If>
      </PageHead>
      <HeldBar held={props.held} />
      <If when={props.form?.project === p().id ? props.form : null}>
        {(f) => (
          <View style={{ width: "100%", maxWidth: 760 }}>
            <Card gap={16}>
              <ProjectForm desk={props.desk} hosts={props.hosts} form={f()} onForm={props.onForm} onSaved={props.onSaved} />
            </Card>
          </View>
        )}
      </If>
      <Each of={[p().id]} key={(id) => id}>
        {(id) => (
          <NotesView desk={props.desk} project={id()} summary={notes()} name={writer()} title={projectName(p())} shared={owner() ? "owner" : "project"} stands={standsNow(p())} writing={props.writing} aside={<MountsCard desk={props.desk} p={p()} held={props.held} onPlugin={props.onPlugin} />}>
            {toDo()}
          </NotesView>
        )}
      </Each>
      {/* On a phone, after what it is about. While it is being changed the form has its own. */}
      <If when={phone() && !owner() && props.form?.project !== p().id}>
        <View class="gap-2">
          <If when={!p().archivedAt} else={<Button large label="拿回来" onPress={back} />}>
            <Button large label="改名字、agent 和目录" onPress={change} />
            <Button large label="收起来" onPress={away} />
          </If>
        </View>
      </If>
    </Page>
  );
}

function ProjectForm(props: { desk: Desk; hosts?: Hosts; form: Form; onForm: (f: Form | null) => void; onSaved: (id?: string) => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const f = () => props.form;
  const error = signal<{ at: "name" | "agents" | "cwd" | "all"; text: string } | null>(null);
  const at = (x: string) => (error()?.at === x ? error()!.text : null);
  const set = (more: Partial<Form>) => {
    error.set(null);
    props.onForm({ ...f(), ...more });
  };
  const several = () => (props.hosts?.all() ?? []).filter((h) => h.desk.link() === "live");
  /** A project is on one computer, and so are its agents. */
  const there = (): AgentView[] => s().agents.filter((a) => hostOf(a.id)[0] === f().host && !awayOf(a));
  const save = async () => {
    const name = f().name.trim();
    if (!name) return error.set({ at: "name", text: "要有个名字" });
    // Where a new one is made is told by its agents.
    if (!f().project && !f().agents.length) return error.set({ at: "agents", text: "至少选一个" });
    const r = await props.desk.command({ kind: "project_save", ...(f().project ? { project: f().project } : {}), name, agents: f().agents, ...(f().cwd.trim() ? { cwd: f().cwd.trim() } : {}) });
    if (r.ok) return props.onSaved(r.project);
    error.set(r.code === "taken" ? { at: "name", text: "已经有项目叫这个名字了，收起来的也算" } : r.field === "cwd" ? { at: "cwd", text: fieldWord("cwd") } : { at: "all", text: `没存上：${refusalWord(r)}` });
  };
  return (
    <>
      <If when={!f().project && several().length > 1}>
        <Field label="在哪台电脑">
          <Choices label="在哪台电脑" items={several().map((h) => ({ id: h.key || HERE, label: h.name }))} value={f().host || HERE} onChange={(id) => set({ host: id === HERE ? "" : id, agents: [] })} />
        </Field>
      </If>
      <Field label="名字" error={at("name")} hint="agent 靠名字认出你说的是哪件事">
        <TextField grow placeholder="比如 老房翻新" label="名字" value={f().name} onChange={(v) => set({ name: v })} onSubmit={() => void save()} />
      </Field>
      <Field label="谁参与" error={at("agents")} hint={f().project ? "去掉的 agent 就看不到它了，笔记不动" : "只有它们看得到这个项目"}>
        <Toggles label="谁参与" items={there().map((a) => ({ id: a.id, label: a.name, lead: <Face tone={a.tone} look={a.look} mood="idle" size={20} /> }))} on={f().agents} onChange={(id, on) => set({ agents: on ? [...f().agents, id] : f().agents.filter((x) => x !== id) })} />
      </Field>
      <Field label="目录（可不填）" error={at("cwd")} hint="为它派出去的 worker 在这里读写文件。留空就在各个 agent 自己的目录里">
        <TextField grow placeholder="~/work" label="目录" value={f().cwd} onChange={(cwd) => set({ cwd })} onSubmit={() => void save()} />
      </Field>
      <If when={at("all")}>
        <Text style={{ ...type.caption, color: token("destructive") }} accessibilityLiveRegion="polite">
          {at("all")}
        </Text>
      </If>
      <View class="flex-row items-center gap-4">
        <Button kind="primary" label={f().project ? "存下" : "建好"} onPress={() => void save()} />
        <Button kind="secondary" label="取消" onPress={() => props.onForm(null)} />
      </View>
    </>
  );
}
