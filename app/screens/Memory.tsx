// 记忆: one agent's notes, line by line, each with where it came from and what
// it said before. What the memory's health finds comes first, each with what
// settles it. The owner edits or removes a line; the change is held five
// seconds with 撤回 before it goes, and fails as a whole if the note changed
// meanwhile. Across all agents the page is a list to pick one.
import { cleanup, effect, Scroll, signal, Text, token, View } from "nsh";

import { Bracket, Button, Card, CardHead, col, cols, Face, Glyph, ListRow, Meter, narrow, PageHead, padX, Row, Segmented, Tag, TextField, TextLink, type, Versions } from "../components";
import type { MemoryEdit, MemoryFinding, MemoryLine, MemoryNote, MemoryView, MemoryWriter, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, dayWord, findingWord, hm, lineById, lineSource, nameThen, noteName, textLines, writerWord } from "../data/words";
import { Quiet, type Scope } from "./parts";

const HOLD = 5;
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
    <Scroll class="flex-1" contentClass="gap-6 pt-8 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
      <PageHead title="记忆" sub="每个 agent 各记各的；选一个看它记了什么、从哪来" />
      <Card gap={0}>
        <Each of={s().agents} key={(a) => a.id}>
          {(a) => {
            const m = () => s().memory.find((x) => x.agent === a().id);
            return (
              <ListRow inCard onPress={() => props.onScope(a().id)}>
                <Face tone={a().tone} mood={a().online ? "idle" : "offline"} size={28} />
                <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                  <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{a().name}</Text>
                  <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>
                    {!a().online
                      ? "没在运行，读不到它的记忆"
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
    </Scroll>
  );
}

/** A change waiting out its hold. */
type Pending = { what: string; edits: MemoryEdit[]; left: number; seconds: number };

function AgentMemory(props: { desk: Desk; agent: string }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const agent = () => agentOf(s(), props.agent);
  const name = () => agent()?.name ?? props.agent;
  const summary = () => s().memory.find((m) => m.agent === props.agent);
  const view = signal<MemoryView | null | undefined>(undefined);
  const picked = signal<string | null>(null);
  const filter = signal(0);
  const editing = signal<string | null>(null);
  const draft = signal("");
  const pending = signal<Pending | null>(null);
  const note = signal<string | null>(null);

  const load = () => void props.desk.memory(props.agent).then((v) => view.set(v));
  // Read again when the agent or what the summary says changes.
  effect(() => {
    void props.agent;
    void summary()?.updatedAt;
    void summary()?.findings;
    void summary()?.lines;
    load();
  });

  let timer: number | undefined;
  const stop = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };
  cleanup(stop);
  const hold = (what: string, edits: MemoryEdit[]) => {
    stop();
    note.set(null);
    editing.set(null);
    const started = Date.now();
    const tick = () => {
      const gone = (Date.now() - started) / 1000;
      if (gone >= HOLD) {
        stop();
        pending.set(null);
        void props.desk.command({ kind: "memory_edit", agent: props.agent, edits }).then((r) => {
          note.set(r.ok ? `${what}，已经改好` : r.error.startsWith("changed meanwhile") ? "没改成：这期间笔记又变了，已经换成最新的" : `没改成：${r.error}`);
          load();
        });
        return;
      }
      pending.set({ what, edits, left: 1 - gone / HOLD, seconds: Math.ceil(HOLD - gone) });
    };
    tick();
    timer = setInterval(tick, 100);
  };
  const undo = () => {
    const p = pending();
    stop();
    pending.set(null);
    if (p) note.set(`撤回了「${p.what}」，还没改`);
  };

  const notes = () => view()?.notes ?? [];
  const findings = () => view()?.findings ?? [];
  const all = () => notes().flatMap((n) => textLines(n).map((l) => ({ note: n, line: l })));
  const flagged = () => new Set(findings().flatMap((f) => (f.lines ?? []).map((l) => l.id)));
  const selected = () => all().find((x) => lineKey(x.note.key, x.line) === picked()) ?? all()[0] ?? null;
  const shown = (n: MemoryNote) => textLines(n).filter((l) => FILTER_KIND[filter()] === null || l.via?.kind === FILTER_KIND[filter()]);

  const remove = (n: MemoryNote, l: MemoryLine) => hold(`删掉「${l.text.replace(/^[-*]\s*/, "")}」`, [{ key: n.key, index: l.index, was: l.text, text: null }]);
  const keepOnly = (keep: { note: MemoryNote; line: MemoryLine }, others: { note: MemoryNote; line: MemoryLine }[]) =>
    hold(
      `只留「${keep.line.text.replace(/^[-*]\s*/, "")}」`,
      others.map((o) => ({ key: o.note.key, index: o.line.index, was: o.line.text, text: null })),
    );

  const detail = () => (
    <>
      <If when={selected()}>
        {(x) => (
          <LineDetail
            note={x().note}
            line={x().line}
            agent={name()}
            now={s().now}
            editing={editing() === lineKey(x().note.key, x().line)}
            draft={draft()}
            onDraft={(v) => draft.set(v)}
            onEdit={() => {
              draft.set(x().line.text);
              editing.set(lineKey(x().note.key, x().line));
            }}
            onCancel={() => editing.set(null)}
            onSave={() => {
              const text = draft().trim();
              if (!text || text === x().line.text) return editing.set(null);
              hold(`把这条改成「${text.replace(/^[-*]\s*/, "")}」`, [{ key: x().note.key, index: x().line.index, was: x().line.text, text }]);
            }}
            onRemove={() => remove(x().note, x().line)}
          />
        )}
      </If>
      <If when={selected()}>{(x) => <NoteCard note={x().note} agent={name()} now={s().now} />}</If>
    </>
  );

  return (
    <Scroll class="flex-1" contentClass="gap-6 pt-8 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
      <PageHead
        title="记忆"
        sub={
          summary()?.lines
            ? `${name()} · ${summary()!.lines} 条 · ${summary()!.notes} 份笔记 · 最近改动 ${summary()!.updatedAt ? when(summary()!.updatedAt!, s().now) : "—"}`
            : `${name()} · 还没有记下什么`
        }
      />
      <If when={pending()}>
        {(p) => (
          <View class="flex-row items-center gap-3" style={{ paddingHorizontal: 14, height: 44, borderRadius: token("radius-row"), backgroundColor: token("muted") }} accessibilityLiveRegion="polite">
            <Meter value={p().left} width={40} tone="plain" track />
            <Text class="flex-1" style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{`${p().seconds} 秒后${p().what}`}</Text>
            <TextLink label="撤回" tone="strong" onPress={undo} />
          </View>
        )}
      </If>
      <If when={!pending() && note()}>
        <Text style={{ ...type.caption, color: token("foreground-secondary") }} accessibilityLiveRegion="polite">
          {note()}
        </Text>
      </If>
      <If when={view() !== undefined} else={<Quiet text="正在读…" />}>
        <If when={view()} else={<Quiet text={agent()?.online === false ? nameThen(name(), "没在运行，读不到它的记忆") : "读不到记忆，daemon 那边出了问题"} />}>
          <If when={all().length} else={<Quiet text={nameThen(name(), "还没有记下什么。它觉得值得记的事会写在这里，每一条都能看到从哪来")} />}>
            <If when={narrow(960) && picked()} else={
              <View style={cols(960)}>
                <View class="gap-4" style={col(1.3, 960)}>
                  <If when={findings().length}>
                    <Card gap={0}>
                      <CardHead title="要你看一眼" count={findings().length} />
                      <Each of={findings()} key={(f) => f.key}>
                        {(f, i) => <FindingBlock f={f()} first={i() === 0} notes={notes()} agent={name()} now={s().now} onPick={(k) => picked.set(k)} onRemove={remove} onKeep={keepOnly} />}
                      </Each>
                    </Card>
                  </If>
                  <Card gap={0}>
                    <View class="flex-row items-center gap-3" style={{ paddingBottom: 8 }}>
                      <Text class="flex-1" style={{ ...type.body, fontWeight: "600", color: token("foreground"), minWidth: 28 }}>
                        全部
                      </Text>
                      <Segmented items={[...FILTERS]} on={filter()} onChange={(i) => filter.set(i)} />
                    </View>
                    <Each of={notes().filter((n) => shown(n).length)} key={(n) => n.key}>
                      {(n) => (
                        <View>
                          <View class="flex-row items-center gap-2" style={{ paddingTop: 12, paddingBottom: 4 }}>
                            <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground-secondary") }}>{noteName(n())}</Text>
                            <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`${textLines(n()).length} 条`}</Text>
                          </View>
                          <Each of={shown(n())} key={(l) => l.id ?? l.index}>
                            {(l) => (
                              <ListRow inCard selected={selected()?.line === l()} onPress={() => picked.set(lineKey(n().key, l()))}>
                                <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                                  <Text style={{ ...type.body, color: token("foreground") }}>{l().text.replace(/^[-*]\s*/, "")}</Text>
                                  <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{lineSource(l(), name(), s().now)}</Text>
                                </View>
                                <If when={flagged().has(l().id ?? "")}>
                                  <Glyph status="waiting" size={10} />
                                </If>
                                <If when={l().was.length}>
                                  <Tag text={`改过 ${l().was.length} 次`} />
                                </If>
                              </ListRow>
                            )}
                          </Each>
                        </View>
                      )}
                    </Each>
                    <If when={!notes().some((n) => shown(n).length)}>
                      <Quiet text="这一类还没有" />
                    </If>
                  </Card>
                </View>
                <If when={!narrow(960)}>
                  <View class="gap-4" style={col(1, 960)}>
                    {detail()}
                  </View>
                </If>
              </View>
            }>
              <View class="gap-4">
                <TextLink label="‹ 记忆" onPress={() => picked.set(null)} />
                {detail()}
              </View>
            </If>
          </If>
        </If>
      </If>
    </Scroll>
  );
}

