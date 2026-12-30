// The plugins installed on a computer (a directory with skills, MCP servers,
// instructions and code of its own each), those a source has, and how each
// stands in an agent that has it: what it still wants from you is a setting, a
// sign-in, or a look at what it runs.
import { effect, signal, Text, token, untracked, View } from "nsh";

import { Button, Card, CardHead, Choices, Face, Field, Glyph, ItemRow, itemScreens, Row, Tag, TextField, TextLink, Toggles, type } from "../components";
import type { AgentView, AskMode, Command, GivenPlugin, HungOn, PackageUse, PackageView, PartView, PluginSetting, ProjectView, SettingOption, Snapshot, SourceView, TrustView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import type { Hosts } from "../data/hosts";
import { hostOf, mark } from "../data/ids";
import { askModeWord, dayWord, hangsLine, hangsOn, hm, installWord, nameThen, ownLines, packageHolds, partLine, partName, partProblem, placeName, pluginStatus, PRIVATE_FIRST, privateLine, privateWord, refusalWord, signInWord, unusableLine, useLine, useStatus, codeLine, optionsWord, settingName, settingsMissing, sourceWord } from "../data/words";
import { type Held, holdPrivate } from "./hold";
import { Quiet } from "./parts";
import { panel, SignIn, signInLabel, signingIn } from "./SignIn";

type Send = (c: Command, not: string) => Promise<boolean>;

/** The source of plugins in pa-home's own repository (`plugins/`). Added only when the owner says so. */
export const HUB = "https://raw.githubusercontent.com/rien7/pa-home/main/plugins/index.json";

/** Where one is installed from: a directory on that computer, or a source's. */
type From = { path: string } | { source: string; name: string };

/** `path`: what the field has at first; `code`: whose code is open (design frames). */
export function Packages(props: { desk: Desk; s: Snapshot; agents: AgentView[]; hosts?: Hosts; onRemove: (p: PackageView) => void; send: Send; path?: string; code?: string }) {
  const screens = itemScreens();
  const path = signal(props.path ?? "");
  const error = signal<string | null>(null);
  const done = signal<string | null>(null);
  const busy = signal<string | null>(null);
  const hosts = () => props.hosts?.all() ?? [];
  /** Which computer it goes to, by the host's key. */
  const to = signal("");
  const shown = () => props.s.packages.filter((p) => props.agents.some((a) => hostOf(a.id)[0] === hostOf(p.id)[0]) || !props.agents.length);
  /** `again`: the one it updates; `busy` is it, or the name of one from a source, or "" for the directory typed. */
  const install = async (from: From, key: string, again?: string) => {
    if (busy() !== null || ("path" in from && !from.path.trim())) return;
    busy.set(again ?? ("name" in from ? from.name : ""));
    error.set(null);
    done.set(null);
    const desk = props.desk.of?.(mark(key, "")) ?? props.desk;
    const r = await desk.command("path" in from ? { kind: "package_install", path: from.path.trim() } : { kind: "package_install", source: from.source, name: from.name });
    busy.set(null);
    if (!r.ok) return error.set(`${again ? "没更新" : "没装上"}：${installWord[r.code ?? ""] ?? refusalWord(r)}`);
    const code = props.desk.snapshot()?.packages.find((p) => hostOf(p.id)[1] === r.package)?.code;
    done.set(`${again ? `「${r.package}」换成现在的样子了` : `「${r.package}」装好了，挑一下给谁用`}${code && !code.trusted ? "。它带着代码，批准以后才会运行" : ""}`);
    if (!again && "path" in from) path.set("");
  };
  /** Of the computer it goes to. */
  const there = () => shown().filter((p) => hostOf(p.id)[0] === to());
  return (
    <Card gap={0}>
      <CardHead title="装好的插件" count={shown().length || ""} />
      <If when={!shown().length}>
        <Quiet text="还没装。一个插件是一个目录，里面有 plugin.json，可以带技能、MCP 服务器和说明。装好以后，给哪个 agent 用由你挑" />
      </If>
      <Each of={shown()} key={(p) => p.id}>
        {(p, i) => {
          const key = () => hostOf(p().id)[0];
          const agents = () => props.agents.filter((a) => hostOf(a.id)[0] === key());
          return (
            <ItemRow
              title={p().name}
              first={i() === 0}
              acts={[{ label: busy() === p().id ? "正在更新" : "从那里更新", onPress: () => void install(fromOf(p(), props.s), key(), p().id), stay: true }, { label: "移除", tone: "danger", onPress: () => props.onRemove(p()) }]}
              brief={() => (
                <View class="flex-1" style={{ minWidth: 0 }}>
                  <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{[p().name, p().version].filter(Boolean).join(" ")}</Text>
                  <Text style={{ ...type.caption, color: p().problems.some((x) => x.state === "failed") || (p().code && !p().code!.trusted) ? token("destructive") : token("muted-foreground"), numberOfLines: 1 }}>{p().problems.length ? partProblem(p().problems[0]!) : p().code && !p().code!.trusted ? codeLine(p(), props.s.now) : p().description || packageHolds(p())}</Text>
                </View>
              )}
            >
              <Row first={i() === 0 || !!screens} top>
                <View class="flex-1 gap-2" style={{ minWidth: 0 }}>
                  <View>
                    <View class="flex-row items-center gap-2">
                      <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), flexShrink: 1, numberOfLines: 1 }}>{p().name}</Text>
                      <If when={p().version}>
                        <Text style={{ ...type.caption, color: token("muted-foreground"), flexShrink: 0, numberOfLines: 1 }}>{p().version}</Text>
                      </If>
                    </View>
                    <If when={p().description}>
                      <Text style={{ ...type.caption, color: token("foreground-secondary"), numberOfLines: 3 }}>{p().description}</Text>
                    </If>
                    <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 2 }}>{[packageHolds(p()), ...(p().private ? [PRIVATE_FIRST] : [])].join(" · ")}</Text>
                    <Each of={p().servers} key={(x) => x.name}>
                      {(x) => <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{`${x().name}：${x().at}`}</Text>}
                    </Each>
                    <Each of={p().problems} key={(x) => x.id}>
                      {(x) => <Text style={{ ...type.caption, color: x().state === "failed" ? token("destructive") : token("muted-foreground"), numberOfLines: 3 }}>{partProblem(x())}</Text>}
                    </Each>
                  </View>
                  <If when={p().code}>
                    <Code p={p()} now={props.s.now} send={props.send} open={props.code === p().id} />
                  </If>
                  <If when={agents().length}>
                    <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground-secondary") }}>给谁用</Text>
                    <Toggles
                      label={`给谁用 ${p().name}`}
                      items={agents().map((a) => ({ id: a.id, label: a.name, lead: <Face tone={a.tone} mood={a.up ? "idle" : "offline"} size={20} /> }))}
                      on={props.s.uses.filter((u) => u.package === p().id && u.on).map((u) => u.agent)}
                      onChange={(agent, on) => void props.send({ kind: "package_set", agent, package: p().id, on }, on ? "没给它" : "没停用")}
                    />
                  </If>
                  <View class="flex-row flex-wrap items-center gap-4">
                    <Text style={{ ...type.caption, color: token("muted-foreground"), flexShrink: 1, numberOfLines: 1 }}>{`${dayWord(p().at, props.s.now)} ${hm(p().at)} 装的，来自 ${p().from}`}</Text>
                    <If when={!screens}>
                      <TextLink label={busy() === p().id ? "正在更新" : "从那里更新"} onPress={() => void install(fromOf(p(), props.s), key(), p().id)} />
                      <TextLink label="移除" tone="danger" onPress={() => props.onRemove(p())} />
                    </If>
                  </View>
                </View>
              </Row>
            </ItemRow>
          );
        }}
      </Each>
      <View style={{ paddingTop: 12, marginTop: shown().length ? 0 : 12, borderTopWidth: 1, borderColor: token("border"), gap: 12 }}>
        <If when={hosts().length > 1}>
          <Choices label="装在哪台电脑" items={hosts().map((h) => ({ id: h.key || "here", label: h.name }))} value={to() || "here"} onChange={(id) => to.set(id === "here" ? "" : id)} />
        </If>
        <Hub desk={props.desk} s={props.s} there={there()} busy={busy()} send={props.send} onInstall={(source, name, again) => void install({ source, name }, to(), again)} />
        <Field label="装一个" error={error()} hint={done() ?? "daemon 那台电脑上的一个目录。会复制一份，那个目录后来改了，这里不会跟着变"}>
          <View class="flex-row items-center gap-2">
            <TextField grow placeholder="~/plugins/some-plugin" label="插件的目录" value={path()} onChange={(v) => (path.set(v), error.set(null))} onSubmit={() => void install({ path: path() }, to())} />
            <Button label={busy() === "" ? "正在装" : "装上"} onPress={() => void install({ path: path() }, to())} />
          </View>
        </Field>
      </View>
    </Card>
  );
}

