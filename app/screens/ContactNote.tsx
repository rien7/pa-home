// What an agent keeps of one contact: a note of its own, among the agent's.
// The owner reads it where the contact is, and adds, changes and removes lines
// like in 记忆: held five seconds, and what they wrote is fixed.
import { effect, signal, Text, token, View } from "nsh";

import { ActRow, Button, Tag, TextField, type } from "../components";
import type { ContactView, MemoryEdit, MemoryLine, MemoryView, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, authorIn, lineSource, nameThen, refusalWord, textLines } from "../data/words";
import type { Held } from "./hold";
import { Quiet } from "./parts";

const BULLET = /^\s*[-*]\s+/;
const bare = (text: string) => text.replace(BULLET, "");

export function ContactNote(props: { c: ContactView; s: Snapshot; desk: Desk; held: Held }) {
  const c = () => props.c;
  const agent = () => agentOf(props.s, c().agent)?.name ?? c().agent;
  /** An agent's notes are those of a project of its own. */
  const home = () => props.s.projects.find((p) => p.kind === "home" && p.agents[0] === c().agent)?.id;
  const summary = () => props.s.memory.find((m) => m.agent === c().agent);
  const view = signal<MemoryView | null | undefined>(undefined);
  /** The line being changed, as it is there. */
  const editing = signal<MemoryLine | null>(null);
  const draft = signal("");
  const adding = signal("");

  const load = () => {
    const id = home();
    if (!id) return view.set(null);
    void props.desk.memory(id).then((v) => view.set(v));
  };
  // Read again when what the summary says changes.
  effect(() => {
    void summary()?.updatedAt;
    void summary()?.lines;
    load();
  });

  const note = () => view()?.notes.find((n) => n.key === c().note);
  const lines = () => (note() ? textLines(note()!) : []);
  const hold = (what: string, edits: MemoryEdit[], refused?: () => void) => {
    const { desk } = props;
    const project = home();
    if (!project) return;
    props.held.start(
      what,
      async () => {
        const r = await desk.command({ kind: "memory_edit", project, edits });
        return r.ok ? `${what}，已经改好` : { failed: `没改成：${refusalWord(r)}` };
      },
      (ok) => {
        load();
        if (!ok) refused?.();
      },
    );
  };
  const add = () => {
    const text = bare(adding().trim());
    if (!text) return;
    const key = c().note;
    // The first line of a note is what they are called.
    const begun = note() ? [] : [{ key, index: 0, was: null, text: `# ${c().name}` }];
    adding.set("");
    hold(`写下「${text}」`, [...begun, { key, index: 0, was: null, text: `- ${text}` }], () => adding() || adding.set(text));
  };
  const save = (l: MemoryLine) => {
    const text = bare(draft().trim());
    editing.set(null);
    if (!text || text === bare(l.text)) return;
    hold(`把这条改成「${text}」`, [{ key: c().note, index: l.index, was: l.text, text: `${BULLET.exec(l.text)?.[0] ?? ""}${text}` }]);
  };

  return (
    <View class="gap-2" style={{ padding: 12, borderRadius: token("radius-row"), borderWidth: 1, borderColor: token("border") }}>
      <If when={view()} else={<Quiet text={view() === null ? "读不到，daemon 那边出了问题" : "正在读…"} />}>
        <If when={lines().length} else={<Quiet text={`还没有记下什么。${nameThen(agent(), "跟对方来往时知道的事会写在这里")}`} />}>
          <View>
            <Each of={lines()} key={(l) => l.id ?? l.index}>
              {(l, i) => (
                <If
                  when={editing()?.index === l().index && editing()?.text === l().text}
                  else={
                    <ActRow
                      title={nameThen(c().name, "的记忆")}
                      first={i() === 0}
                      dense
                      top
                      acts={[
                        { label: "修改", name: `修改「${bare(l().text)}」`, onPress: () => (draft.set(bare(l().text)), editing.set(l())) },
                        { label: "删掉", name: `删掉「${bare(l().text)}」`, tone: "danger", onPress: () => hold(`删掉「${bare(l().text)}」`, [{ key: c().note, index: l().index, was: l().text, text: null }]) },
                      ]}
                    >
                      <View class="flex-1 gap-1" style={{ minWidth: 0 }} selectable>
                        <Text style={{ ...type.body, color: token("foreground") }}>{bare(l().text)}</Text>
                        <Text style={{ ...type.caption, color: token("muted-foreground") }}>{lineSource(l(), authorIn(props.s, agent()), props.s.now)}</Text>
                      </View>
                      <If when={l().protected}>
                        <Tag text="固定" />
                      </If>
                    </ActRow>
                  }
                >
                  <View class="gap-2" style={{ paddingVertical: 8 }}>
                    <TextField grow label="改这一条" placeholder="这一条应该是…" value={draft()} onChange={(v) => draft.set(v)} onSubmit={() => save(l())} />
                    <View class="flex-row items-center gap-2">
                      <Button small kind="primary" label="保存" onPress={() => save(l())} />
                      <Button small kind="quiet" label="取消" onPress={() => editing.set(null)} />
                    </View>
                  </View>
                </If>
              )}
            </Each>
          </View>
        </If>
        <View class="flex-row items-center gap-2">
          <TextField small grow label={`写一条关于${/^[A-Za-z0-9]/.test(c().name) ? " " : ""}${c().name}`} placeholder="写一条" value={adding()} onChange={(v) => adding.set(v)} onSubmit={add} />
          <Button small label="写下" onPress={add} />
        </View>
        <Text style={{ ...type.caption, color: token("muted-foreground") }}>你写的标着「固定」，agent 要改会先问你</Text>
      </If>
    </View>
  );
}
