// 插件: what is installed on the computer, and in each agent the plugins it has
// and the MCP servers it was given by hand, a row each that says how it stands
// and what it waits for from you; each opens a page of its own (Plugin.tsx).
// What is kept secret is never shown again, only its name.
import { signal, Text, token, View } from "nsh";

import { Meta, Button, Card, CardHead, Choices, Face, Field, Glyph, Page, PageHead, Row, Tag, TextField, Action, type } from "../components";
import type { AgentView, AskMode, GivenPlugin, PackageView, PluginSpec, PluginView, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import type { Extended } from "../data/extensions";
import type { Hosts } from "../data/hosts";
import { pasted } from "../data/mcp";
import { askModeWord, hangsLine, refusalWord } from "../data/words";
import { Packages } from "./Packages";
import { lineOf, type One, oneOf, PluginPage, type Send, statusOf, wantsOf } from "./Plugin";
import { Extensions } from "./Shop";
import { panel } from "./SignIn";
import { HeldBar, heldChange } from "./hold";
import { Failed, inScope, Quiet, type Scope } from "./parts";

type Value = { name: string; value: string };
/** A server being added. */
export type PluginForm = { agent: string; name: string; at: string; values: Value[]; ask: AskMode; /** Wherever it hangs. */ private: boolean };

const blank = (agent: string): PluginForm => ({ agent, name: "", at: "", values: [], ask: "writes", private: false });

/** `open`: the one whose page is open; `onOpen`: to open one, or none to go back to the list. */
export function PluginsPage(props: { desk: Desk; hosts?: Hosts; extended?: Extended; scope: Scope; open?: GivenPlugin; onOpen?: (m?: GivenPlugin) => void; /** A server being added, at first (a design frame). */ form?: PluginForm; /** On its page, at first (design frames): the value open, and the connection being changed. */ value?: string; connecting?: boolean | string }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const agents = () => s().agents.filter((a) => inScope(props.scope, a.id));
  const failed = signal<string | null>(null);
  const form = signal<PluginForm | null>(props.form ?? null);
  const held = heldChange();
  const send: Send = async (c, not) => {
    failed.set(null);
    const r = await props.desk.command(c);
    if (!r.ok) failed.set(`${not}：${refusalWord(r)}`);
    return r.ok;
  };
  const remove = (p: PluginView) => {
    const { desk } = props;
    held.start(`移除「${p.name}」`, async () => {
      const r = await desk.command({ kind: "plugin_remove", agent: p.agent, name: p.name });
      if (r.ok && props.open?.plugin === "server" && props.open.agent === p.agent && props.open.name === p.name) props.onOpen?.();
      return r.ok ? `移除了「${p.name}」，它的密钥和登录也删了` : { failed: `没移除「${p.name}」：${refusalWord(r)}` };
    });
  };
  const uninstall = (p: PackageView) => {
    const { desk } = props;
    held.start(`移除插件「${p.name}」`, async () => {
      const r = await desk.command({ kind: "package_remove", package: p.id });
      return r.ok ? `移除了「${p.name}」，填过的值和登录也删了；它在各个 agent 那里存的东西还在` : { failed: `没移除「${p.name}」：${refusalWord(r)}` };
    });
  };
  const opened = () => (props.open ? oneOf(s(), props.open) : null);
  return (
    <If when={opened()} else={
      <Page>
        <PageHead title="插件" sub="给 agent 接上别的本事：装一个插件，或者直接接一个 MCP 服务器。每个 agent 各用各的，它派出去的 worker 也能用；用在哪些项目里，在项目页里挂" />
        <HeldBar held={held} />
        <Failed text={failed()} />
        <View class="gap-6" style={{ width: "100%", maxWidth: 760 }}>
          <Packages desk={props.desk} s={s()} agents={agents()} hosts={props.hosts} onRemove={uninstall} send={send} />
          <Each of={agents()} key={(a) => a.id}>
            {(a) => <Servers agent={a()} s={s()} desk={props.desk} form={form()?.agent === a().id ? form() : null} onForm={(f) => form.set(f)} onOpen={(m) => props.onOpen?.(m)} />}
          </Each>
          <If when={props.extended}>{(x) => <Extensions desk={props.desk} s={s()} extended={x()} />}</If>
        </View>
      </Page>
    }>
      {(o) => <PluginPage desk={props.desk} one={o()} held={held} send={send} failed={failed()} open={props.value} connecting={props.connecting} onBack={() => props.onOpen?.()} onRemove={o().server ? () => remove(o().server!) : undefined} />}
    </If>
  );
}

/** One agent's: a row each, that opens its page. */
function Servers(props: { agent: AgentView; s: Snapshot; desk: Desk; form: PluginForm | null; onForm: (f: PluginForm | null) => void; onOpen: (m: GivenPlugin) => void }) {
  const ones = () =>
    [...props.s.uses.filter((u) => u.agent === props.agent.id).map((u) => oneOf(props.s, { plugin: "package", agent: u.agent, name: u.package })), ...props.s.plugins.filter((p) => p.agent === props.agent.id).map((p) => oneOf(props.s, { plugin: "server", agent: p.agent, name: p.name }))].filter((x): x is One => !!x);
  return (
    <Card gap={0}>
      <View class="flex-row items-center gap-3">
        <Face tone={props.agent.tone} look={props.agent.look} mood={props.agent.up ? "idle" : "offline"} size={20} />
        <View class="flex-1">
          <CardHead title={props.agent.name} count={ones().length || ""} />
        </View>
        <If when={!props.form}>
          <Action lead="plus" edge="end" label="接 MCP 服务器" onPress={() => props.onForm(blank(props.agent.id))} />
        </If>
      </View>
      <If when={props.form}>
        <View style={{ paddingTop: 12 }}>
          <ServerForm desk={props.desk} form={props.form!} onForm={props.onForm} />
        </View>
      </If>
      <If when={!ones().length && !props.form}>
        <Quiet text="还没接别的工具。它自己会记事、派任务、设提醒，也能用运行时自带的" />
      </If>
      <Each of={ones()} key={(o) => `${o.m.plugin}/${o.m.name}`}>
        {(o, i) => <OneRow s={props.s} one={o()} first={i() === 0} onOpen={() => props.onOpen(o().m)} />}
      </Each>
    </Card>
  );
}

/** In the list: how it stands, where it hangs, and what it waits for, as a tag. */
function OneRow(props: { s: Snapshot; one: One; first: boolean; onOpen: () => void }) {
  const o = () => props.one;
  const status = () => statusOf(props.s, o());
  const hangs = () => (o().pkg && !o().pkg!.servers.length ? undefined : hangsLine(props.s, o().agent, o().mounts));
  return (
    <Row first={props.first} top onPress={props.onOpen}>
      <View style={{ paddingTop: 4 }}>
        <Glyph status={status()} />
      </View>
      <View class="flex-1" style={{ minWidth: 0 }}>
        <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{o().name}</Text>
        <Text accessibilityLiveRegion="polite" style={{ ...type.caption, color: status() === "failed" ? token("destructive") : token("foreground-secondary") }}>{lineOf(props.s, o())}</Text>
        <Meta>{`${o().server ? "MCP 服务器" : "插件"} · ${askModeWord[o().ask]}`}</Meta>
        <If when={hangs()}>{(t) => <Meta>{t()}</Meta>}</If>
      </View>
      <If when={wantsOf(props.s, o())}>{(w) => <Tag text={w()} tone="wait" />}</If>
    </Row>
  );
}

const ASKS: AskMode[] = ["writes", "always", "never"];

function ServerForm(props: { desk: Desk; form: PluginForm; onForm: (f: PluginForm | null) => void }) {
  const f = () => props.form;
  const error = signal<{ at: "name" | "at" | "values" | "all"; text: string } | null>(null);
  const busy = signal(false);
  const wrong = (x: string) => (error()?.at === x ? error()!.text : null);
  const url = () => /^https?:\/\//i.test(f().at.trim());
  const set = (more: Partial<PluginForm>) => {
    error.set(null);
    props.onForm({ ...f(), ...more });
  };
  const at = (v: string) => {
    const p = pasted(v);
    if (!p) return set({ at: v });
    set({ at: p.at, values: p.values, ...(p.name && !f().name ? { name: p.name } : {}) });
  };
  const value = (i: number, more: Partial<Value>) => set({ values: f().values.map((v, x) => (x === i ? { ...v, ...more } : v)) });
  const save = async () => {
    if (busy()) return;
    const name = f().name.trim();
    if (!/^[a-z][a-z0-9-]{0,23}$/.test(name)) return error.set({ at: "name", text: "用小写字母、数字和 -，以字母开头，最多 24 个" });
    if (!f().at.trim()) return error.set({ at: "at", text: "要一条命令，或者一个网址" });
    const values = f().values.filter((v) => v.name.trim() || v.value);
    if (values.some((v) => !v.value)) return error.set({ at: "values", text: "有一项还没填值" });
    const plugin: PluginSpec = {
      name,
      at: f().at.trim(),
      values: values.map((v) => ({ name: v.name.trim(), ...(v.value ? { value: v.value } : {}) })),
      ask: f().ask,
      ...(f().private ? { private: true } : {}),
    };
    busy.set(true);
    const r = await props.desk.command({ kind: "plugin_add", agent: f().agent, plugin });
    busy.set(false);
    if (r.ok) return props.onForm(null);
    const said = { name: r.code === "taken" ? "已经有一个叫这个名字了" : "这个名字不能用", at: "这条命令或网址读不懂，看看引号是不是成对", values: "名字只能是字母、数字、_ 和 -，不能重复" } as Record<string, string>;
    error.set(r.field && said[r.field] ? { at: r.field as "name", text: said[r.field]! } : { at: "all", text: `没存上：${refusalWord(r)}` });
  };
  return (
    <View style={{ ...panel(), gap: 16 }}>
      <Field label="命令或网址" error={wrong("at")} hint="它的说明里给的那条，比如 npx -y … 或 https://…；给的是一段 JSON 也可以直接贴进来">
        <TextField grow placeholder="npx -y @example/mcp-server" label="命令或网址" value={f().at} onChange={at} />
      </Field>
      <Field label="名字" error={wrong("name")} hint="工具名前面会带上它，比如 notes">
        <TextField width={240} placeholder="notes" label="名字" value={f().name} onChange={(name) => set({ name })} />
      </Field>
      <Field label={url() ? "请求头" : "环境变量"} error={wrong("values")} hint={url() ? "它要密钥的话填在这里；要登录的，接上以后再登录。值加密存在它所在的电脑上" : "它要的密钥填在这里，加密存在它所在的电脑上"}>
        <View class="gap-2">
          <Each of={f().values} key={(_, i) => i}>
            {(v, i) => (
              <View class="flex-row items-center gap-2">
                <TextField small width={160} placeholder={url() ? "Authorization" : "API_KEY"} label={`第 ${i() + 1} 项的名字`} value={v().name} onChange={(name) => value(i(), { name })} />
                <TextField small grow secret placeholder="值" label={`第 ${i() + 1} 项的值`} value={v().value} onChange={(x) => value(i(), { value: x })} />
                <Action label="去掉" onPress={() => set({ values: f().values.filter((_, x) => x !== i()) })} />
              </View>
            )}
          </Each>
          <View class="flex-row">
            <Action edge="start" lead="plus" label="加一项" onPress={() => set({ values: [...f().values, { name: "", value: "" }] })} />
          </View>
        </View>
      </Field>
      <Field label="用它之前">
        <Choices label="用它之前" items={ASKS.map((id) => ({ id, label: askModeWord[id] }))} value={f().ask} onChange={(id) => set({ ask: id as AskMode })} />
      </Field>
      <Field label="挂到项目上时" hint="私密的话，agent 跟别人聊的时候用不到它。挂上以后每个项目还能单独改">
        <Choices label="挂到项目上时" items={[{ id: "open", label: "平常" }, { id: "private", label: "默认私密" }]} value={f().private ? "private" : "open"} onChange={(id) => set({ private: id === "private" })} />
      </Field>
      <If when={wrong("all")}>
        <Text style={{ ...type.caption, color: token("destructive") }} accessibilityLiveRegion="polite">
          {wrong("all")}
        </Text>
      </If>
      <View class="flex-row items-center gap-4">
        <Button kind="primary" label={busy() ? "正在接" : "接上"} onPress={() => void save()} />
        <Button kind="secondary" label="取消" onPress={() => props.onForm(null)} />
      </View>
    </View>
  );
}