function FindingBlock(props: {
  f: MemoryFinding;
  first: boolean;
  notes: MemoryNote[];
  agent: string;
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
                  <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{`${noteName(x().note)} · ${lineSource(x().line, props.agent, props.now)}`}</Text>
                </View>
                <TextLink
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
                <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{lineSource(x().line, props.agent, props.now)}</Text>
              </View>
              <TextLink label="删掉" tone="danger" onPress={() => props.onRemove(x().note, x().line)} />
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
                <TextLink label="删掉" tone="danger" onPress={() => props.onRemove(n(), l())} />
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
  agent: string;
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
    { text: props.line.text.replace(/^[-*]\s*/, ""), by: props.line.via ? writerWord(props.line.via.kind, props.agent) : "早于记录", at: props.line.via ? when(props.line.via.at, props.now) : "—" },
    ...props.line.was.map((w) => ({ text: w.text.replace(/^[-*]\s*/, ""), by: writerWord(w.by, props.agent), at: when(w.at, props.now) })),
  ];
  return (
    <Card gap={12}>
      <If
        when={props.editing}
        else={<Text style={{ ...type.read, fontWeight: "600", color: token("foreground") }}>{props.line.text.replace(/^[-*]\s*/, "")}</Text>}
      >
        <TextField grow label="改这一条" placeholder="这一条应该是…" value={props.draft} onChange={props.onDraft} onSubmit={props.onSave} />
      </If>
      <Text style={{ ...type.caption, color: token("muted-foreground") }}>{[`${noteName(props.note)} · ${lineSource(props.line, props.agent, props.now)}`, ...facts()].join(" · ")}</Text>
      <If when={props.line.was.length}>
        <View style={{ paddingTop: 4 }}>
          <Versions items={versions()} />
        </View>
      </If>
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
          <Button small label="取消" kind="quiet" onPress={props.onCancel} />
        </If>
      </View>
    </Card>
  );
}

function NoteCard(props: { note: MemoryNote; agent: string; now: number }) {
  return (
    <Card gap={0}>
      <CardHead title={noteName(props.note)} count={`第 ${props.note.version} 版`} />
      <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: 4, paddingBottom: 4 }}>
        {props.note.entry ? "每次开始干活前它都会先读这一份" : `${textLines(props.note).length} 条 · ${props.note.key}`}
      </Text>
      <Each of={props.note.revisions} key={(r) => r.version}>
        {(r, i) => (
          <Row first={i() === 0} dense>
            <Glyph status="done" size={10} />
            <Text class="flex-1" style={{ ...type.body, color: token("foreground") }}>
              {`第 ${r().version} 版 · ${r().deleted ? "删掉了" : r().by === "job" ? "每日整理改的" : nameThen(writerWord(r().by, props.agent), "改的")}`}
            </Text>
            <Text style={{ ...type.caption, color: token("muted-foreground") }}>{when(r().at, props.now)}</Text>
          </Row>
        )}
      </Each>
    </Card>
  );
}