/** An installed plugin in one agent. `open`: its values are open at first (a design frame). */
export function PackageRow(props: { u: PackageUse; s: Snapshot; agent: AgentView; first: boolean; desk: Desk; send: Send; held: Held; open?: boolean }) {
  const u = () => props.u;
  const p = () => props.s.packages.find((x) => x.id === u().package);
  const parts = () => props.s.parts.filter((x) => x.agent === u().agent && x.plugin === u().package);
  const servers = () => (u().on ? parts().filter((x) => x.kind === "mcp" && x.name) : []);
  const hung = () => !p()?.servers.length || hangsOn(props.s, u().mounts).length > 0;
  const editing = signal(props.open ?? false);
  const missing = () => settingsMissing(p(), u());
  const wants = () => u().on && !u().problem && (servers().some((x) => x.state === "needs_setup") || missing().length > 0);
  const name = () => p()?.name ?? hostOf(u().package)[1];
  const unapproved = () => !!p()?.code && !p()!.code!.trusted;
  const screens = itemScreens();
  const turn = (on: boolean) => void props.send({ kind: "package_set", agent: u().agent, package: u().package, on }, on ? "没启用" : "没停用");
  return (
    <ItemRow
      title={name()}
      first={props.first}
      acts={editing() ? [] : [!u().on && !u().problem && { label: "启用", tone: "strong", onPress: () => turn(true), stay: true }, wants() ? { label: "填上", tone: "strong", onPress: () => editing.set(true), stay: true } : { label: "修改", onPress: () => editing.set(true), stay: true }, u().on && { label: "停用", onPress: () => turn(false), stay: true }]}
      brief={() => (
        <>
          <View style={{ paddingTop: 4 }}>
            <Glyph status={useStatus(u(), parts(), props.agent, hung())} />
          </View>
          <View class="flex-1" style={{ minWidth: 0 }}>
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{name()}</Text>
            <Text style={{ ...type.caption, color: u().on && u().problem ? token("destructive") : token("muted-foreground"), numberOfLines: 1 }}>{useLine(u(), parts(), props.agent, hung())}</Text>
          </View>
        </>
      )}
    >
      <Row first={props.first || !!screens} top>
        <View style={{ paddingTop: 4 }}>
          <Glyph status={useStatus(u(), parts(), props.agent, hung())} />
        </View>
        <View class="flex-1 gap-2" style={{ minWidth: 0 }}>
          <View class="flex-row flex-wrap items-center gap-3">
            <View style={{ flexGrow: 1, flexBasis: 240, minWidth: 0 }}>
              <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{name()}</Text>
              <Text accessibilityLiveRegion="polite" style={{ ...type.caption, color: u().on && u().problem ? token("destructive") : token("foreground-secondary") }}>
                {useLine(u(), parts(), props.agent, hung())}
              </Text>
              <If when={p()?.servers.length}>
                <Notes lines={[hangsLine(props.s, props.agent, u().mounts), ...ownLines(props.s, u().mounts), privateLine(props.s, u().mounts)]} />
              </If>
              <If when={u().on && !u().problem}>
                <Notes lines={[unapproved() ? "它的代码还没批准，批准以前它的工具用不了。在上面「装好的插件」里看" : undefined, missing().length ? `还要设 ${missing().map(settingName).join("、")}` : undefined]} />
              </If>
            </View>
            <If when={!screens && !u().on && !u().problem}>
              <Button small label="启用" onPress={() => turn(true)} />
            </If>
            <If when={!screens && wants() && !editing()}>
              <Button small label="填上" onPress={() => editing.set(true)} />
            </If>
          </View>
          <If when={u().on && u().detail ? u().detail : undefined}>{(d) => <Said text={d()} />}</If>
          <Each of={servers()} key={(x) => x.id}>
            {(x) => <ServerPart x={x()} s={props.s} desk={props.desk} send={props.send} />}
          </Each>
          <If when={editing()}>
            <Terms u={u()} p={p()} desk={props.desk} onDone={() => editing.set(false)} />
          </If>
          <If when={!editing()}>
            <View class="flex-row flex-wrap items-center gap-4">
              <Text style={{ ...type.caption, color: token("muted-foreground") }}>{askModeWord[u().ask]}</Text>
              <If when={!screens}>
                <TextLink label="修改" onPress={() => editing.set(true)} />
              </If>
              <If when={!screens && u().on}>
                <TextLink label="停用" onPress={() => turn(false)} />
              </If>
              <If when={p()?.servers.length}>
                <PrivateLinks s={props.s} mounts={u().mounts} m={{ plugin: "package", agent: u().agent, name: u().package }} name={name()} desk={props.desk} held={props.held} />
              </If>
            </View>
          </If>
        </View>
      </Row>
    </ItemRow>
  );
}

