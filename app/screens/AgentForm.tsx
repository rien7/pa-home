// A new agent, or an agent's settings: name, face, where it runs, what it runs
// on, where it works. Only runtimes that work can be picked; the others lead to
// their fix, and what was filled in stays until you come back.
import { effect, signal, Text, token, View } from "nsh";

import { Meta, Checkbox, ActRow, Button, Card, CardHead, type Choice, Choices, Face, Field, Glyph, PageHead, phone, TextField, Action, type Tone, type } from "../components";
import { type AgentField, type AgentSpec, type ApprovalMode, LOOK, LOOK_SINCE, type Look, type LookPart, TONES, type ModelOption, type ModelsView, type ModelView, type RemovedAgent, SELF_MAX, SELF_SINCE, type Snapshot, type StartFrom, type TemplateView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import type { Hosts, HostState } from "../data/hosts";
import { awayOf, hostOf } from "../data/ids";
import { roomFor } from "../data/move";
import { agentOf, dayWord, effortWord, fieldWord, lookPartWord, lookWord, modelNote, modeWord, nameThen, packageName, ready, refusalWord, runtimeName, SELF_WORD, stuckWord, tierWord, usable } from "../data/words";
import { toneWord } from "../data/actions";
import { HeldBar, heldChange } from "./hold";
import { Failed, Quiet } from "./parts";

/** What is filled in. `agent` and `version`: the one being changed, as it was read. `from`: what a new one starts from. `self`: who a new one is (「它是谁」), when it starts from nothing. */
/** `on`: of a new one, the computer it is to be made on, by the host's key, where there are several. */
export type Draft = { agent?: string; version?: number; spec: AgentSpec; from?: StartFrom; on?: string; self?: string };

/** The tones an older daemon takes. */
const FIRST_TONES = 3;
/** A look with one part changed; a part at its first is left out, and no parts is none. */
export function lookWith(look: Look | undefined, part: LookPart, value: string): Look | undefined {
  const next: Record<string, string> = { ...look, [part]: value };
  if (value === LOOK[part][0]) delete next[part];
  return Object.keys(next).length ? (next as Look) : undefined;
}
const tonesOf = (protocol: number): readonly Tone[] => (protocol >= LOOK_SINCE ? TONES : TONES.slice(0, FIRST_TONES));
const WORKERS = [1, 2, 3, 4, 6, 8];
const MODES: ApprovalMode[] = ["ask", "allow", "deny"];
/** More models than this get a field to find one in. */
const MANY = 8;
/** The model that is not named. */
const DEFAULT = "";

/** What a model, or the runtime's default one, can be set to: levels of thinking, or service tiers. */
type Menu = { options: ModelOption[]; default?: string };
const MENUS = {
  effort: { list: (m: ModelView) => m.efforts, default: (m: ModelView) => m.effort },
  serviceTier: { list: (m: ModelView) => m.tiers, default: (m: ModelView) => m.tier },
} as const;
type Tuned = keyof typeof MENUS;

/**
 * What the model takes; for the runtime's default model, what every model it
 * lists takes, since which it is may change. Null: not known (the models are
 * not here, or the model is not among them).
 */
export function menuOf(models: ModelsView | null | undefined, model: string | undefined, of: Tuned): Menu | null {
  if (!models?.ok) return null;
  const all = models.models.filter((m) => !m.disabled);
  const { list, default: byItself } = MENUS[of];
  if (model) {
    const m = all.find((x) => x.id === model);
    return m ? { options: list(m) ?? [], ...(byItself(m) ? { default: byItself(m) } : {}) } : null;
  }
  const options = (all[0] ? (list(all[0]) ?? []) : []).filter((o) => all.every((m) => list(m)?.some((x) => x.id === o.id)));
  const lead = all.find((m) => m.default);
  const d = lead && byItself(lead);
  return { options, ...(d && options.some((o) => o.id === d) ? { default: d } : {}) };
}

/** A model picked: what it cannot take is let go of, once that is known. */
export function withModel(spec: AgentSpec, models: ModelsView | null | undefined, model: string | undefined): AgentSpec {
  const next: AgentSpec = { ...spec, model };
  for (const of of Object.keys(MENUS) as Tuned[]) {
    const menu = menuOf(models, model, of);
    if (menu && next[of] && !menu.options.some((o) => o.id === next[of])) next[of] = undefined;
  }
  return next;
}

/** An empty one, with the tone fewest have and, where the daemon has looks, the part on top fewest have. */
export function blankDraft(s: Snapshot): Draft {
  const fewest = <T,>(all: readonly T[], of: (a: Snapshot["agents"][number]) => T) => [...all].sort((a, b) => s.agents.filter((x) => of(x) === a).length - s.agents.filter((x) => of(x) === b).length)[0]!;
  const tone = fewest(tonesOf(s.protocol), (a) => a.tone);
  const look: Look | undefined = s.protocol >= LOOK_SINCE ? { top: fewest(LOOK.top.slice(1), (a) => a.look?.top) } : undefined;
  return { spec: { name: "", tone, ...(look ? { look } : {}), runtime: "" }, self: SELF_WORD.start };
}

export function draftOf(s: Snapshot, id: string): Draft | null {
  const a = agentOf(s, id);
  if (!a) return null;
  const { name, tone, look, runtime, model, effort, serviceTier, cwd, maxWorkers, approvals } = a;
  return { agent: id, version: a.version, spec: { name, tone, ...(look ? { look } : {}), runtime, ...(model ? { model } : {}), ...(effort ? { effort } : {}), ...(serviceTier ? { serviceTier } : {}), ...(cwd ? { cwd } : {}), ...(maxWorkers ? { maxWorkers } : {}), ...(approvals ? { approvals } : {}) } };
}

/** What there is to start from, by its key: an agent, or a template. */
const keyOf = (f: StartFrom | undefined) => (f?.agent ? `a/${f.agent}` : f?.template ? `t/${f.template}` : BLANK);
const BLANK = "blank";

/** A new one that starts like another: its settings, less what is its own (name, face, directory); with its notes and plugins. */
export function likeDraft(s: Snapshot, d: Draft, from: Pick<StartFrom, "agent" | "template"> | undefined): Draft {
  const like = from?.agent ? agentOf(s, from.agent) : s.templates.find((t) => t.id === from?.template)?.spec;
  const { name, tone, look, cwd } = d.spec;
  const own = { name, tone, ...(look ? { look } : {}), ...(cwd ? { cwd } : {}) };
  const on = d.on === undefined ? {} : { on: d.on };
  // What was written of who it is stays, for when it starts from nothing again.
  const self = d.self === undefined ? {} : { self: d.self };
  if (!from || !like) return { ...on, ...self, spec: { ...own, runtime: "" } };
  const { runtime, model, effort, serviceTier, maxWorkers, approvals } = like;
  const there = s.runtimes.some((r) => r.id === runtime);
  return { ...on, ...self, from: { ...from, memory: true, plugins: true }, spec: { ...own, runtime: there ? runtime : "", ...(there && model ? { model } : {}), ...(there && effort ? { effort } : {}), ...(there && serviceTier ? { serviceTier } : {}), ...(maxWorkers ? { maxWorkers } : {}), ...(approvals ? { approvals } : {}) } };
}

type Props = {
  desk: Desk;
  draft: Draft;
  onDraft: (d: Draft) => void;
  /** Made, or its changes taken. */
  onDone: (agent: string) => void;
  onCancel?: () => void;
  /** To a new one like it. */
  onLike?: (agent: string) => void;
  /** To a runtime's place, or to all of them. */
  onRuntime: (id?: string) => void;
  /** The computers a new one can be made on, where there are several. */
  hosts?: Hosts;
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

  const from = () => props.draft.from;
  /** Where a new one can be made: the computers that answer. */
  const computers = () => (props.hosts?.all() ?? []).filter((h) => h.desk.link() === "live");
  /** The computer it is on, or a new one is to be made on: where what it starts from is, else the one picked, else the first. */
  const where = () => {
    const at = editing() ?? from()?.agent ?? from()?.template;
    return at ? hostOf(at)[0] : (props.draft.on ?? computers()[0]?.key ?? "");
  };
  const ofWhere = (id: string) => !props.hosts || hostOf(id)[0] === where();
  /** An agent stays on the computer it is on: it is given a runtime from there. */
  const near = () => s().runtimes.filter((r) => ofWhere(r.id));
  const sources = (): Choice[] => [
    { id: BLANK, label: "从头开始" },
    ...s().templates.filter((t) => ofWhere(t.id)).map((t) => ({ id: keyOf({ template: t.id }), label: t.name, note: "模板" })),
    ...s().agents.filter((a) => ofWhere(a.id) && !awayOf(a)).map((a) => ({ id: keyOf({ agent: a.id }), label: a.name, lead: <Face tone={a.tone} look={a.look} mood="idle" size={20} /> })),
  ];
  /** Another computer: what it would start from and run on are of this one. */
  const moveTo = (key: string) => props.onDraft({ ...props.draft, on: key, from: undefined, spec: { ...spec(), runtime: "", model: undefined, effort: undefined, serviceTier: undefined } });
  const start = (key: string) => props.onDraft(likeDraft(s(), props.draft, key === BLANK ? undefined : key.startsWith("a/") ? { agent: key.slice(2) } : { template: key.slice(2) }));
  /** What there is to bring along. */
  const brings = () => {
    const f = from();
    const t = s().templates.find((x) => x.id === f?.template);
    if (t) return { lines: t.lines, plugins: t.plugins };
    return f?.agent ? { lines: s().memory.find((m) => m.agent === f.agent)?.lines ?? 0, plugins: [...s().plugins.filter((p) => p.agent === f.agent).map((p) => p.name), ...s().uses.filter((u) => u.agent === f.agent).map((u) => packageName(s(), u.package))] } : { lines: 0, plugins: [] };
  };
  const bring = (over: Pick<StartFrom, "memory" | "plugins">) => props.onDraft({ ...props.draft, from: { ...from(), ...over } });
  // Until one is picked, the first that surely works.
  const runtime = () => spec().runtime || near().find(ready)?.id || "";
  /** What holds for all agents where this one is to be. */
  const forAll = () => (props.desk.of?.(runtime()).snapshot() ?? s()).settings.approvals;
  /** The daemon it is to be made on keeps who it is. */
  /** The protocol of the daemon it is, or is to be, on. */
  const protocol = () => (props.desk.of?.(runtime()).snapshot() ?? s()).protocol;
  const knowsSelf = () => (props.desk.of?.(runtime()).snapshot() ?? s()).protocol >= SELF_SINCE;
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
  /** The choices for how hard it thinks, or its tier: what it is set to stays among them, known or not. */
  const tuning = (of: Tuned): Choice[] | null => {
    const menu = menuOf(models(), spec().model, of);
    const on = spec()[of];
    const word = of === "effort" ? effortWord : tierWord;
    const options = menu?.options ?? [];
    if (!options.length && !on) return null;
    const all: Choice[] = options.map((o) => ({ id: o.id, label: word(o.id, o.name), ...(o.id === menu?.default ? { note: "它的默认" } : {}) }));
    return [{ id: DEFAULT, label: "默认", note: "跟着运行时" }, ...(on && !options.some((o) => o.id === on) ? [{ id: on, label: word(on) }] : []), ...all];
  };
  const workers = () => [...new Set([...WORKERS, ...(spec().maxWorkers ? [spec().maxWorkers!] : [])])].sort((a, b) => a - b);

  const save = async () => {
    if (sending()) return;
    failed.set(null);
    if (!spec().name.trim()) return wrong.set("name");
    if (!runtime()) return wrong.set("runtime");
    const { model, effort, serviceTier, cwd, ...rest } = spec();
    const given: AgentSpec = { ...rest, runtime: runtime(), ...(model ? { model } : {}), ...(effort ? { effort } : {}), ...(serviceTier ? { serviceTier } : {}), ...(cwd?.trim() ? { cwd: cwd.trim() } : {}) };
    const id = editing();
    sending.set(true);
    const self = !from() && knowsSelf() ? props.draft.self?.trim() : undefined;
    const r = await props.desk.command(id ? { kind: "agent_update", agent: id, version: props.draft.version ?? 0, spec: given } : { kind: "agent_create", spec: given, ...(from() ? { from: from() } : {}), ...(self ? { self } : {}) });
    sending.set(false);
    if (r.ok) return props.onDone(id ?? r.agent ?? "");
    if (r.code === "invalid" && r.field === "self") return failed.set(`没建成：${SELF_WORD.long}`);
    if (r.code === "invalid" && r.field) return wrong.set(r.field as AgentField);
    if (r.code === "not_found" && !id) return failed.set("没建成：照着的那个已经不在了，换一个或者从头开始");
    if (r.code === "changed" && id) {
      props.onDraft({ ...props.draft, version: agentOf(s(), id)?.version ?? props.draft.version });
      return failed.set("它的设置刚在别处改过。再按一次保存，就按这里填的来");
    }
    failed.set(`${id ? "没保存" : "没建成"}：${refusalWord(r)}`);
  };

  return (
    <View class="gap-6">
      <If when={!editing() && computers().length > 1}>
        <Field label="在哪台电脑" hint="它跑在那台电脑上，用那边的运行时和目录。建好以后也能搬">
          <Choices label="在哪台电脑" items={computers().map((h) => ({ id: h.key || HERE, label: h.name }))} value={where() || HERE} onChange={(id) => moveTo(id === HERE ? "" : id)} />
        </Field>
      </If>
      <If when={!editing() && sources().length > 1}>
        <Field label="照着哪个建" hint={from() ? `对话、联系人、消息平台和工作目录不带过来${knowsSelf() ? `，${SELF_WORD.carried}` : ""}。建好以后各是各的` : undefined}>
          <Choices label="照着哪个建" items={sources()} value={keyOf(from())} onChange={start} />
        </Field>
        <If when={brings().lines}>
          <Field label="记忆" hint={`${brings().lines} 条，照现在的样子抄一份`}>
            <Checkbox label="带上记忆" on={!!from()?.memory} onChange={(memory) => bring({ memory })} />
          </Field>
        </If>
        <If when={brings().plugins.length}>
          <Field label="插件" hint={`${brings().plugins.join("、")}。给它们填过的值和登录不带，建好后在「插件」里补上`}>
            <Checkbox label="带上插件" on={!!from()?.plugins} onChange={(plugins) => bring({ plugins })} />
          </Field>
        </If>
      </If>
      <Field label="名字" error={wrong() === "name" ? fieldWord("name") : null}>
        <View class="flex-row items-center gap-3">
          <Face tone={spec().tone} look={spec().look} mood="idle" size={32} />
          <TextField width={280} placeholder="比如：工作 PA" label="名字" value={spec().name} onChange={(name) => set({ name })} />
        </View>
      </Field>
      <Field label="颜色">
        <Choices label="颜色" items={tonesOf(protocol()).map((t) => ({ id: t, label: toneWord[t], lead: <Face tone={t} look={spec().look} mood="idle" size={18} /> }))} value={spec().tone} onChange={(id) => set({ tone: id as Tone })} />
      </Field>
      <If when={protocol() >= LOOK_SINCE}>
        <Field label="样子">
          <View class="gap-3">
            <Each of={Object.keys(LOOK) as LookPart[]}>
              {(part) => (
                <View class="gap-1">
                  <Meta>{lookPartWord[part()]}</Meta>
                  <Choices
                    label={lookPartWord[part()]}
                    items={(LOOK[part()] as readonly string[]).map((v) => ({ id: v, label: (lookWord[part()] as Record<string, string>)[v] ?? v, ...(part() === "move" ? {} : { lead: <Face tone={spec().tone} look={{ ...spec().look, [part()]: v }} mood="idle" size={18} /> }) }))}
                    value={spec().look?.[part()] ?? LOOK[part()][0]}
                    onChange={(v) => set({ look: lookWith(spec().look, part(), v) })}
                  />
                </View>
              )}
            </Each>
          </View>
        </Field>
      </If>
      <If when={!editing() && !from() && knowsSelf()}>
        <Field label={SELF_WORD.field} hint={SELF_WORD.hint}>
          <TextField grow lines={5} max={SELF_MAX} label={SELF_WORD.title} placeholder={SELF_WORD.empty} value={props.draft.self ?? ""} onChange={(self) => props.onDraft({ ...props.draft, self })} />
        </Field>
      </If>
      <Field label="运行时" error={wrong() === "runtime" ? fieldWord("runtime") : null}>
        <View class="gap-2">
          <If when={pickable().length} else={<Text style={{ ...type.body, color: token("foreground") }}>还没有能用的</Text>}>
            <Choices label="运行时" items={pickable()} value={runtime()} onChange={(id) => set({ runtime: id, model: undefined, effort: undefined, serviceTier: undefined })} />
          </If>
          <Each of={stuck()} key={(r) => r.id}>
            {(r) => (
              <View class="flex-row items-center gap-2">
                <Meta>{nameThen(r().name, stuckWord(r()) ?? "")}</Meta>
                <Action go label={r().auth?.state === "logged_out" ? "去登录" : "去看看"} onPress={() => props.onRuntime(r().id)} />
              </View>
            )}
          </Each>
          <View class="flex-row">
            <Action go edge="start" label="装别的运行时" onPress={() => props.onRuntime()} />
          </View>
        </View>
      </Field>
      <If when={runtime()}>
        <Field label="模型" hint={models() === undefined ? `在问 ${runtimeName(s(), runtime())} 有哪些模型` : models()?.ok ? undefined : "问不到有哪些模型，先用它的默认"}>
          <View class="gap-2">
            <If when={listed().length > MANY}>
              <TextField small width={280} placeholder="找一个模型" value={find()} onChange={(v) => find.set(v)} />
            </If>
            <Choices label="模型" items={shown()} value={spec().model ?? DEFAULT} onChange={(id) => props.onDraft({ ...props.draft, spec: withModel(spec(), models(), id || undefined) })} />
          </View>
        </Field>
        <If when={tuning("effort")}>
          {(items) => (
            <Field label="思考强度" hint="想得越多，回得越慢，额度也用得越快">
              <Choices label="思考强度" items={items()} value={spec().effort ?? DEFAULT} onChange={(id) => set({ effort: id || undefined })} />
            </Field>
          )}
        </If>
        <If when={tuning("serviceTier")}>
          {(items) => (
            <Field label="速度" hint={spec().serviceTier ? "回得更快，额度也用得更快" : undefined}>
              <Choices label="速度" items={items()} value={spec().serviceTier ?? DEFAULT} onChange={(id) => set({ serviceTier: id || undefined })} />
            </Field>
          )}
        </If>
      </If>
      <Field label="工作目录（可不填）" hint="它在这里读写文件。留空就给它一个自己的" error={wrong() === "cwd" ? fieldWord("cwd") : null}>
        <TextField width={400} placeholder="~/work" label="工作目录" value={spec().cwd ?? ""} onChange={(cwd) => set({ cwd })} />
      </Field>
      <Field label="最多几个 worker 同时做事">
        <Choices label="最多几个 worker 同时做事" items={[{ id: "", label: "默认" }, ...workers().map((n) => ({ id: String(n), label: String(n) }))]} value={spec().maxWorkers ? String(spec().maxWorkers) : ""} onChange={(id) => set({ maxWorkers: id ? Number(id) : undefined })} />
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
            <Button kind="secondary" label="取消" onPress={props.onCancel} />
          </If>
        </View>
        <If when={editing()}>
          <Meta>改名字、运行时、模型、思考强度、速度、目录或 worker 数，它会重新启动一下</Meta>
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
            <ActRow title={a().name} first={i() === 0} acts={[{ label: "拿回来", tone: "strong", onPress: () => void back(a()) }]}>
              <Face tone={a().tone} look={a().look} mood="offline" size={24} />
              <View class="flex-1" style={{ minWidth: 0 }}>
                <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{a().name}</Text>
                <Meta>{`${dayWord(a().removedAt, s().now)}${a().to ? `搬去了「${a().to}」，在那边运行 · 这边的旧数据` : "移除 · 数据"}留到 ${dayWord(a().purgeAt, s().now)}`}</Meta>
              </View>
            </ActRow>
          )}
        </Each>
        <Failed text={failed()} />
      </Card>
    </If>
  );
}

