// 记忆: one agent's notes, line by line, each with where it came from and what
// it said before. What the memory's health finds comes first, each with what
// settles it. The owner edits or removes a line; the change is held five
// seconds with 撤回 before it goes, and fails as a whole if the note changed
// meanwhile. Across all agents the page is a list to pick one. A project's
// page (`Projects.tsx`) has its notes in the same form, `NotesView`.
import { effect, signal, Text, token, View } from "nsh";

import { Label, Meta, Views, Bracket, Button, Card, CardHead, col, cols, Face, Glyph, ListRow, Meter, narrow, Page, PageHead, phone, Row, Screens, Tag, TextField, Action, type, Versions } from "../components";
import { type MemoryEdit, type MemoryFinding, type MemoryLine, type MemoryNote, type MemoryView, type MemoryWriter, type ProjectView, SELF_NOTE, SELF_SINCE, type Snapshot, STATUS_MAX, STATUS_NOTE } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, type Author, authorIn, dayWord, findingWord, hm, lineById, lineSource, nameThen, noteName, refusalWord, SELF_WORD, textLines, todoMount, untouchedWord, well, writerWord } from "../data/words";
import { HeldBar, heldChange, stillSo } from "./hold";
import { Quiet, type Scope } from "./parts";
import { MountsCard, TodoCard } from "./Todos";

const HOLD = 5;
/** The note read first; the kit makes it with its first line. */
const ENTRY = "MEMORY.md";
const FILTERS = ["全部", "它记下的", "你改的", "整理时改的"] as const;
const FILTER_KIND: (MemoryWriter | null)[] = [null, "turn", "owner", "job"];

const when = (ms: number, now: number) => `${dayWord(ms, now)} ${hm(ms)}`;
const lineKey = (note: string, l: MemoryLine) => `${note}#${l.index}`;

export function MemoryPage(props: { desk: Desk; scope: Scope; onScope: (id: string) => void }) {
  return (
    <If when={props.scope !== "all"} else={<AllAgents desk={props.desk} onScope={props.onScope} />}>
      <AgentMemory desk={props.desk} agent={props.scope} />
    </If>
  );
}