/** Of each project it hangs on: to make it private there, or not any more. */
export function PrivateLinks(props: { s: Snapshot; mounts: HungOn[]; m: GivenPlugin; name: string; desk: Desk; held: Held }) {
  const all = () => hangsOn(props.s, props.mounts);
  const there = (p: ProjectView) => !!props.mounts.find((x) => x.project === p.id)?.private;
  const label = (p: ProjectView) => `${all().length > 1 ? `在${placeName(p)}${p.kind === "home" ? "那里" : "里"}` : ""}${privateWord(!there(p))}`;
  return (
    <Each of={all()} key={(p) => p.id}>
      {(p) => <TextLink label={label(p())} name={nameThen(props.name, label(p()))} onPress={() => holdPrivate(props.desk, props.held, p(), props.m, !there(p()), props.name)} />}
    </Each>
  );
}

/** What else there is to know of one, under how it stands. */
export function Notes(props: { lines: (string | undefined)[] }) {
  return <Each of={props.lines.filter((t): t is string => !!t)}>{(t) => <Text style={{ ...type.caption, color: token("muted-foreground") }}>{t()}</Text>}</Each>;
}

function Said(props: { text: string }) {
  return (
    <View selectable style={{ ...panel(), paddingVertical: 8 }}>
      <Text style={{ ...type.caption, color: token("foreground-secondary"), numberOfLines: 8 }}>{props.text}</Text>
    </View>
  );
}