/** Templates, to let go of. */
/** `of`: where there are several computers, the one whose are shown. */
function Templates(props: { desk: Desk; of?: string }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const templates = () => s().templates.filter((t) => props.of === undefined || hostOf(t.id)[0] === props.of);
  const held = heldChange();
  const remove = (t: TemplateView) => {
    const { desk } = props;
    held.start(`删掉模板「${t.name}」`, async () => {
      const r = await desk.command({ kind: "template_remove", template: t.id });
      return r.ok ? `删掉了模板「${t.name}」。照它建的 agent 不受影响` : { failed: `没删成：${refusalWord(r)}` };
    });
  };
  return (
    <If when={templates().length || held.note()}>
      <Card gap={0}>
        <CardHead title="模板" count={templates().length || ""} />
        <HeldBar held={held} />
        <Each of={templates()} key={(t) => t.id}>
          {(t, i) => (
            <ActRow title={t().name} first={i() === 0} acts={[{ label: "删掉", tone: phone() ? "danger" : "plain", onPress: () => remove(t()) }]}>
              <View class="flex-1" style={{ minWidth: 0 }}>
                <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{t().name}</Text>
                <Meta>{[runtimeName(s(), t().spec.runtime), t().lines ? `${t().lines} 条记忆` : "", t().plugins.length ? `插件 ${t().plugins.join("、")}` : "", `${dayWord(t().at, s().now)}存的`].filter(Boolean).join(" · ")}</Meta>
              </View>
            </ActRow>
          )}
        </Each>
      </Card>
    </If>
  );
}

