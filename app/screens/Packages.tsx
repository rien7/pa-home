// The plugins installed on a computer (a directory with skills, MCP servers and
// instructions each) and how each stands in an agent that has it: what it still
// wants from you is a value, a sign-in, or a look at what it runs.
import { signal, Text, token, View } from "nsh";

import { Button, Card, CardHead, Choices, Face, Field, Glyph, Row, TextField, TextLink, Toggles, type } from "../components";
import type { AgentView, AskMode, Command, GivenPlugin, HungOn, PackageUse, PackageView, PartView, ProjectView, Snapshot, TrustView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import type { Hosts } from "../data/hosts";
import { hostOf, mark } from "../data/ids";
import { askModeWord, dayWord, hangsLine, hangsOn, hm, installWord, nameThen, ownLines, packageHolds, partLine, partName, partProblem, placeName, pluginStatus, PRIVATE_FIRST, privateLine, privateWord, refusalWord, signInWord, unusableLine, useLine, useStatus } from "../data/words";
import { type Held, holdPrivate } from "./hold";
import { Quiet } from "./parts";
import { panel, SignIn, signInLabel, signingIn } from "./SignIn";

type Send = (c: Command, not: string) => Promise<boolean>;

/** `path`: what the field has at first (a design frame). */
export function Packages(props: { desk: Desk; s: Snapshot; agents: AgentView[]; hosts?: Hosts; onRemove: (p: PackageView) => void; send: Send; path?: string }) {
  const path = signal(props.path ?? "");
  const error = signal<string | null>(null);
  const done = signal<string | null>(null);
  const busy = signal<string | null>(null);
  const hosts = () => props.hosts?.all() ?? [];
  /** Which computer it goes to, by the host's key. */
  const to = signal("");
  const shown = () => props.s.packages.filter((p) => props.agents.some((a) => hostOf(a.id)[0] === hostOf(p.id)[0]) || !props.agents.length);
  const install = async (from: string, key: string, again?: string) => {
    if (busy() !== null || !from.trim()) return;
    busy.set(again ?? "");
    error.set(null);
    done.set(null);
    const desk = props.desk.of?.(mark(key, "")) ?? props.desk;
    const r = await desk.command({ kind: "package_install", path: from.trim() });
    busy.set(null);
    if (!r.ok) return error.set(`${again ? "没更新" : "没装上"}：${installWord[r.code ?? ""] ?? refusalWord(r)}`);
    done.set(again ? `「${r.package}」换成现在的样子了` : `「${r.package}」装好了，挑一下给谁用`);
    if (!again) path.set("");
  };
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
            <Row first={i() === 0} top>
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
                  <TextLink label={busy() === p().id ? "正在更新" : "从那里更新"} onPress={() => void install(p().from, key(), p().id)} />
                  <TextLink label="移除" tone="danger" onPress={() => props.onRemove(p())} />
                </View>
              </View>
            </Row>
          );
        }}
      </Each>
      <View style={{ paddingTop: 12, marginTop: shown().length ? 0 : 12, borderTopWidth: 1, borderColor: token("border"), gap: 12 }}>
        <If when={hosts().length > 1}>
          <Choices label="装在哪台电脑" items={hosts().map((h) => ({ id: h.key || "here", label: h.name }))} value={to() || "here"} onChange={(id) => to.set(id === "here" ? "" : id)} />
        </If>
        <Field label="装一个" error={error()} hint={done() ?? "daemon 那台电脑上的一个目录。会复制一份，那个目录后来改了，这里不会跟着变"}>
          <View class="flex-row items-center gap-2">
            <TextField grow placeholder="~/plugins/some-plugin" label="插件的目录" value={path()} onChange={(v) => (path.set(v), error.set(null))} onSubmit={() => void install(path(), to())} />
            <Button label={busy() === "" ? "正在装" : "装上"} onPress={() => void install(path(), to())} />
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
  const wants = () => u().on && !u().problem && servers().some((x) => x.state === "needs_setup");
  const name = () => p()?.name ?? hostOf(u().package)[1];
  return (
    <Row first={props.first} top>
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
          </View>
          <If when={!u().on && !u().problem}>
            <Button small label="启用" onPress={() => void props.send({ kind: "package_set", agent: u().agent, package: u().package, on: true }, "没启用")} />
          </If>
          <If when={wants() && !editing()}>
            <Button small label="填上" onPress={() => editing.set(true)} />
          </If>
        </View>
        <If when={u().on && u().detail ? u().detail : undefined}>{(d) => <Said text={d()} />}</If>
        <Each of={servers()} key={(x) => x.id}>
          {(x) => <ServerPart x={x()} s={props.s} desk={props.desk} send={props.send} />}
        </Each>
        <If when={editing()}>
          <Terms u={u()} needs={p()?.needs ?? []} desk={props.desk} onDone={() => editing.set(false)} />
        </If>
        <If when={!editing()}>
          <View class="flex-row flex-wrap items-center gap-4">
            <Text style={{ ...type.caption, color: token("muted-foreground") }}>{askModeWord[u().ask]}</Text>
            <TextLink label="修改" onPress={() => editing.set(true)} />
            <If when={u().on}>
              <TextLink label="停用" onPress={() => void props.send({ kind: "package_set", agent: u().agent, package: u().package, on: false }, "没停用")} />
            </If>
            <If when={p()?.servers.length}>
              <PrivateLinks s={props.s} mounts={u().mounts} m={{ plugin: "package", agent: u().agent, name: u().package }} name={name()} desk={props.desk} held={props.held} />
            </If>
          </View>
        </If>
      </View>
    </Row>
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

/** The values it has in this agent, and when it is asked about. */
function Terms(props: { u: PackageUse; needs: string[]; desk: Desk; onDone: () => void }) {
  const names = [...new Set([...props.needs, ...props.u.values])];
  const typed = signal<Record<string, string>>({});
  const ask = signal(props.u.ask);
  const busy = signal(false);
  const error = signal<string | null>(null);
  const save = async () => {
    if (busy()) return;
    busy.set(true);
    const given = typed();
    const r = await props.desk.command({
      kind: "package_set",
      agent: props.u.agent,
      package: props.u.package,
      ask: ask(),
      ...(names.some((n) => given[n]) ? { values: names.flatMap((n) => (given[n] ? [{ name: n, value: given[n]! }] : props.u.values.includes(n) ? [{ name: n }] : [])) } : {}),
    });
    busy.set(false);
    if (r.ok) props.onDone();
    else error.set(`没存上：${refusalWord(r)}`);
  };
  return (
    <View style={{ ...panel(), gap: 16 }}>
      <Each of={names} key={(n) => n}>
        {(n) => (
          <Field label={n()}>
            <TextField secret width={320} placeholder={props.u.values.includes(n()) ? "存着，不改就留空" : "值"} label={n()} value={typed()[n()] ?? ""} onChange={(v) => typed.set({ ...typed(), [n()]: v })} />
          </Field>
        )}
      </Each>
      <If when={names.length}>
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