/** One server of a plugin, and what it waits for. */
function ServerPart(props: { x: PartView; s: Snapshot; desk: Desk; send: Send }) {
  const x = () => props.x;
  const at = () => ({ agent: x().agent, package: x().plugin, name: x().name!, ...(x().project ? { project: x().project } : {}) });
  const signIn = signingIn(props.desk);
  const seen = signal<TrustView | null>(null);
  const unread = signal(false);
  const look = async () => {
    const t = await props.desk.trust(x().agent, x().plugin, x().name!, x().project);
    seen.set(t);
    unread.set(!t);
  };
  const act = (): { label: string; press: () => void } | null => {
    switch (x().state) {
      case "needs_login": {
        const label = signInLabel(signIn.busy(), x().signIn);
        return label ? { label, press: () => void signIn.begin(at()) } : null;
      }
      case "needs_approval":
        return seen() ? null : { label: "看看它要运行什么", press: () => void look() };
      case "failed":
      case "disconnected":
        return { label: "再试一次", press: () => void props.send({ kind: "plugin_retry", ...at() }, "没试") };
      default:
        return null;
    }
  };
  return (
    <View class="gap-2">
      <View class="flex-row flex-wrap items-center gap-2">
        <Glyph status={pluginStatus(x())} size={10} />
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0 }}>
          <Text accessibilityLiveRegion="polite" style={{ ...type.caption, color: x().state === "failed" ? token("destructive") : token("foreground-secondary") }}>{`${partName(props.s, x())}：${partLine(x())}`}</Text>
          <Notes lines={[unusableLine(x())]} />
        </View>
        <If when={act()}>{(a) => <Button small label={a().label} onPress={() => a().press()} />}</If>
        <If when={x().login === "done"}>
          <TextLink label="退出登录" onPress={() => void props.send({ kind: "plugin_logout", ...at() }, "没退出")} />
        </If>
        <If when={x().trustable && x().state !== "needs_approval"}>
          <TextLink label="不让它运行了" onPress={() => void props.send({ kind: "package_untrust", ...at() }, "没改")} />
        </If>
      </View>
      <If when={x().state === "failed" && x().detail ? x().detail : undefined}>{(d) => <Said text={d()} />}</If>
      <If when={signIn.problem() ?? (x().signIn?.problem ? signInWord[x().signIn!.problem!] : undefined)}>
        {(t) => (
          <Text accessibilityLiveRegion="polite" style={{ ...type.caption, color: token("destructive") }}>
            {t()}
          </Text>
        )}
      </If>
      <If when={x().state === "needs_login" && x().signIn && !x().signIn!.problem}>
        <SignIn at={at()} unopened={signIn.unopened()} onOpen={() => void signIn.show(x().signIn!.url)} desk={props.desk} />
      </If>
      <If when={unread() && x().state === "needs_approval"}>
        <Text accessibilityLiveRegion="polite" style={{ ...type.caption, color: token("destructive") }}>
          没读到它要运行什么，过一会再看
        </Text>
      </If>
      <If when={x().state === "needs_approval" ? seen() : null}>
        {(t) => (
          <Approve
            t={t()}
            onLater={() => seen.set(null)}
            onRun={async () => {
              const ok = await props.send({ kind: "package_trust", ...at(), hash: t().hash }, "没让它运行");
              // What it runs is another thing by now: it is shown as it is.
              if (!ok) await look();
            }}
          />
        )}
      </If>
    </View>
  );
}