/** Another one like this one: now, or kept as a template for later. */
function Again(props: { desk: Desk; agent: string; onLike?: (agent: string) => void }) {
  const name = signal("");
  const wrong = signal<string | null>(null);
  const said = signal<string | null>(null);
  const keep = async () => {
    wrong.set(null);
    said.set(null);
    const called = name().trim();
    if (!called) return wrong.set("给模板起个名字");
    const r = await props.desk.command({ kind: "template_save", agent: props.agent, name: called });
    if (!r.ok) return wrong.set(r.code === "taken" ? "已经有一个叫这个的模板" : r.code === "invalid" ? fieldWord("name") : `没存成：${refusalWord(r)}`);
    name.set("");
    said.set(`存好了。建新 agent 时能照着「${called}」来`);
  };
  return (
    <Card gap={20}>
      <CardHead title="再建一个像它的" />
      <Field label="现在就建" hint="设置照抄，记忆和插件可以选带不带">
        <View class="flex-row">
          <Button label="照着它建一个" onPress={() => props.onLike?.(props.agent)} />
        </View>
      </Field>
      <Field label="存成模板" hint="把它现在的设置、记忆和插件留一份，以后它变了、移除了也能照着建。插件里填过的值和登录不存" error={wrong()}>
        <View class="flex-row flex-wrap items-center gap-2">
          <TextField label="模板的名字" placeholder="查资料的" width={280} value={name()} onChange={(v) => name.set(v)} onSubmit={() => void keep()} />
          <Button label="存下" onPress={() => void keep()} />
        </View>
      </Field>
      <If when={said()}>
        <Text style={{ ...type.caption, color: token("muted-foreground") }} accessibilityLiveRegion="polite">{said()}</Text>
      </If>
    </Card>
  );
}

