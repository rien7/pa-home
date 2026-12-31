// What a plugin is given on one project alone: a key of that project's own,
// say. What is left empty is as the agent has it everywhere.
import { signal, Text, token, View } from "nsh";

import { Button, Field, TextField, Action, type } from "../components";
import type { ProjectView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { type Hangable, nameThen, placeName, refusalWord } from "../data/words";
import { panel } from "./SignIn";

/** `kept`: a value is there and is not shown. `added`: a name of the owner's own making. */
type Line = { name: string; value: string; kept?: boolean; added?: boolean };

export function OwnValues(props: { x: Hangable; p: ProjectView; desk: Desk; onDone: () => void }) {
  // As it was when it was opened: what comes in meanwhile does not take away what is being typed.
  const { m, name, own, takes } = props.x;
  const lines = signal<Line[]>([
    ...takes.names.map((n) => ({ name: n, value: "" })),
    ...(own?.names ?? []).filter((n) => !takes.names.some((x) => takes.same(x, n))).map((n) => ({ name: n, value: "", added: true })),
  ].map((l) => (own && !own.lost && own.names.some((n) => takes.same(n, l.name)) ? { ...l, kept: true } : l)));
  const error = signal<string | null>(null);
  const busy = signal(false);
  const change = (i: number, more: Partial<Line>) => {
    error.set(null);
    lines.set(lines().map((l, x) => (x === i ? { ...l, ...more } : l)));
  };
  /** What an empty field means. */
  const empty = (l: Line) => (l.kept ? "存着，不改就留空" : own?.lost && own.names.some((n) => takes.same(n, l.name)) ? "要重新填" : takes.usual.some((n) => takes.same(n, l.name)) ? "空着就用默认的" : "值");
  const save = async () => {
    if (busy()) return;
    const given = lines().filter((l) => l.value || l.kept);
    if (lines().some((l) => l.added && l.name.trim() && !l.value && !l.kept) || given.some((l) => !l.name.trim())) return error.set("有一项只填了一半");
    busy.set(true);
    // One that is kept goes by the name it is kept under, however the field is called.
    const values = given.map((l) => ({ name: (l.kept && own?.names.find((n) => takes.same(n, l.name))) || l.name.trim(), ...(l.value ? { value: l.value } : {}) }));
    const r = await props.desk.command({ kind: "mount_values", project: props.p.id, ...m, values });
    busy.set(false);
    if (r.ok) props.onDone();
    else error.set(r.code === "invalid" ? `名字只能是字母、数字、_ 和 -，不能重复${takes.line ? "；值只能是一行，不能有换行" : ""}` : `没存上：${refusalWord(r)}`);
  };
  const where = () => `${placeName(props.p)}${props.p.kind === "home" ? "那里" : "里"}`;
  return (
    <View style={{ ...panel(), gap: 16, marginBottom: 12 }}>
      <Field label={`${nameThen(name, takes.what)}，只在${where()}用`} error={error()} hint="空着的跟别处一样。加密存在 daemon 那台电脑上，agent 看不到">
        <View class="gap-2">
          <Each of={lines()} key={(_, i) => i}>
            {(l, i) => (
              <View class="gap-1">
                <If when={!l().added}>
                  <Text style={{ ...type.caption, color: token("foreground") }}>{l().name}</Text>
                </If>
                <View class="flex-row items-center gap-2">
                  <If when={l().added}>
                    <TextField small width={120} placeholder={takes.example} label={`第 ${i() + 1} 项的名字`} value={l().name} onChange={(v) => change(i(), { name: v, kept: false })} />
                  </If>
                  <TextField small grow secret placeholder={empty(l())} label={l().added ? `第 ${i() + 1} 项的值` : l().name} value={l().value} onChange={(value) => change(i(), { value })} />
                  <If when={l().added || l().kept}>
                    <Action label={l().added ? "去掉" : "用默认的"} name={nameThen(l().name, l().added ? "去掉" : "用默认的")} onPress={() => (l().added ? lines.set(lines().filter((_, x) => x !== i())) : change(i(), { kept: false, value: "" }))} />
                  </If>
                </View>
              </View>
            )}
          </Each>
          <If when={takes.more}>
            <View class="flex-row">
              <Action edge="start" lead="plus" label="加一项" onPress={() => lines.set([...lines(), { name: "", value: "", added: true }])} />
            </View>
          </If>
        </View>
      </Field>
      <View class="flex-row items-center gap-4">
        <Button kind="primary" small label={busy() ? "正在存" : "存下"} onPress={() => void save()} />
        <Button kind="secondary" small label="取消" onPress={props.onDone} />
      </View>
    </View>
  );
}