/** What a server would run on the daemon's machine, before it may. */
export function Approve(props: { t: TrustView; onRun: () => void; onLater: () => void }) {
  const line = (label: string, text: string) => (
    <View>
      <Text style={{ ...type.micro, color: token("muted-foreground") }}>{label}</Text>
      <Text style={{ ...type.caption, color: token("foreground") }}>{text}</Text>
    </View>
  );
  return (
    <View style={panel()}>
      <Text style={{ ...type.body, color: token("foreground") }}>它要在 daemon 那台电脑上运行这个，用你的身份：你能读写的它都能</Text>
      <View selectable class="gap-2">
        {line("命令", [props.t.command, ...props.t.args].join(" "))}
        {line("在哪个目录", props.t.cwd)}
        <If when={props.t.files.length}>{line("用到插件里的", props.t.files.join("、"))}</If>
        <If when={props.t.env.length}>{line("拿到的环境变量", props.t.env.join("、"))}</If>
      </View>
      <Text style={{ ...type.caption, color: token("muted-foreground") }}>这些有一样变了，会停下来再问你一次</Text>
      <View class="flex-row items-center gap-4">
        <Button kind="primary" small label="让它运行" onPress={props.onRun} />
        <TextLink label="先不" onPress={props.onLater} />
      </View>
    </View>
  );
}

const ASKS: AskMode[] = ["writes", "always", "never"];

/** Where it was installed from, to update it from there. */
const fromOf = (p: PackageView, s: Snapshot): From => ((s.settings.sources ?? []).includes(p.from) ? { source: p.from, name: hostOf(p.id)[1] } : { path: p.from });