/** All agents: each one's notes in a line, to pick one. */
function AllAgents(props: { desk: Desk; onScope: (id: string) => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  return (
    <Page>
      <PageHead title="记忆" sub="每个 agent 各记各的；选一个看它记了什么、从哪来" />
      <Card gap={0}>
        <Each of={s().agents} key={(a) => a.id}>
          {(a) => {
            const m = () => s().memory.find((x) => x.agent === a().id);
            return (
              <ListRow inCard onPress={() => props.onScope(a().id)}>
                <Face tone={a().tone} mood={well(a()) ? "idle" : "offline"} size={28} />
                <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                  <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{a().name}</Text>
                  <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>
                    {!m()
                      ? "读不到它的记忆"
                      : m()?.lines
                        ? `${m()!.lines} 条 · ${m()!.notes} 份笔记 · 最近改动 ${m()!.updatedAt ? when(m()!.updatedAt!, s().now) : "—"}`
                        : "还没有记下什么"}
                  </Text>
                </View>
                <If when={m()?.findings}>
                  <Tag tone="wait" text={`${m()!.findings} 处要看一眼`} />
                </If>
              </ListRow>
            );
          }}
        </Each>
      </Card>
    </Page>
  );
}

function AgentMemory(props: { desk: Desk; agent: string }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const name = () => agentOf(s(), props.agent)?.name ?? props.agent;
  const summary = () => s().memory.find((m) => m.agent === props.agent);
  /** Its notes are those of a project of its own. */
  const home = () => s().projects.find((p) => p.kind === "home" && p.agents[0] === props.agent);
  const held = heldChange(HOLD);
  return (
    <Page>
      <PageHead
        title="记忆"
        sub={
          summary()?.lines
            ? `${name()} · ${summary()!.lines} 条 · ${summary()!.notes} 份笔记 · 最近改动 ${summary()!.updatedAt ? when(summary()!.updatedAt!, s().now) : "—"}`
            : `${name()} · 还没有记下什么`
        }
      />
      <HeldBar held={held} />
      <Each of={[home()?.id ?? ""]} key={(id) => id}>
        {(id) => (
          <NotesView desk={props.desk} project={id()} summary={summary()} name={name()} title="记忆" self={s().protocol >= SELF_SINCE} aside={<If when={home()}>{(p) => <MountsCard desk={props.desk} p={p()} held={held} />}</If>}>
            <If when={home() && todoMount(home()!) ? home() : null}>{(p) => <TodoCard desk={props.desk} p={p()} held={held} at={p().agents[0]} />}</If>
          </NotesView>
        )}
      </Each>
    </Page>
  );
}

/**
 * The notes of one project, to read and change. `name`: who the agent is that
 * writes in them, where a line does not say. `shared`: not an agent's own notes, but the owner's or those
 * of a project of the owner's making: there the owner writes lines too, and
 * where a project stands is apart. `self`: an agent's own, with who it is
 * (`SELF_NOTE`) apart, first.
 */
export function NotesView(props: { desk: Desk; project: string; summary?: { lines: number; updatedAt: number | null; findings: number }; name: string; title: string; shared?: "owner" | "project"; self?: boolean; /** What there is to say of where it stands. */ stands?: ProjectView["status"]; /** Where it stands is being written, at first (a design frame). */ writing?: boolean; /** Before the notes, and beside them: what else hangs on the project. */ children?: any; aside?: any }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const name = () => props.name;
  const author = () => authorIn(s(), props.name);
  const view = signal<MemoryView | null | undefined>(undefined);
  const picked = signal<string | null>(null);
  const filter = signal(0);
  const editing = signal<string | null>(null);
  const draft = signal("");
  const adding = signal("");

  const load = () => void props.desk.memory(props.project).then((v) => view.set(v));
  // Read again when what the summary says changes.
  effect(() => {
    void props.summary?.updatedAt;
    void props.summary?.findings;
    void props.summary?.lines;
    load();
  });

  const held = heldChange(HOLD);
  const hold = (what: string, edits: MemoryEdit[]) => {
    editing.set(null);
    const { desk, project } = props;
    held.start(
      what,
      async () => {
        const r = await desk.command({ kind: "memory_edit", project, edits });
        return r.ok ? `${what}，已经改好` : { failed: `没改成：${refusalWord(r)}` };
      },
      load,
    );
  };
  const setStatus = (text: string, version: number, done: () => void) => {
    const { desk, project } = props;
    held.start(
      text ? "改掉现状" : "清空现状",
      async () => {
        const r = await desk.command({ kind: "project_status", project, text, version });
        return r.ok ? "现状改好了" : { failed: `现状没改成：${r.code === "changed" ? "刚有人写了新的。你写的还在，看过新的再点「修改」" : refusalWord(r)}` };
      },
      (ok) => {
        load();
        if (ok) done();
      },
    );
  };
  /** A line of the owner's, at the end of a note. */
  const write = (key: string, given: string) => {
    const text = given.trim().replace(/^[-*]\s+/, "");
    if (!text) return false;
    hold(`写下「${text}」`, [{ key, index: 0, was: null, text: `- ${text}` }]);
    return true;
  };
  const add = () => {
    if (write(ENTRY, adding())) adding.set("");
  };

  const screens = phone() ? Screens() : null;
  const notes = () => (view()?.notes ?? []).filter((n) => !props.shared || n.key !== STATUS_NOTE);
  /** Those in the list: who it is has a card of its own. */
  const listed = () => notes().filter((n) => !props.self || n.key !== SELF_NOTE);
  const status = () => view()?.notes.find((n) => n.key === STATUS_NOTE);
  const self = () => view()?.notes.find((n) => n.key === SELF_NOTE);
  const findings = () => (view()?.findings ?? []).filter((f) => !props.shared || (f.path !== STATUS_NOTE && !f.lines?.some((l) => l.path === STATUS_NOTE)));
  /** In the order they are on the page: who it is first. */
  const all = () => [...(props.self && self() ? [self()!] : []), ...listed()].flatMap((n) => textLines(n).map((l) => ({ note: n, line: l })));
  const flagged = () => new Set(findings().flatMap((f) => (f.lines ?? []).map((l) => l.id)));
  const selected = () => all().find((x) => lineKey(x.note.key, x.line) === picked()) ?? (screens ? null : (all()[0] ?? null));
  const shown = (n: MemoryNote) => textLines(n).filter((l) => FILTER_KIND[filter()] === null || l.via?.kind === FILTER_KIND[filter()]);

  const remove = (n: MemoryNote, l: MemoryLine) => hold(`删掉「${l.text.replace(/^[-*]\s*/, "")}」`, [{ key: n.key, index: l.index, was: l.text, text: null }]);
  const keepOnly = (keep: { note: MemoryNote; line: MemoryLine }, others: { note: MemoryNote; line: MemoryLine }[]) =>
    hold(
      `只留「${keep.line.text.replace(/^[-*]\s*/, "")}」`,
      others.map((o) => ({ key: o.note.key, index: o.line.index, was: o.line.text, text: null })),
    );

  /** One line: beside the list, in its place, or on a phone a screen of its own. */
  const open = (key: string) => {
    picked.set(key);
    editing.set(null);
    screens?.open({
      title: props.shared ? "这一条" : "这条记忆",
      body: () => <If when={selected()} else={<Quiet text="这一条改过了，或者不在了" />}><View class="gap-4">{detail()}</View></If>,
      acts: () => {
        const x = selected();
        if (!x) return [];
        // The list has what is held, to take it back.
        if (editing() === lineKey(x.note.key, x.line)) return [{ label: "保存", tone: "strong", onPress: () => save(x) }, { label: "取消", onPress: () => editing.set(null), stay: true }];
        return [{ label: "改", onPress: () => edit(x), stay: true }, { label: "删掉", tone: "danger", onPress: () => remove(x.note, x.line) }];
      },
    });
  };
  type Line = { note: MemoryNote; line: MemoryLine };
  const edit = (x: Line) => {
    draft.set(x.line.text);
    editing.set(lineKey(x.note.key, x.line));
  };
  const save = (x: Line) => {
    const text = draft().trim();
    if (!text || text === x.line.text) return editing.set(null);
    hold(`把这条改成「${text.replace(/^[-*]\s*/, "")}」`, [{ key: x.note.key, index: x.line.index, was: x.line.text, text }]);
  };
  const detail = () => (
    <>
      <If when={selected()}>
        {(x) => (
          <LineDetail
            note={x().note}
            line={x().line}
            author={author()}
            now={s().now}
            editing={editing() === lineKey(x().note.key, x().line)}
            draft={draft()}
            onDraft={(v) => draft.set(v)}
            onEdit={() => edit(x())}
            onCancel={() => editing.set(null)}
            onSave={() => {
              save(x());
              screens?.close();
            }}
            onRemove={() => remove(x().note, x().line)}
          />
        )}
      </If>
      <If when={selected()}>{(x) => <NoteCard note={x().note} author={author()} now={s().now} shared={props.shared} outside={!props.shared && !s().projects.some((p) => p.id === props.project && p.mounts.some((m) => m.plugin === "memory" && m.private))} />}</If>
    </>
  );

  return (
    <>
      <HeldBar held={held} />
      <If when={view() !== undefined} else={<Without {...props} text="正在读…" />}>
        <If when={view()} else={<Without {...props} text={props.shared ? "笔记读不到，daemon 那边出了问题" : nameThen(name(), "的记忆读不到，daemon 那边出了问题")} />}>
          <If when={all().length || props.shared || props.self} else={<Without {...props} text={nameThen(name(), "还没有记下什么。它觉得值得记的事会写在这里，每一条都能看到从哪来")} />}>
            <If when={narrow(960) && picked() && !screens} else={
              <View style={cols(960)}>
                <View class="gap-4" style={col(1.3, 960)}>
                  <If when={props.shared === "project"}>
                    <StatusCard note={status()} stands={props.stands} author={author()} now={s().now} writing={props.writing} onSave={setStatus} onStill={(at) => stillSo(props.desk, held, { id: props.project, name: props.title }, at, load)} />
                  </If>
                  <If when={props.self}>
                    <SelfCard note={self()} author={author()} now={s().now} picked={screens ? null : (selected()?.line ?? null)} onPick={(l) => open(lineKey(SELF_NOTE, l))} onAdd={(text) => write(SELF_NOTE, text)} />
                  </If>
                  {props.children}
                  <If when={findings().length}>
                    <Card gap={0}>
                      <CardHead title="要你看一眼" count={findings().length} />
                      <Each of={findings()} key={(f) => f.key}>
                        {(f, i) => <FindingBlock f={f()} first={i() === 0} notes={notes()} author={author()} now={s().now} onPick={open} onRemove={remove} onKeep={keepOnly} />}
                      </Each>
                    </Card>
                  </If>
                  <Card gap={0}>
                    <View class="flex-row items-center gap-3" style={{ paddingBottom: 8 }}>
                      <Text class="flex-1" style={{ ...type.body, fontWeight: "600", color: token("foreground"), minWidth: 28 }}>
                        {props.shared ? "笔记" : "全部"}
                      </Text>
                      <If when={!props.shared}>
                        <Views label="哪些" items={[...FILTERS]} on={filter()} onChange={(i) => filter.set(i)} />
                      </If>
                    </View>
                    <Each of={listed().filter((n) => shown(n).length)} key={(n) => n.key}>
                      {(n) => (
                        <View>
                          <View class="flex-row items-center gap-2" style={{ paddingTop: 12, paddingBottom: 4 }}>
                            <Label>{noteName(n())}</Label>
                            <Meta>{`${textLines(n()).length} 条`}</Meta>
                          </View>
                          <Each of={shown(n())} key={(l) => l.id ?? l.index}>
                            {(l) => (
                              <ListRow inCard selected={!screens && selected()?.line === l()} onPress={() => open(lineKey(n().key, l()))}>
                                <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                                  <Text style={{ ...type.body, color: token("foreground") }}>{l().text.replace(/^[-*]\s*/, "")}</Text>
                                  <Meta one>{lineSource(l(), author(), s().now)}</Meta>
                                </View>
                                <If when={flagged().has(l().id ?? "")}>
                                  <Glyph status="waiting" size={10} />
                                </If>
                                <If when={l().was.length}>
                                  <Tag text={`改过 ${l().was.length} 次`} />
                                </If>
                                <If when={l().protected}>
                                  <Tag text="固定" />
                                </If>
                              </ListRow>
                            )}
                          </Each>
                        </View>
                      )}
                    </Each>
                    <If when={!listed().some((n) => shown(n).length)}>
                      <Quiet text={props.shared === "owner" ? "写下 agent 都该知道的事：怎么称呼你、作息、忌口" : props.shared ? "写下它的要求和背景：预算、截止时间、找谁" : listed().some((n) => textLines(n).length) ? "这一类还没有" : nameThen(name(), "还没有记下什么。它觉得值得记的事会写在这里，每一条都能看到从哪来")} />
                    </If>
                    <If when={props.shared}>
                      <View class="gap-2" style={{ paddingTop: 12 }}>
                        <View class="flex-row items-center gap-2">
                          <TextField grow label="写一条" placeholder="写一条" value={adding()} onChange={(v) => adding.set(v)} onSubmit={add} />
                          <Button label="写下" onPress={add} />
                        </View>
                        <Meta>你写的标着「固定」，agent 要改会先问你</Meta>
                      </View>
                    </If>
                  </Card>
                  <If when={narrow(960)}>{props.aside}</If>
                </View>
                <If when={!narrow(960)}>
                  <View class="gap-4" style={col(1, 960)}>
                    {detail()}
                    {props.aside}
                  </View>
                </If>
              </View>
            }>
              <View class="gap-4">
                <View class="flex-row"><Action lead="back" edge="start" label={props.title} name={`回到${props.title}`} onPress={() => picked.set(null)} /></View>
                {detail()}
              </View>
            </If>
          </If>
        </If>
      </If>
    </>
  );
}

/** While the notes are not on screen: what is said instead, and what else there is of the project. */
function Without(props: { text?: string; children?: any; aside?: any }) {
  return (
    <>
      <If when={props.text}>
        <Quiet text={props.text!} />
      </If>
      <View style={cols(960)}>
        <View class="gap-4" style={col(1.3, 960)}>{props.children}</View>
        <View class="gap-4" style={col(1, 960)}>{props.aside}</View>
      </View>
    </>
  );
}

/**
 * 「它是谁」: who the agent is, line by line. A line opens as any other does;
 * the owner writes one more at the foot.
 */
function SelfCard(props: { note?: MemoryNote; author: Author; now: number; /** The line open beside the list. */ picked: MemoryLine | null; onPick: (l: MemoryLine) => void; /** False: there was nothing to write. */ onAdd: (text: string) => boolean }) {
  const adding = signal("");
  const lines = () => (props.note ? textLines(props.note) : []);
  const add = () => {
    if (props.onAdd(adding())) adding.set("");
  };
  return (
    <Card gap={0}>
      <CardHead title={SELF_WORD.title} count={lines().length || undefined} />
      <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: 4, paddingBottom: 4 }}>{SELF_WORD.about}</Text>
      <If when={lines().length} else={<Quiet text={SELF_WORD.empty} />}>
        <Each of={lines()} key={(l) => l.id ?? l.index}>
          {(l) => (
            <ListRow inCard selected={props.picked === l()} onPress={() => props.onPick(l())}>
              <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                <Text style={{ ...type.body, color: token("foreground") }}>{l().text.replace(/^[-*]\s*/, "")}</Text>
                <Meta one>{lineSource(l(), props.author, props.now)}</Meta>
              </View>
              <If when={l().was.length}>
                <Tag text={`改过 ${l().was.length} 次`} />
              </If>
              <If when={l().protected}>
                <Tag text="固定" />
              </If>
            </ListRow>
          )}
        </Each>
      </If>
      <View class="flex-row items-center gap-2" style={{ paddingTop: 12 }}>
        <TextField grow label={`给「${SELF_WORD.title}」写一条`} placeholder="写一条" value={adding()} onChange={(v) => adding.set(v)} onSubmit={add} />
        <Button label="写下" onPress={add} />
      </View>
    </Card>
  );
}

