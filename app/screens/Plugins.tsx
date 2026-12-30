// 插件: what is installed on the computer, and in each agent the plugins it has
// and the MCP servers it was given by hand, how each stands and what it waits
// for from you. A change starts the agent again with it; what is kept
// secret is never shown again, only its name.
import { signal, Text, token, View } from "nsh";

import { Button, Card, CardHead, Choices, Face, Field, Glyph, ItemRow, itemScreens, Page, PageHead, Row, TextField, TextLink, type } from "../components";
import type { AgentView, AskMode, Command, PackageView, PluginSpec, PluginView, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import type { Extended } from "../data/extensions";
import type { Hosts } from "../data/hosts";
import { pasted } from "../data/mcp";
import { askModeWord, hangsLine, hangsOn, ownLines, pluginLine, pluginStatus, PRIVATE_FIRST, privateLine, refusalWord, signInWord, unusableLine } from "../data/words";
import { Notes, PackageRow, Packages, PrivateLinks } from "./Packages";
import { Extensions } from "./Shop";
import { panel, SignIn, signInLabel, signingIn } from "./SignIn";
import { type Held, HeldBar, heldChange } from "./hold";
import { Failed, inScope, Quiet, type Scope } from "./parts";

type Send = (c: Command, not: string) => Promise<boolean>;
/** `kept`: a value is there and is not shown; typing gives another. */
type Value = { name: string; value: string; kept?: boolean };
export type PluginForm = { agent: string; /** Changing one: its name stays. */ was?: string; name: string; at: string; values: Value[]; ask: AskMode; client: string; clientSecret: string; /** Wherever it hangs. */ private: boolean; /** The server wants a client registered beforehand. */ wantsClient?: boolean };

const blank = (agent: string): PluginForm => ({ agent, name: "", at: "", values: [], ask: "writes", client: "", clientSecret: "", private: false });
const formOf = (p: PluginView, wantsClient = false): PluginForm => ({ agent: p.agent, was: p.name, name: p.name, at: p.at, values: p.values.map((name) => ({ name, value: "", kept: true })), ask: p.ask, client: p.client ?? "", clientSecret: "", private: !!p.private, wantsClient });

export function PluginsPage(props: { desk: Desk; hosts?: Hosts; extended?: Extended; scope: Scope; /** What is open at first (a design frame). */ form?: PluginForm }) {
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
  return (
    <Page>
      <PageHead title="插件" sub="给 agent 接上别的本事：装一个插件，或者直接接一个 MCP 服务器。每个 agent 各用各的，它派出去的 worker 也能用；用在哪些项目里，在项目页里挂" />
      <HeldBar held={held} />
      <Failed text={failed()} />
      <View class="gap-6" style={{ width: "100%", maxWidth: 760 }}>
        <Packages desk={props.desk} s={s()} agents={agents()} hosts={props.hosts} onRemove={uninstall} send={send} />
        <Each of={agents()} key={(a) => a.id}>
          {(a) => (
            <Servers
              agent={a()}
              s={s()}
              desk={props.desk}
              form={form()?.agent === a().id ? form() : null}
              onForm={(f) => form.set(f)}
              onRemove={remove}
              send={send}
              held={held}
            />
          )}
        </Each>
        <If when={props.extended}>{(x) => <Extensions desk={props.desk} s={s()} extended={x()} />}</If>
      </View>
    </Page>
  );
}

function Servers(props: { agent: AgentView; s: Snapshot; desk: Desk; form: PluginForm | null; onForm: (f: PluginForm | null) => void; onRemove: (p: PluginView) => void; send: Send; held: Held }) {
  const mine = () => props.s.plugins.filter((p) => p.agent === props.agent.id);
  const uses = () => props.s.uses.filter((u) => u.agent === props.agent.id);
  return (
    <Card gap={0}>
      <View class="flex-row items-center gap-3">
        <Face tone={props.agent.tone} mood={props.agent.up ? "idle" : "offline"} size={20} />
        <View class="flex-1">
          <CardHead title={props.agent.name} count={mine().length + uses().length || ""} />
        </View>
        <If when={!props.form}>
          <TextLink label="接 MCP 服务器" onPress={() => props.onForm(blank(props.agent.id))} />
        </If>
      </View>
      <If when={props.form && !props.form.was}>
        <View style={{ paddingTop: 12 }}>
          <ServerForm desk={props.desk} form={props.form!} onForm={props.onForm} />
        </View>
      </If>
      <If when={!mine().length && !uses().length && !props.form}>
        <Quiet text="还没接别的工具。它自己会记事、派任务、设提醒，也能用运行时自带的" />
      </If>
      <Each of={uses()} key={(u) => u.package}>
        {(u, i) => <PackageRow u={u()} s={props.s} agent={props.agent} first={i() === 0} desk={props.desk} send={props.send} held={props.held} />}
      </Each>
      <Each of={mine()} key={(p) => p.name}>
        {(p, i) => (
          <If when={props.form?.was === p().name} else={<ServerRow p={p()} s={props.s} agent={props.agent} first={i() === 0 && !uses().length} desk={props.desk} send={props.send} held={props.held} onEdit={(wantsClient) => props.onForm(formOf(p(), wantsClient))} onRemove={() => props.onRemove(p())} />}>
            <View style={{ paddingVertical: 10 }}>
              <ServerForm desk={props.desk} form={props.form!} onForm={props.onForm} />
            </View>
          </If>
        )}
      </Each>
    </Card>
  );
}

function ServerRow(props: { p: PluginView; s: Snapshot; agent: AgentView; first: boolean; desk: Desk; send: Send; held: Held; onEdit: (wantsClient?: boolean) => void; onRemove: () => void }) {
  const p = () => props.p;
  const hung = () => hangsOn(props.s, p().mounts).length > 0;
  const at = () => ({ agent: p().agent, name: p().name });
  const signIn = signingIn(props.desk, (code) => code === "no_client" && props.onEdit(true));
  const act = (): { label: string; press: () => void } | null => {
    switch (p().state) {
      case "needs_login": {
        const label = signInLabel(signIn.busy(), p().signIn);
        return label ? { label, press: () => void signIn.begin(at()) } : null;
      }
      case "needs_setup":
        return { label: "重新填", press: () => props.onEdit() };
      case "off":
        return { label: "启用", press: () => void props.send({ kind: "plugin_set", agent: p().agent, name: p().name, on: true }, "没启用") };
      case "failed":
      case "disconnected":
        return { label: "再试一次", press: () => void props.send({ kind: "plugin_retry", agent: p().agent, name: p().name }, "没试") };
      default:
        return null;
    }
  };
  const screens = itemScreens();
  const off = () => void props.send({ kind: "plugin_set", agent: p().agent, name: p().name, on: false }, "没停用");
  const signOut = () => void props.send({ kind: "plugin_logout", agent: p().agent, name: p().name }, "没退出");
  return (
    <ItemRow
      title={p().name}
      first={props.first}
      acts={[
        act() && { label: act()!.label, tone: "strong", onPress: () => act()?.press(), stay: true },
        { label: "修改", onPress: () => props.onEdit() },
        p().on && { label: "停用", onPress: off, stay: true },
        p().login === "done" && { label: "退出登录", onPress: signOut, stay: true },
        { label: "移除", tone: "danger", onPress: props.onRemove },
      ]}
      brief={() => (
        <>
          <View style={{ paddingTop: 4 }}>
            <Glyph status={pluginStatus(p(), hung())} />
          </View>
          <View class="flex-1" style={{ minWidth: 0 }}>
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{p().name}</Text>
            <Text style={{ ...type.caption, color: p().state === "failed" ? token("destructive") : token("muted-foreground"), numberOfLines: 1 }}>{pluginLine(p(), hung())}</Text>
          </View>
        </>
      )}
    >
      <Row first={props.first || !!screens} top>
        <View style={{ paddingTop: 4 }}>
          <Glyph status={pluginStatus(p(), hung())} />
        </View>
        <View class="flex-1 gap-2" style={{ minWidth: 0 }}>
          <View class="flex-row flex-wrap items-center gap-3">
            <View style={{ flexGrow: 1, flexBasis: 240, minWidth: 0 }}>
              <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{p().name}</Text>
              <Text accessibilityLiveRegion="polite" style={{ ...type.caption, color: p().state === "failed" ? token("destructive") : token("foreground-secondary") }}>
                {pluginLine(p(), hung())}
              </Text>
              <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 2 }}>{p().at}</Text>
              <Notes lines={[hangsLine(props.s, props.agent, p().mounts), ...ownLines(props.s, p().mounts), privateLine(props.s, p().mounts), unusableLine(p())]} />
            </View>
            <If when={screens ? null : act()}>{(a) => <Button small label={a().label} onPress={() => a().press()} />}</If>
          </View>
          <If when={p().state === "failed" && p().detail ? p().detail : undefined}>
            {(d) => (
              <View selectable style={{ ...panel(), paddingVertical: 8 }}>
                <Text style={{ ...type.caption, color: token("foreground-secondary"), numberOfLines: 8 }}>{d()}</Text>
              </View>
            )}
          </If>
          <If when={signIn.problem() ?? (p().signIn?.problem ? signInWord[p().signIn!.problem!] : undefined)}>
            {(t) => (
              <Text accessibilityLiveRegion="polite" style={{ ...type.caption, color: token("destructive") }}>
                {t()}
              </Text>
            )}
          </If>
          <If when={p().state === "needs_login" && p().signIn && !p().signIn!.problem}>
            <SignIn at={at()} unopened={signIn.unopened()} onOpen={() => void signIn.show(p().signIn!.url)} desk={props.desk} />
          </If>
          <View class="flex-row flex-wrap items-center gap-4">
            <Text style={{ ...type.caption, color: token("muted-foreground") }}>{[askModeWord[p().ask], ...(p().private ? [PRIVATE_FIRST] : [])].join(" · ")}</Text>
            <If when={!screens}>
              <TextLink label="修改" onPress={() => props.onEdit()} />
            </If>
            <If when={!screens && p().on}>
              <TextLink label="停用" onPress={off} />
            </If>
            <If when={!screens && p().login === "done"}>
              <TextLink label="退出登录" onPress={signOut} />
            </If>
            <PrivateLinks s={props.s} mounts={p().mounts} m={{ plugin: "server", agent: p().agent, name: p().name }} name={p().name} desk={props.desk} held={props.held} />
            <If when={!screens}>
              <TextLink label="移除" tone="danger" onPress={props.onRemove} />
            </If>
          </View>
        </View>
      </Row>
    </ItemRow>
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
    set({ at: p.at, values: p.values, ...(p.name && !f().was && !f().name ? { name: p.name } : {}) });
  };
  const value = (i: number, more: Partial<Value>) => set({ values: f().values.map((v, x) => (x === i ? { ...v, ...more } : v)) });
  const save = async () => {
    if (busy()) return;
    const name = f().name.trim();
    if (!/^[a-z][a-z0-9-]{0,23}$/.test(name)) return error.set({ at: "name", text: "用小写字母、数字和 -，以字母开头，最多 24 个" });
    if (!f().at.trim()) return error.set({ at: "at", text: "要一条命令，或者一个网址" });
    const values = f().values.filter((v) => v.name.trim() || v.value);
    if (values.some((v) => !v.value && !v.kept)) return error.set({ at: "values", text: "有一项还没填值" });
    const plugin: PluginSpec = {
      name,
      at: f().at.trim(),
      values: values.map((v) => ({ name: v.name.trim(), ...(v.value ? { value: v.value } : {}) })),
      ask: f().ask,
      ...(f().private ? { private: true } : {}),
      ...(url() && f().client.trim() ? { client: { id: f().client.trim(), ...(f().clientSecret ? { secret: f().clientSecret } : {}) } } : {}),
    };
    busy.set(true);
    const r = await props.desk.command({ kind: f().was ? "plugin_update" : "plugin_add", agent: f().agent, plugin });
    busy.set(false);
    if (r.ok) return props.onForm(null);
    const said = { name: r.code === "taken" ? "已经有一个叫这个名字了" : "这个名字不能用", at: "这条命令或网址读不懂，看看引号是不是成对", values: "名字只能是字母、数字、_ 和 -，不能重复；换了网址要把值重新填一遍" } as Record<string, string>;
    error.set(r.field && said[r.field] ? { at: r.field as "name", text: said[r.field]! } : { at: "all", text: `没存上：${refusalWord(r)}` });
  };
  return (
    <View style={{ ...panel(), gap: 16 }}>
      <Field label="命令或网址" error={wrong("at")} hint="它的说明里给的那条，比如 npx -y … 或 https://…；给的是一段 JSON 也可以直接贴进来">
        <TextField grow placeholder="npx -y @example/mcp-server" label="命令或网址" value={f().at} onChange={at} />
      </Field>
      <Field label="名字" error={wrong("name")} hint={f().was ? undefined : "工具名前面会带上它，比如 notes"}>
        <If when={!f().was} else={<Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{f().name}</Text>}>
          <TextField width={240} placeholder="notes" label="名字" value={f().name} onChange={(name) => set({ name })} />
        </If>
      </Field>
      <Field label={url() ? "请求头" : "环境变量"} error={wrong("values")} hint={url() ? "它要密钥的话填在这里；要登录的，接上以后再登录。值加密存在这台电脑上" : "它要的密钥填在这里，加密存在这台电脑上"}>
        <View class="gap-2">
          <Each of={f().values} key={(_, i) => i}>
            {(v, i) => (
              <View class="flex-row items-center gap-2">
                <TextField small width={160} placeholder={url() ? "Authorization" : "API_KEY"} label={`第 ${i() + 1} 项的名字`} value={v().name} onChange={(name) => value(i(), { name, kept: false })} />
                <TextField small grow secret placeholder={v().kept ? "存着，不改就留空" : "值"} label={`第 ${i() + 1} 项的值`} value={v().value} onChange={(x) => value(i(), { value: x })} />
                <TextLink label="去掉" onPress={() => set({ values: f().values.filter((_, x) => x !== i()) })} />
              </View>
            )}
          </Each>
          <View class="flex-row">
            <TextLink label="加一项" onPress={() => set({ values: [...f().values, { name: "", value: "" }] })} />
          </View>
        </View>
      </Field>
      <Field label="用它之前">
        <Choices label="用它之前" items={ASKS.map((id) => ({ id, label: askModeWord[id] }))} value={f().ask} onChange={(id) => set({ ask: id as AskMode })} />
      </Field>
      <Field label="挂到项目上时" hint="私密的话，agent 读过外来的内容以后要用它往里写，会先问你；跟别人聊的时候也用不到它。每个项目里还能单独改">
        <Choices label="挂到项目上时" items={[{ id: "open", label: "平常" }, { id: "private", label: "默认私密" }]} value={f().private ? "private" : "open"} onChange={(id) => set({ private: id === "private" })} />
      </Field>
      <If when={url() && (f().wantsClient || f().client)}>
        <Field label="登录用的客户端" hint={`这个服务器不自动登记。在它的网站上建一个应用，回调地址填 ${props.desk.url()}/signed-in，把 ID 和密钥贴过来（没给密钥就空着）`}>
          <View class="flex-row flex-wrap items-center gap-2">
            <TextField width={240} placeholder="客户端 ID" label="客户端 ID" value={f().client} onChange={(client) => set({ client })} />
            <TextField width={240} secret placeholder="客户端密钥" label="客户端密钥" value={f().clientSecret} onChange={(clientSecret) => set({ clientSecret })} />
          </View>
        </Field>
      </If>
      <If when={wrong("all")}>
        <Text style={{ ...type.caption, color: token("destructive") }} accessibilityLiveRegion="polite">
          {wrong("all")}
        </Text>
      </If>
      <View class="flex-row items-center gap-4">
        <Button kind="primary" label={busy() ? "正在存" : f().was ? "存下" : "接上"} onPress={() => void save()} />
        <TextLink label="算了" onPress={() => props.onForm(null)} />
      </View>
    </View>
  );
}