/** What it sets: as the plugin says, and then the values kept that it does not name (as secrets). */
function settingsOf(u: PackageUse, p?: PackageView): PluginSetting[] {
  const said = p?.settings ?? [];
  return [...said, ...u.values.filter((n) => !said.some((x) => x.name === n)).map((name) => ({ name, kind: "secret" as const }))];
}

/** What it is set to in this agent, and when it is asked about. */
function Terms(props: { u: PackageUse; p?: PackageView; desk: Desk; onDone: () => void }) {
  const all = settingsOf(props.u, props.p);
  const kept = (n: string) => props.u.values.includes(n);
  const was = (x: PluginSetting) => (x.kind === "secret" ? "" : (props.u.shown?.[x.name] ?? ""));
  /** As it is in the form: what is typed or picked. A secret left empty stays as it was. */
  const now = signal<Record<string, string>>(Object.fromEntries(all.map((x) => [x.name, was(x)])));
  const put = (n: string, v: string) => now.set({ ...now(), [n]: v });
  const ask = signal(props.u.ask);
  const busy = signal(false);
  const error = signal<string | null>(null);
  /** Those of the others that are no secret, as picked: what a list may depend on. */
  const over = (n: string) => Object.fromEntries(all.filter((x) => x.kind !== "secret" && x.name !== n && now()[x.name]).map((x) => [x.name, now()[x.name]!]));
  const save = async () => {
    if (busy()) return;
    busy.set(true);
    const v = now();
    const changed = all.some((x) => (v[x.name] ?? "") !== was(x));
    const r = await props.desk.command({
      kind: "package_set",
      agent: props.u.agent,
      package: props.u.package,
      ask: ask(),
      ...(changed ? { values: all.flatMap((x) => (v[x.name] && v[x.name] !== was(x) ? [{ name: x.name, value: v[x.name]! }] : (x.kind === "secret" || v[x.name]) && kept(x.name) ? [{ name: x.name }] : [])) } : {}),
    });
    busy.set(false);
    if (r.ok) props.onDone();
    else error.set(`没存上：${refusalWord(r)}`);
  };
  return (
    <View style={{ ...panel(), gap: 16 }}>
      <Each of={all} key={(x) => x.name}>
        {(x) => {
          const hint = () => x().description ?? (x().required && !kept(x().name) && !now()[x().name] ? "要填" : undefined);
          return (
            <If when={x().kind === "choice"} else={
              <Field label={settingName(x())} hint={hint()}>
                <TextField
                  secret={x().kind === "secret"}
                  width={320}
                  placeholder={x().kind === "secret" ? (kept(x().name) ? "存着，不改就留空" : "值") : ""}
                  label={x().name}
                  value={now()[x().name] ?? ""}
                  onChange={(t) => put(x().name, t)}
                />
              </Field>
            }>
              <Choice x={x()} u={props.u} desk={props.desk} hint={hint()} value={now()[x().name] ?? ""} over={over(x().name)} again={props.p?.code?.trusted?.at} onChange={(t) => put(x().name, t)} />
            </If>
          );
        }}
      </Each>
      <If when={all.length}>
        <Text style={{ ...type.caption, color: token("muted-foreground") }}>只给这个 agent，加密存在 daemon 那台电脑上</Text>
      </If>
      <Field label="用它的工具之前">
        <Choices label="用它的工具之前" items={ASKS.map((id) => ({ id, label: askModeWord[id] }))} value={ask()} onChange={(id) => ask.set(id as AskMode)} />
      </Field>
      <If when={error()}>
        <Text style={{ ...type.caption, color: token("destructive") }} accessibilityLiveRegion="polite">
          {error()}
        </Text>
      </If>
      <View class="flex-row items-center gap-4">
        <Button kind="primary" label={busy() ? "正在存" : "存下"} onPress={() => void save()} />
        <TextLink label="算了" onPress={props.onDone} />
      </View>
    </View>
  );
}

