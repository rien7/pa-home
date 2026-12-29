// A new agent, or an agent's settings: name, face, where it runs, what it runs
// on, where it works. Only runtimes that work can be picked; the others lead to
// their fix, and what was filled in stays until you come back.
import { effect, signal, Text, token, View } from "nsh";

import { Button, Card, CardHead, type Choice, Choices, Face, Field, PageHead, Row, Segmented, TextField, TextLink, type, type Tone } from "../components";
import type { AgentField, AgentSpec, ApprovalMode, ModelsView, RemovedAgent, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { hostOf } from "../data/ids";
import { agentOf, dayWord, fieldWord, modelNote, modeWord, nameThen, ready, refusalWord, runtimeName, stuckWord, usable } from "../data/words";
import { Failed } from "./parts";

/** What is filled in. `agent` and `version`: the one being changed, as it was read. */
export type Draft = { agent?: string; version?: number; spec: AgentSpec };

const TONES: { id: Tone; label: string }[] = [
  { id: "blue", label: "蓝" },
  { id: "green", label: "绿" },
  { id: "violet", label: "紫" },
];
const WORKERS = [1, 2, 3, 4, 6, 8];
const MODES: ApprovalMode[] = ["ask", "allow", "deny"];
/** More models than this get a field to find one in. */
const MANY = 8;
/** The model that is not named. */
const DEFAULT = "";

/** An empty one, with the face fewest have. */
export function blankDraft(s: Snapshot): Draft {
  const n = (t: Tone) => s.agents.filter((a) => a.tone === t).length;
  const tone = TONES.map((t) => t.id).sort((a, b) => n(a) - n(b))[0]!;
  return { spec: { name: "", tone, host: "", runtime: "" } };
}

export function draftOf(s: Snapshot, id: string): Draft | null {
  const a = agentOf(s, id);
  if (!a) return null;
  const { name, tone, host, runtime, model, cwd, maxWorkers, approvals } = a;
  return { agent: id, version: a.version, spec: { name, tone, host, runtime, ...(model ? { model } : {}), ...(cwd ? { cwd } : {}), ...(maxWorkers ? { maxWorkers } : {}), ...(approvals ? { approvals } : {}) } };
}

type Props = {
  desk: Desk;
  draft: Draft;
  onDraft: (d: Draft) => void;
  /** Made, or its changes taken. */
  onDone: (agent: string) => void;
  onCancel?: () => void;
  /** To a runtime's place, or to all of them. */
  onRuntime: (id?: string) => void;
};

export function AgentForm(props: Props) {
  const s = () => props.desk.snapshot() as Snapshot;
  const spec = () => props.draft.spec;
  const editing = () => props.draft.agent;
  const wrong = signal<AgentField | null>(null);
  const failed = signal<string | null>(null);
  const sending = signal(false);
  const find = signal("");
  const set = (over: Partial<AgentSpec>) => {
    if (wrong() && wrong()! in over) wrong.set(null);
    props.onDraft({ ...props.draft, spec: { ...spec(), ...over } });
  };

  /** An agent stays on the computer it is on: it is given a runtime from there. */
  const near = () => (editing() ? s().runtimes.filter((r) => hostOf(r.id)[0] === hostOf(editing()!)[0]) : s().runtimes);
  // Until one is picked, the first that surely works.
  const runtime = () => spec().runtime || near().find(ready)?.id || "";
  /** What holds for all agents where this one is to be. */
  const forAll = () => (props.desk.of?.(runtime()).snapshot() ?? s()).settings.approvals;
  const pickable = (): Choice[] =>
    near()
      .filter((r) => usable(r) || r.id === runtime())
      .map((r) => ({ id: r.id, label: r.name, note: stuckWord(r) ?? (r.install?.state === "available" ? r.install.version : undefined) }));
  const stuck = () => near().filter((r) => r.install && r.install.state !== "not_found" && !usable(r));

  const models = signal<ModelsView | null | undefined>(undefined);
  effect(() => {
    const id = runtime();
    models.set(undefined);
    find.set("");
    if (id)
      void props.desk.models(id).then((m) => {
        if (id === runtime()) models.set(m);
      });
  });
  const listed = (): Choice[] => {
    const m = models();
    const all: Choice[] = m?.ok ? m.models.filter((x) => !x.disabled).map((x) => ({ id: x.id, label: x.name ?? x.id, note: modelNote(x) })) : [];
    const on = spec().model;
    return on && !all.some((x) => x.id === on) ? [{ id: on, label: on }, ...all] : all;
  };
  const shown = (): Choice[] => {
    const q = find().trim().toLowerCase();
    const all = listed();
    const on = spec().model ?? DEFAULT;
    const hit = q ? all.filter((x) => `${x.id} ${x.label} ${x.note ?? ""}`.toLowerCase().includes(q)) : all;
    const some = hit.slice(0, MANY);
    const picked = all.find((x) => x.id === on);
    return [{ id: DEFAULT, label: "默认", note: "跟着运行时" }, ...(picked && !some.includes(picked) ? [picked] : []), ...some];
  };
  const workers = () => [...new Set([...WORKERS, ...(spec().maxWorkers ? [spec().maxWorkers!] : [])])].sort((a, b) => a - b);

  const save = async () => {
    if (sending()) return;
    failed.set(null);
    if (!spec().name.trim()) return wrong.set("name");
    if (!runtime()) return wrong.set("runtime");
    const { model, cwd, ...rest } = spec();
    const given: AgentSpec = { ...rest, runtime: runtime(), ...(model ? { model } : {}), ...(cwd?.trim() ? { cwd: cwd.trim() } : {}) };
    const id = editing();
    sending.set(true);
    const r = await props.desk.command(id ? { kind: "agent_update", agent: id, version: props.draft.version ?? 0, spec: given } : { kind: "agent_create", spec: given });
    sending.set(false);
    if (r.ok) return props.onDone(id ?? r.agent ?? "");
    if (r.code === "invalid" && r.field) return wrong.set(r.field as AgentField);
    if (r.code === "changed" && id) {
      props.onDraft({ ...props.draft, version: agentOf(s(), id)?.version ?? props.draft.version });
      return failed.set("它的设置刚在别处改过。再按一次保存，就按这里填的来");
    }
    failed.set(`${id ? "没保存" : "没建成"}：${refusalWord(r)}`);
  };

  return (
    <View class="gap-6">
      <Field label="名字" error={wrong() === "name" ? fieldWord("name") : null}>
        <View class="flex-row items-center gap-3">
          <Face tone={spec().tone} mood="idle" size={32} />
          <TextField width={280} placeholder="比如：工作 PA" label="名字" value={spec().name} onChange={(name) => set({ name })} />
        </View>
      </Field>
      <Field label="样子">
        <Choices label="样子" items={TONES.map((t) => ({ ...t, lead: <Face tone={t.id} mood="idle" size={20} /> }))} value={spec().tone} onChange={(id) => set({ tone: id as Tone })} />
      </Field>
      <Field label="运行时" error={wrong() === "runtime" ? fieldWord("runtime") : null}>
        <View class="gap-2">
          <If when={pickable().length} else={<Text style={{ ...type.body, color: token("foreground") }}>还没有能用的</Text>}>
            <Choices label="运行时" items={pickable()} value={runtime()} onChange={(id) => set({ runtime: id, model: undefined })} />
          </If>
          <Each of={stuck()} key={(r) => r.id}>
            {(r) => (
              <View class="flex-row items-center gap-2">
                <Text style={{ ...type.caption, color: token("muted-foreground") }}>{nameThen(r().name, stuckWord(r()) ?? "")}</Text>
                <TextLink label={r().auth?.state === "logged_out" ? "去登录" : "去看看"} onPress={() => props.onRuntime(r().id)} />
              </View>
            )}
          </Each>
          <View class="flex-row">
            <TextLink label="装别的运行时" onPress={() => props.onRuntime()} />
          </View>
        </View>
      </Field>
      <If when={runtime()}>
        <Field label="模型" hint={models() === undefined ? `在问 ${runtimeName(s(), runtime())} 有哪些模型` : models()?.ok ? undefined : "问不到有哪些模型，先用它的默认"}>
          <View class="gap-2">
            <If when={listed().length > MANY}>
              <TextField small width={280} placeholder="找一个模型" value={find()} onChange={(v) => find.set(v)} />
            </If>
            <Choices label="模型" items={shown()} value={spec().model ?? DEFAULT} onChange={(id) => set({ model: id || undefined })} />
          </View>
        </Field>
      </If>
      <Field label="工作目录（可不填）" hint="它在这里读写文件。留空就给它一个自己的" error={wrong() === "cwd" ? fieldWord("cwd") : null}>
        <TextField width={400} placeholder="~/work" label="工作目录" value={spec().cwd ?? ""} onChange={(cwd) => set({ cwd })} />
      </Field>
      <Field label="在哪台电脑（可不填）" hint="只是给你认的名字，显示在它的名字下面">
        <TextField width={280} placeholder="这台电脑" label="在哪台电脑" value={spec().host} onChange={(host) => set({ host })} />
      </Field>
      <Field label="最多几个 worker 同时做事">
        <View class="flex-row">
          <Segmented items={["默认", ...workers().map(String)]} on={spec().maxWorkers ? workers().indexOf(spec().maxWorkers!) + 1 : 0} onChange={(i) => set({ maxWorkers: i ? workers()[i - 1] : undefined })} />
        </View>
      </Field>
      <Field label="它要跑命令、改文件时" hint={modeWord[spec().approvals ?? forAll()].body}>
        <Choices
          label="它要跑命令、改文件时"
          items={[{ id: "", label: "跟着设置", note: modeWord[forAll()].label }, ...MODES.map((id) => ({ id, label: modeWord[id].label }))]}
          value={spec().approvals ?? ""}
          onChange={(id) => set({ approvals: (id || undefined) as ApprovalMode | undefined })}
        />
      </Field>
      <View class="gap-2">
        <View class="flex-row items-center gap-3">
          <Button kind="primary" label={sending() ? (editing() ? "正在保存" : "正在建") : editing() ? "保存" : "建好它"} onPress={() => void save()} />
          <If when={props.onCancel}>
            <Button kind="quiet" label="取消" onPress={props.onCancel} />
          </If>
        </View>
        <If when={editing()}>
          <Text style={{ ...type.caption, color: token("muted-foreground") }}>改名字、运行时、模型、目录或 worker 数，它会重新启动一下</Text>
        </If>
        <Failed text={failed()} />
      </View>
    </View>
  );
}

/** Agents removed lately, to take back while their data is there. */
export function RemovedList(props: { desk: Desk; onBack: (agent: string) => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const failed = signal<string | null>(null);
  const back = async (a: RemovedAgent) => {
    const r = await props.desk.command({ kind: "agent_restore", agent: a.id });
    if (r.ok) props.onBack(a.id);
    else failed.set(`没拿回来：${refusalWord(r)}`);
  };
  return (
    <If when={s().removed.length}>
      <Card gap={0}>
        <CardHead title="移除了的" count={s().removed.length} />
        <Each of={s().removed} key={(a) => a.id}>
          {(a, i) => (
            <Row first={i() === 0}>
              <Face tone={a().tone} mood="offline" size={24} />
              <View class="flex-1" style={{ minWidth: 0 }}>
                <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{a().name}</Text>
                <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`${dayWord(a().removedAt, s().now)}移除 · 数据留到 ${dayWord(a().purgeAt, s().now)}`}</Text>
              </View>
              <TextLink label="拿回来" tone="strong" onPress={() => void back(a())} />
            </Row>
          )}
        </Each>
        <Failed text={failed()} />
      </Card>
    </If>
  );
}

/** The form as a page of its own. */
export function AgentPage(props: Props) {
  const s = () => props.desk.snapshot() as Snapshot;
  return (
    <>
      <PageHead title={props.draft.agent ? nameThen(agentOf(s(), props.draft.agent)?.name ?? "", "的设置") : "新 agent"} sub={props.draft.agent ? "它的记忆、对话和任务都不受影响" : "它有自己的记忆、对话和任务，和别的 agent 互不相干"} />
      <Card pad={20}>
        <AgentForm {...props} />
      </Card>
      <If when={!props.draft.agent}>
        <RemovedList desk={props.desk} onBack={props.onDone} />
      </If>
    </>
  );
}