/**
 * Where a project stands, as it was written last. Whoever writes it writes all
 * of it: the owner here, an agent with a tool of its own.
 */
function StatusCard(props: { note?: MemoryNote; stands?: ProjectView["status"]; /** It is still as it was written then. */ onStill: (at: number) => void; author: Author; now: number; writing?: boolean; /** `done`: it is there now. */ onSave: (text: string, version: number, done: () => void) => void }) {
  const lines = () => (props.note?.lines ?? []).filter((l) => l.kind !== "blank");
  const whole = () => (props.note?.lines ?? []).map((l) => l.text).join("\n").trim();
  const last = () => props.note?.revisions[0];
  const writing = signal(props.writing ?? false);
  const text = signal(props.writing ? whole() : "");
  /** What was written and taken back, or refused: there again with the next 改. */
  const kept = signal<string | null>(null);
  /** The version it is written on: one that comes meanwhile is not written over. */
  let on = props.note?.version ?? 0;
  const edit = () => {
    text.set(kept() ?? whole());
    on = props.note?.version ?? 0;
    writing.set(true);
  };
  const cancel = () => {
    kept.set(null);
    writing.set(false);
  };
  const save = () => {
    const now = text().trim();
    if (now === whole()) return cancel();
    kept.set(now);
    writing.set(false);
    props.onSave(now, on, () => kept.set(null));
  };
  return (
    <Card gap={8}>
      <CardHead title="现状" more={writing() ? undefined : lines().length ? "修改" : "写"} onMore={edit} />
      <If
        when={writing()}
        else={
          <If when={lines().length} else={<Quiet text="还没有人写。agent 打开它、事情有了变化，会把做到哪了写在这里" />}>
            <View class="gap-1" selectable>
              <Each of={lines()} key={(l) => l.index}>
                {(l) => <Text style={{ ...type.body, fontWeight: l().kind === "heading" ? "600" : "400", color: token("foreground") }}>{l().text.replace(/^#+\s*/, "")}</Text>}
              </Each>
            </View>
            <Meta>{`${nameThen(writerWord(last()?.by ?? "turn", props.author(last())), "写的")} · ${when(props.note?.updatedAt ?? 0, props.now)}${props.stands?.confirmed && !props.stands.stale ? ` · ${when(props.stands.confirmed, props.now)} 你说还是这样` : ""}`}</Meta>
            <If when={props.stands?.stale ? props.stands : null}>
              {(st) => (
                <View class="flex-row items-center gap-2">
                  <Glyph status="waiting" size={10} />
                  <Text style={{ ...type.caption, color: token("wait"), fontWeight: "600" }}>可能过时</Text>
                  <Text class="flex-1" style={{ ...type.caption, color: token("muted-foreground") }}>{untouchedWord(st())}</Text>
                  <Action label="还是这样" name="现状还是这样" onPress={() => props.onStill(props.note?.updatedAt ?? 0)} />
                </View>
              )}
            </If>
          </If>
        }
      >
        <TextField grow lines={5} max={STATUS_MAX} label="现状" placeholder="做到哪了，下一步是什么，在等谁" value={text()} onChange={(v) => text.set(v)} />
        <Meta>第一行会出现在项目列表里，agent 每次开始也看得到。它们以后会接着改，整篇换掉</Meta>
        <View class="flex-row items-center gap-2">
          <Button small label="保存" kind="primary" onPress={save} />
          <Button small label="取消" kind="secondary" onPress={cancel} />
        </View>
      </If>
    </Card>
  );
}

function FindingBlock(props: {
  f: MemoryFinding;
  first: boolean;
  notes: MemoryNote[];
  author: Author;
  now: number;
  onPick: (key: string) => void;
  onRemove: (n: MemoryNote, l: MemoryLine) => void;
  onKeep: (keep: { note: MemoryNote; line: MemoryLine }, others: { note: MemoryNote; line: MemoryLine }[]) => void;
}) {
  const w = () => findingWord(props.f, props.notes);
  const lines = () => (props.f.lines ?? []).map((l) => lineById(props.notes, l.id, l.path)).filter((x): x is { note: MemoryNote; line: MemoryLine } => !!x);
  const stale = () => (props.f.kind === "stale" ? props.notes.find((n) => n.key === props.f.path) : undefined);
  return (
    <View style={{ paddingTop: props.first ? 12 : 16, paddingBottom: 8, borderTopWidth: props.first ? 0 : 1, borderColor: token("border"), marginTop: props.first ? 0 : 4 }}>
      <View class="flex-row items-center gap-2" style={{ paddingBottom: 8 }}>
        <Glyph status="waiting" size={10} />
        <Text style={{ ...type.caption, color: token("wait"), fontWeight: "600" }}>{w().title}</Text>
        <Text class="flex-1" style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 2 }}>
          {w().sub}
        </Text>
      </View>
      <If when={props.f.kind === "duplicate" && lines().length > 1}>
        <Bracket>
          <Each of={lines()} key={(x) => `${x.note.key}#${x.line.index}`}>
            {(x) => (
              <View class="flex-row items-center gap-3">
                <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                  <Text style={{ ...type.body, color: token("foreground") }}>{x().line.text.replace(/^[-*]\s*/, "")}</Text>
                  <Meta one>{`${noteName(x().note)} · ${lineSource(x().line, props.author, props.now)}`}</Meta>
                </View>
                <Action
                  label="只留这条"
                  onPress={() =>
                    props.onKeep(
                      x(),
                      lines().filter((o) => o.note.key !== x().note.key || o.line.index !== x().line.index),
                    )
                  }
                />
              </View>
            )}
          </Each>
        </Bracket>
      </If>
      <If when={props.f.kind !== "duplicate" && lines().length}>
        <Each of={lines()} key={(x) => `${x.note.key}#${x.line.index}`}>
          {(x, i) => (
            <Row first={i() === 0} onPress={() => props.onPick(`${x().note.key}#${x().line.index}`)}>
              <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                <Text style={{ ...type.body, color: token("foreground") }}>{x().line.text.replace(/^[-*]\s*/, "")}</Text>
                <Meta one>{lineSource(x().line, props.author, props.now)}</Meta>
              </View>
              <If when={!phone()}>
                <Action label="删掉" tone="danger" onPress={() => props.onRemove(x().note, x().line)} />
              </If>
            </Row>
          )}
        </Each>
      </If>
      <If when={stale()}>
        {(n) => (
          <Each of={textLines(n())} key={(l) => l.index}>
            {(l, i) => (
              <Row first={i() === 0} onPress={() => props.onPick(`${n().key}#${l().index}`)}>
                <Text class="flex-1" style={{ ...type.body, color: token("foreground") }}>
                  {l().text.replace(/^[-*]\s*/, "")}
                </Text>
                <If when={!phone()}>
                  <Action label="删掉" tone="danger" onPress={() => props.onRemove(n(), l())} />
                </If>
              </Row>
            )}
          </Each>
        )}
      </If>
      <If when={props.f.tokens !== undefined && props.f.budget}>
        <View style={{ paddingTop: 4 }}>
          <Meter value={Math.min(1, (props.f.tokens ?? 0) / (props.f.budget ?? 1))} tone="wait" track label={`${props.f.tokens} / ${props.f.budget}`} />
        </View>
      </If>
    </View>
  );
}

function LineDetail(props: {
  note: MemoryNote;
  line: MemoryLine;
  author: Author;
  now: number;
  editing: boolean;
  draft: string;
  onDraft: (v: string) => void;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  onRemove: () => void;
}) {
  const facts = () =>
    [
      props.line.heard[0] ? `依据 ${when(props.line.heard[0], props.now)} 的消息` : null,
      props.line.confirmedAt ? `${dayWord(props.line.confirmedAt, props.now)}整理时确认过还对` : null,
      props.line.verdict === "unsourced" ? "整理时没找到出处" : null,
    ].filter((x): x is string => !!x);
  const versions = () => [
    { text: props.line.text.replace(/^[-*]\s*/, ""), by: props.line.via ? writerWord(props.line.via.kind, props.author(props.line.via)) : "早于记录", at: props.line.via ? when(props.line.via.at, props.now) : "—" },
    ...props.line.was.map((w) => ({ text: w.text.replace(/^[-*]\s*/, ""), by: writerWord(w.by, props.author(w)), at: when(w.at, props.now) })),
  ];
  return (
    <Card gap={12}>
      <If
        when={props.editing}
        else={<Text style={{ ...type.read, fontWeight: "600", color: token("foreground") }}>{props.line.text.replace(/^[-*]\s*/, "")}</Text>}
      >
        <TextField grow label="改这一条" placeholder="这一条应该是…" value={props.draft} onChange={props.onDraft} onSubmit={props.onSave} />
      </If>
      <Meta>{[`${noteName(props.note)} · ${lineSource(props.line, props.author, props.now)}`, ...facts()].join(" · ")}</Meta>
      <If when={props.line.was.length}>
        <View style={{ paddingTop: 4 }}>
          <Versions items={versions()} />
        </View>
      </If>
      {/* On a phone they are at the foot of its screen. */}
      <If when={!phone()}>
        <View class="flex-row items-center gap-2">
          <If
            when={props.editing}
            else={
              <>
                <Button small label="改" onPress={props.onEdit} />
                <Button small label="删掉" kind="danger" onPress={props.onRemove} />
              </>
            }
          >
            <Button small label="保存" kind="primary" onPress={props.onSave} />
            <Button small label="取消" kind="secondary" onPress={props.onCancel} />
          </If>
        </View>
      </If>
    </Card>
  );
}

/** What is added to that of an agent's own: the owner's lines go to its conversations with others too. */
const HEARD_OUTSIDE = "。你写的那几条，它和别人说话时也看得到，也会照做";
/** What the entry note is to those who read it. */
const ENTRY_WORD = { home: "每次开始干活前它都会先读这一份", owner: "以后每个 agent 开始干活前都会先读这一份", project: "agent 打开这个项目时先读这一份" };

function NoteCard(props: { note: MemoryNote; author: Author; now: number; shared?: "owner" | "project"; /** What the owner wrote in it is known in the conversations with others too. */ outside?: boolean }) {
  return (
    <Card gap={0}>
      <CardHead title={noteName(props.note)} count={`第 ${props.note.version} 版`} />
      <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: 4, paddingBottom: 4 }}>
        {props.note.entry ? `${ENTRY_WORD[props.shared ?? "home"]}${props.outside ? HEARD_OUTSIDE : ""}` : `${textLines(props.note).length} 条 · ${props.note.key}`}
      </Text>
      <Each of={props.note.revisions} key={(r) => r.version}>
        {(r, i) => (
          <Row first={i() === 0} dense>
            <Glyph status="done" size={10} />
            <Text class="flex-1" style={{ ...type.body, color: token("foreground") }}>
              {`第 ${r().version} 版 · ${r().deleted ? "删掉了" : r().by === "job" ? "每日整理改的" : nameThen(writerWord(r().by, props.author(r())), "改的")}`}
            </Text>
            <Meta>{when(r().at, props.now)}</Meta>
          </Row>
        )}
      </Each>
    </Card>
  );
}