/** One of a list: the plugin's own, or what its code lists, again when what it depends on is picked. */
/** `again`: when it changes, they are listed again (the code was approved). */
function Choice(props: { x: PluginSetting; u: PackageUse; desk: Desk; hint?: string; value: string; over: Record<string, string>; again?: unknown; onChange: (v: string) => void }) {
  const fixed = Array.isArray(props.x.options) ? props.x.options : null;
  const listed = signal<SettingOption[] | null>(fixed);
  const looking = signal(false);
  const problem = signal<{ text: string; wrong: boolean } | null>(null);
  const look = async () => {
    looking.set(true);
    problem.set(null);
    const r = await props.desk.options(props.u.agent, props.u.package, props.x.name, untracked(() => props.over));
    looking.set(false);
    if (!r || "problem" in r) {
      listed.set(null);
      const why = r ? r.problem : "no_daemon";
      return problem.set({ text: why === "failed" && r && "detail" in r && r.detail ? `${optionsWord.failed}：${r.detail}` : optionsWord[why], wrong: why === "failed" || why === "no_daemon" });
    }
    listed.set(r.options);
    choose(r.options);
  };
  /** What it is set to is one of them, or the one the plugin says first. */
  const choose = (all: SettingOption[]) => {
    const v = untracked(() => props.value);
    if (v && all.some((o) => o.value === v)) return;
    props.onChange(all.find((o) => o.default)?.value ?? "");
  };
  if (fixed) choose(fixed);
  // Listed again when what the others are picked as changes, or its code is approved.
  let last: string | undefined;
  effect(() => {
    const on = JSON.stringify([props.over, props.again ?? null]);
    if (fixed || on === last) return;
    last = on;
    untracked(() => void look());
  });
  const items = () => [...(props.x.required ? [] : [{ id: "", label: "不设" }]), ...(listed() ?? []).map((o) => ({ id: o.value, label: o.label }))];
  return (
    <Field label={settingName(props.x)} hint={problem() && !problem()!.wrong ? problem()!.text : props.hint} error={problem()?.wrong ? problem()!.text : null}>
      <View class="flex-row flex-wrap items-center gap-4">
        <If when={listed()?.length}>
          <Choices label={settingName(props.x)} items={items()} value={props.value} onChange={props.onChange} />
        </If>
        <If when={listed() && !listed()!.length}>
          <Text style={{ ...type.caption, color: token("muted-foreground") }}>没有可以选的</Text>
        </If>
        <If when={!fixed}>
          <TextLink label={looking() ? "正在列" : "重新列一次"} name={nameThen(settingName(props.x), "重新列一次")} onPress={() => void look()} />
        </If>
      </View>
    </Field>
  );
}

/** Its code: what it is, and the owner's approval of it as it is. `open`: its files are shown at first. */
function Code(props: { p: PackageView; now: number; send: Send; open?: boolean }) {
  const c = () => props.p.code!;
  const open = signal(props.open ?? false);
  const line = (label: string, text: string) => (
    <View>
      <Text style={{ ...type.micro, color: token("muted-foreground") }}>{label}</Text>
      <Text style={{ ...type.caption, color: token("foreground") }}>{text}</Text>
    </View>
  );
  return (
    <View class="gap-2">
      <Text accessibilityLiveRegion="polite" style={{ ...type.caption, color: c().trusted ? token("foreground-secondary") : token("destructive") }}>{codeLine(props.p, props.now)}</Text>
      <If when={open()} else={
        <View class="flex-row flex-wrap items-center gap-4">
          <TextLink label={c().trusted ? "看看批准的代码" : "看看它的代码"} name={nameThen(props.p.name, c().trusted ? "看看批准的代码" : "看看它的代码")} onPress={() => open.set(true)} />
          <If when={c().trusted}>
            <TextLink label="收回批准" tone="danger" name={nameThen(props.p.name, "收回批准")} onPress={() => void props.send({ kind: "package_code_untrust", package: props.p.id }, "没收回")} />
          </If>
        </View>
      }>
        <View style={panel()}>
          <Text style={{ ...type.body, color: token("foreground") }}>它会在 daemon 里运行，用你的身份：daemon 能做的它都能，读写你的文件、上网、看每个 agent 的东西</Text>
          <View selectable class="gap-2">
            {line("从这个文件开始", c().entry)}
            {line(`${c().files.length} 个文件`, c().files.join("、"))}
            {line("这些文件的指纹", c().hash)}
          </View>
          <Text style={{ ...type.caption, color: token("muted-foreground") }}>批准的是这些文件现在的样子。有一个变了，更新也算，要你再批准一次</Text>
          <View class="flex-row items-center gap-4">
            <If when={!c().trusted}>
              <Button kind="primary" small label="批准" onPress={() => void props.send({ kind: "package_code_trust", package: props.p.id, hash: c().hash }, "没批准").then((ok) => ok && open.set(false))} />
            </If>
            <TextLink label={c().trusted ? "收起" : "先不"} onPress={() => open.set(false)} />
          </View>
        </View>
      </If>
    </View>
  );
}