/** To another computer this app follows; it goes with what it knows, not with what it was let into. */
function Elsewhere(props: { desk: Desk; hosts: Hosts; agent: string; onMove: (agent: string, to: HostState) => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const [mine, id] = hostOf(props.agent);
  const others = () => props.hosts.all().filter((h) => h.key !== mine);
  const there = () => others().filter((h) => h.desk.link() === "live" && h.desk.snapshot());
  const picked = signal<string | null>(null);
  const to = () => there().find((h) => `h${h.key}` === picked()) ?? there()[0];
  const a = () => agentOf(s(), props.agent);
  const notes = (h: HostState): { status: "failed" | "held"; text: string }[] => {
    if (!roomFor(id, h)) return [{ status: "failed", text: "那边已经有一个 agent 占着它的位置，搬不过去。先把那一个移除" }];
    const r = h.desk.snapshot()!.runtimes.find((x) => x.id === hostOf(a()?.runtime ?? "")[1]);
    return [
      ...(!r || !usable(r) ? [{ status: "held" as const, text: `那边的 ${runtimeName(s(), a()?.runtime ?? "")} 还不能用${r && stuckWord(r) ? `（${stuckWord(r)}）` : ""}，搬过去要先弄好它才会动` }] : []),
      ...(a()?.cwd ? [{ status: "held" as const, text: `工作目录 ${a()!.cwd} 是你指定的，里面的文件不跟着走。那边没有这个目录的话，它会有一个自己的` }] : []),
    ];
  };
  return (
    <Card gap={20}>
      <CardHead title="搬到别的电脑" />
      <If when={to()} else={<Quiet text="别的电脑现在都连不上，连上了再搬" />}>
        {(h) => (
          <>
            <Field label="搬到哪台" hint="对话、记忆、任务和文件跟着走。消息平台、插件里填过的值和登录留在这边，过去以后重新接上">
              <Choices label="搬到哪台" items={there().map((x) => ({ id: `h${x.key}`, label: x.name }))} value={`h${h().key}`} onChange={(x) => picked.set(x)} />
            </Field>
            <Each of={notes(h())} key={(n) => n.text}>
              {(n) => (
                <View class="flex-row items-start gap-2" accessibilityLiveRegion="polite">
                  <View style={{ paddingTop: 3 }}>
                    <Glyph status={n().status} size={10} />
                  </View>
                  <Text class="flex-1" style={{ ...type.caption, color: token("foreground-secondary") }}>{n().text}</Text>
                </View>
              )}
            </Each>
            <If when={roomFor(id, h())}>
              <View class="flex-row">
                <Button label="搬过去" onPress={() => props.onMove(props.agent, h())} />
              </View>
            </If>
          </>
        )}
      </If>
    </Card>
  );
}

/** The form as a page of its own. */
/** This machine, among the choices. */
const HERE = "here";

/** The form as a page of its own. `hosts`: the computers, and the way to another, when there are several. */
export function AgentPage(props: Props & { onMove?: (agent: string, to: HostState) => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  return (
    <>
      <PageHead title={props.draft.agent ? nameThen(agentOf(s(), props.draft.agent)?.name ?? "", "的设置") : "新 agent"} sub={props.draft.agent ? "它的记忆、对话和任务都不受影响" : "它有自己的记忆、对话和任务，和别的 agent 互不相干"} />
      <Card>
        <AgentForm {...props} />
      </Card>
      <If when={props.draft.agent} else={<><Templates desk={props.desk} of={props.hosts ? (props.draft.on ?? (props.hosts.all().find((h) => h.desk.link() === "live")?.key ?? "")) : undefined} /><RemovedList desk={props.desk} onBack={props.onDone} /></>}>
        {(id) => (
          <>
            <Again desk={props.desk} agent={id()} onLike={props.onLike} />
            <If when={props.onMove ? props.hosts : undefined}>{(h) => <Elsewhere desk={props.desk} hosts={h()} agent={id()} onMove={props.onMove!} />}</If>
          </>
        )}
      </If>
    </>
  );
}