/** What the sources have, to install on the computer picked; and pa-home's own, to add. */
function Hub(props: { desk: Desk; s: Snapshot; there: PackageView[]; busy: string | null; send: Send; onInstall: (source: string, name: string, again?: string) => void }) {
  const given = () => props.s.settings.sources ?? [];
  const read = signal<SourceView[] | null | undefined>(undefined);
  // Read when the page opens, and when the sources change.
  let last: string | undefined;
  effect(() => {
    const now = given().join("\n");
    if (now === last) return;
    last = now;
    untracked(() => void props.desk.extensions().then((x) => read.set(x)));
  });
  const offers = () => (read() ?? []).flatMap((v) => (v.plugins ?? []).map((o) => ({ source: v.source, o })));
  const wrong = () => (read() ?? []).flatMap((v) => (v.problem ? [`${v.source}：${sourceWord(v.problem)}`] : []));
  return (
    <View class="gap-2">
      <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground-secondary") }}>插件中心</Text>
      <If when={!given().length}>
        <Text style={{ ...type.caption, color: token("muted-foreground") }}>还没有来源。来源是一个网址，那里的 index.json 列着有哪些插件；pa-home 自己的仓库里就有一个</Text>
        <View class="flex-row">
          <TextLink label="加上 pa-home 的插件中心" onPress={() => void props.send({ kind: "settings_update", settings: { sources: [HUB] } }, "没加上")} />
        </View>
      </If>
      <If when={given().length && read() === null}>
        <Text style={{ ...type.caption, color: token("muted-foreground") }}>没读到，daemon 没回话</Text>
      </If>
      <Each of={wrong()}>{(t) => <Text style={{ ...type.caption, color: token("destructive") }}>{t()}</Text>}</Each>
      <If when={given().length && read() && !offers().length && !wrong().length}>
        <Text style={{ ...type.caption, color: token("muted-foreground") }}>来源里还没有插件</Text>
      </If>
      <Each of={offers()} key={(x) => `${x.source} ${x.o.name}`}>
        {(x) => {
          const has = () => props.there.find((p) => p.name === x().o.name);
          const busy = () => props.busy === x().o.name || (!!has() && props.busy === has()!.id);
          return (
            <View class="flex-row flex-wrap items-center gap-3" style={{ paddingVertical: 6, borderTopWidth: 1, borderColor: token("border") }}>
              <View style={{ flexGrow: 1, flexBasis: 240, minWidth: 0 }}>
                <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{`${x().o.name} ${x().o.version}`}</Text>
                <If when={x().o.description}>
                  <Text style={{ ...type.caption, color: token("foreground-secondary"), numberOfLines: 3 }}>{x().o.description}</Text>
                </If>
                <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{`来自 ${x().source}`}</Text>
              </View>
              <If when={has()} else={<Button small label={busy() ? "正在装" : "装上"} name={nameThen(x().o.name, "装上")} onPress={() => props.onInstall(x().source, x().o.name)} />}>
                <If when={has()!.version !== x().o.version} else={<Tag text="装着" />}>
                  <Button small label={busy() ? "正在更新" : `更新到 ${x().o.version}`} name={nameThen(x().o.name, `更新到 ${x().o.version}`)} onPress={() => props.onInstall(x().source, x().o.name, has()!.id)} />
                </If>
              </If>
            </View>
          );
        }}
      </Each>
    </View>
  );
}
