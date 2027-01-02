// 设置: what holds for all agents. First what is the owner's own, the same on
// every computer (what they call you, your zone, your language, when you are
// told: changed on one, copied to the others, `mine.ts`) and this app's update;
// then what is one computer's, picked at the top of it where there are several:
// which phones ring, what agents may do unasked, how the daemon starts, what
// judges what comes in before an agent is woken for it (its key typed once,
// never shown), where everything is kept, and what versions run. What is
// picked holds at once; only a field that is typed in has a 存下.
import { appInfo, Clipboard, signal, Text, token, View } from "nsh";

import { Actions, Meta, Switch, Button, Card, CardHead, Choices, Face, Field, Fitted, Glyph, Group, num, Page, PageHead, phone, Row, type Status, TextField, Action, type } from "../components";
import type { ApprovalMode, Command, JudgeProvider, Settings, Snapshot } from "../../protocol/src/index.ts";
import type { Alerts } from "../data/alerts";
import type { Desk } from "../data/desk";
import type { Updates } from "../data/update";
import { clockWord, hm, languages, atLoginWord, minutesOf, modeWord, nameThen, providerWord, refusalWord, runtimeName, settingWord, zones } from "../data/words";
import { HeldBar, heldChange, type Sent } from "./hold";
import { Failed } from "./parts";
import { Phones } from "./Phones";
import { HostUpdateLine, UpdateCard } from "./Update";

type Change = Extract<Command, { kind: "settings_update" }>["settings"];

/**
 * `desk`: all computers, whose owner's settings go to each; `one`: the computer whose own are shown, `pick` the way to another,
 * where there are several, and `away` what is said while it has not answered. `zone`: what a zone left to the computer is said to follow.
 */
export function SettingsPage(props: { desk: Desk; one?: Desk; /** Which one: what is held for one goes to it when another is picked. */ which?: string; pick?: any; away?: any; zone: string; alerts?: Alerts; updates?: Updates; onEdit: (agent: string) => void; onDiagnostics: () => void; onBackups: () => void; onHosts?: () => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const one = () => props.one ?? props.desk;
  const wrong = signal<keyof Settings | "name" | null>(null);
  const failed = signal<string | null>(null);
  /** Sends one; what was not taken is said at its field, else on top. */
  const send = async (c: Command, field?: keyof Settings | "name", to: Desk = props.desk): Promise<boolean> => {
    wrong.set(null);
    failed.set(null);
    const r = await to.command(c);
    if (r.ok) return true;
    if (field && r.code === "invalid") wrong.set(field);
    else failed.set(`没改成：${refusalWord(r)}`);
    return false;
  };
  const change = (settings: Change) => send({ kind: "settings_update", settings }, Object.keys(settings)[0] as keyof Settings);
  const there = () => one().snapshot();
  const said = (f: keyof Settings) => (wrong() === f ? (settingWord[f] ?? "这个不行，换一个") : null);
  return (
    <Page>
      <PageHead title="设置" sub={props.pick ? "对所有 agent 都管用，选了就生效。「你」和「通知」每台电脑都是这一份" : "对所有 agent 都管用，选了就生效"}>
        <If when={!phone()}>
          <If when={props.onHosts}>
            <Button label="电脑" onPress={() => props.onHosts!()} />
          </If>
          <If when={!props.pick}>
            <Button label="备份" onPress={props.onBackups} />
            <Button label="诊断" onPress={props.onDiagnostics} />
          </If>
        </If>
      </PageHead>
      <If when={phone()}>
        <Group>
          <Each of={[{ label: "电脑", open: props.onHosts }, ...(props.pick ? [] : [{ label: "备份", open: props.onBackups }, { label: "诊断", open: props.onDiagnostics }])].filter((x) => x.open)} key={(x) => x.label}>
            {(x, i) => (
              <Row first={i() === 0} onPress={() => x().open?.()}>
                <Text class="flex-1" style={{ ...type.body, color: token("foreground") }}>{x().label}</Text>
              </Row>
            )}
          </Each>
        </Group>
      </If>
      <Failed text={failed()} />
      <View class="gap-4" style={{ width: "100%", maxWidth: 760 }}>
        <You s={s()} zone={props.zone} change={change} said={said} nameWrong={wrong() === "name"} onName={(name) => send({ kind: "owner_update", name }, "name")} />
        <Notices s={s()} alerts={props.alerts} change={change} said={said} />
        <If when={props.pick ? props.updates : undefined}>{(u) => <UpdateCard updates={u()} />}</If>
        <If when={props.pick}>
          <View class="gap-3" style={{ paddingTop: 16 }}>
            <View class="flex-row flex-wrap items-center gap-3">
              <Text class="flex-1" style={{ ...type.title, color: token("foreground") }}>每台电脑自己的</Text>
              <If when={!phone()}>
                <Actions buttons>
                  <Button small label="备份" onPress={props.onBackups} />
                  <Button small label="诊断" onPress={props.onDiagnostics} />
                </Actions>
              </If>
            </View>
            {props.pick}
            <If when={phone()}>
              <Group>
                <Each of={[{ label: "备份", open: props.onBackups }, { label: "诊断", open: props.onDiagnostics }]} key={(x) => x.label}>
                  {(x, i) => (
                    <Row first={i() === 0} onPress={() => x().open()}>
                      <Text class="flex-1" style={{ ...type.body, color: token("foreground") }}>{x().label}</Text>
                    </Row>
                  )}
                </Each>
              </Group>
            </If>
          </View>
        </If>
        <Each of={[props.which ?? ""]} key={(k) => k}>
          {() => (
            <If when={there()} else={props.away}>
              {(t) => (
                <>
                  <Phones desk={one()} s={t()} onHosts={props.onHosts} />
                  <Leave desk={one()} s={t()} onEdit={props.onEdit} onFailed={(x) => failed.set(x)} />
                  <Judging s={t()} send={(c) => send(c, undefined, one())} />
                  <Data s={t()} />
                  <If when={props.pick ? undefined : props.updates}>{(u) => <UpdateCard updates={u()} />}</If>
                  <About desk={one()} s={t()} onService={(on) => void send({ kind: "service_set", on }, undefined, one())} />
                </>
              )}
            </If>
          )}
        </Each>
      </View>
    </Page>
  );
}

/** A field with its 存下, there only while what is typed is not what is kept. */
function Kept(props: { label: string; placeholder: string; width: number; value: string; onSave: (v: string) => Promise<boolean> }) {
  const typed = signal<string | null>(null);
  const now = () => typed() ?? props.value;
  const save = async () => {
    if (now().trim() !== props.value && (await props.onSave(now().trim()))) typed.set(null);
  };
  return (
    <View class="flex-row items-center gap-2">
      <TextField label={props.label} placeholder={props.placeholder} width={props.width} value={now()} onChange={(v) => typed.set(v)} onSubmit={() => void save()} />
      <If when={now().trim() !== props.value}>
        <Button label="存下" onPress={() => void save()} />
      </If>
    </View>
  );
}

const OTHER = "other";

function You(props: { s: Snapshot; zone: string; change: (c: Change) => Promise<boolean>; said: (f: keyof Settings) => string | null; nameWrong: boolean; onName: (name: string) => Promise<boolean> }) {
  const set = () => props.s.settings;
  const typing = signal(false);
  const listed = () => !set().timeZone || zones.some((z) => z.id === set().timeZone);
  const zone = () => (typing() || !listed() ? OTHER : (set().timeZone ?? ""));
  const pick = (id: string) => {
    typing.set(id === OTHER);
    if (id !== OTHER) void props.change({ timeZone: id || null });
  };
  const spoken = () => {
    const on = set().language;
    return [{ id: "", label: "跟着对话" }, ...languages, ...(on && !languages.some((l) => l.id === on) ? [{ id: on, label: on }] : [])];
  };
  return (
    <Card gap={20}>
      <CardHead title="你" />
      <Field label="agent 怎么叫你" error={props.nameWrong ? "起个名字，最多 40 个字" : null}>
        <Kept label="agent 怎么叫你" placeholder="你的名字" width={280} value={props.s.owner.name ?? ""} onSave={props.onName} />
      </Field>
      <Field label="你在哪个时区" hint="你说「明早九点」，agent 按它算；安静时段也按它。应用里的时间跟着你正在用的这台设备" error={props.said("timeZone")}>
        <View class="gap-2">
          <Choices label="你在哪个时区" items={[{ id: "", label: props.zone, ...(props.zone.startsWith("跟着") ? { note: props.s.host.timeZone } : {}) }, ...zones, { id: OTHER, label: "别的" }]} value={zone()} onChange={pick} />
          <If when={zone() === OTHER}>
            <Kept
              label="时区的名字"
              placeholder="比如 Australia/Sydney"
              width={280}
              value={listed() ? "" : set().timeZone!}
              onSave={async (v) => {
                const ok = await props.change({ timeZone: v || null });
                if (ok) typing.set(false);
                return ok;
              }}
            />
          </If>
        </View>
      </Field>
      <Field label="agent 用什么话跟你说" hint="从下一轮开始。应用自己现在只有中文">
        <Choices label="agent 用什么话跟你说" items={spoken()} value={set().language ?? ""} onChange={(id) => void props.change({ language: id || null })} />
      </Field>
    </Card>
  );
}

/** What the system says of this app's notifications, and what to do about it. */
const systemWord = { granted: { status: "done", text: "系统让它发通知" }, default: { status: "waiting", text: "还没问过系统让不让发" }, denied: { status: "failed", text: "系统不让它发。要在系统设置的「通知」里打开" }, unavailable: { status: "held", text: "这台电脑上发不了系统通知" } } as const satisfies Record<string, { status: Status; text: string }>;

function Notices(props: { s: Snapshot; alerts?: Alerts; change: (c: Change) => Promise<boolean>; said: (f: keyof Settings) => string | null }) {
  const set = () => props.s.settings;
  const quiet = () => set().quiet;
  const permission = () => props.alerts?.permission() ?? null;
  const time = (which: "from" | "to") => async (v: string) => {
    const m = minutesOf(v);
    return props.change({ quiet: { ...quiet()!, [which]: m ?? -1 } });
  };
  return (
    <Card gap={20}>
      <CardHead title="通知" />
      <Field label="有事等你、额度快用完时" hint="只在你没看着应用的时候弹。应用要开着">
        <View class="gap-2">
          <Switch label="通知你" on={!!set().notify} onChange={(notify) => void props.change({ notify })} />
          <If when={set().notify ? permission() : null}>
            {(p) => (
              <View class="flex-row items-center gap-2">
                <Glyph status={systemWord[p()].status} size={10} />
                <Text style={{ ...type.caption, color: token("foreground-secondary"), flexShrink: 1 }}>{systemWord[p()].text}</Text>
                <If when={p() === "default"}>
                  <Action label="现在问" tone="strong" onPress={() => props.alerts?.request()} />
                </If>
              </View>
            )}
          </If>
        </View>
      </Field>
      <If when={set().notify}>
        <Field label="安静时段" hint={props.s.quietUntil ? `现在就在里面，到 ${hm(props.s.quietUntil)} 为止。过后还没答的再告诉你` : "这段时间里不弹通知，过后还没答的再告诉你。图标上的数字照常"} error={props.said("quiet")}>
          <View class="flex-row flex-wrap items-center gap-3">
            <Switch label="每天" on={!!quiet()} onChange={(on) => void props.change({ quiet: on ? (quiet() ?? { from: 23 * 60, to: 8 * 60 }) : null })} />
            <If when={quiet()}>
              {(q) => (
                <View class="flex-row flex-wrap items-center gap-2">
                  <Kept label="从几点" placeholder="23:00" width={76} value={clockWord(q().from)} onSave={time("from")} />
                  <Text style={{ ...type.body, color: token("foreground-secondary") }}>到</Text>
                  <Kept label="到几点" placeholder="08:00" width={76} value={clockWord(q().to)} onSave={time("to")} />
                </View>
              )}
            </If>
          </View>
        </Field>
      </If>
    </Card>
  );
}

const MODES: ApprovalMode[] = ["ask", "allow", "deny"];

/** What agents may do by themselves. Letting them all is held: it is the one thing here that acts without you. */
function Leave(props: { desk: Desk; s: Snapshot; onEdit: (agent: string) => void; onFailed: (text: string | null) => void }) {
  const held = heldChange();
  const on = () => props.s.settings.approvals;
  const own = () => props.s.agents.filter((a) => a.approvals && a.approvals !== on());
  const pick = (m: ApprovalMode) => {
    if (m === on()) return;
    const { desk } = props;
    const go = async (): Promise<Sent> => {
      const r = await desk.command({ kind: "settings_update", settings: { approvals: m } });
      return r.ok ? `改成了「${modeWord[m].label}」` : { failed: `没改成：${refusalWord(r)}` };
    };
    if (m === "allow") return held.start("让所有 agent 直接放行", go);
    void go().then((t) => props.onFailed(typeof t === "string" ? null : t.failed));
  };
  return (
    <Card gap={20}>
      <CardHead title="批准" />
      <Field label="agent 要跑命令、改文件时" hint={modeWord[on()].body}>
        <Choices label="agent 要跑命令、改文件时" items={MODES.map((id) => ({ id, label: modeWord[id].label }))} value={on()} onChange={(id) => pick(id as ApprovalMode)} />
      </Field>
      <HeldBar held={held} />
      <If when={own().length}>
        <View>
          <Each of={own()} key={(a) => a.id}>
            {(a, i) => (
              <Row first={i() === 0} onPress={phone() ? () => props.onEdit(a().id) : undefined}>
                <Face tone={a().tone} look={a().look} mood="idle" size={20} />
                <Text class="flex-1" style={{ ...type.body, color: token("foreground"), minWidth: 0, numberOfLines: 1 }}>{nameThen(a().name, `单独设了：${modeWord[a().approvals!].label}`)}</Text>
                <If when={!phone()}>
                  <Action go label="去改" onPress={() => props.onEdit(a().id)} />
                </If>
              </Row>
            )}
          </Each>
        </View>
      </If>
    </Card>
  );
}

const PROVIDERS: JudgeProvider[] = ["openai", "openrouter", "typesafe"];

/** What judges for every agent. Another provider needs its key first; the key kept is never shown. */
function Judging(props: { s: Snapshot; send: (c: Command) => Promise<boolean> }) {
  const j = () => props.s.judge;
  const picked = signal<JudgeProvider | null>(null);
  const on = () => picked() ?? j()?.provider ?? "";
  const key = signal("");
  /** Picked, and not what is kept: nothing is sent until its key is. */
  const fresh = () => picked() !== null && picked() !== j()?.provider;
  const pick = (id: string) => {
    if (id) return picked.set(id === j()?.provider ? null : (id as JudgeProvider));
    picked.set(null);
    if (j()) void props.send({ kind: "judge_set", judge: null });
  };
  const save = async () => {
    const given = key().trim();
    const provider = on();
    if (!given || !provider) return;
    const kept = !fresh() ? j() : undefined;
    if (await props.send({ kind: "judge_set", judge: { provider, key: given, ...(kept?.model ? { model: kept.model } : {}), ...(kept?.url ? { url: kept.url } : {}) } })) {
      key.set("");
      picked.set(null);
    }
  };
  return (
    <Card gap={20}>
      <CardHead title="判断" />
      <Field label="谁来判断要不要叫醒 agent" hint="「提醒」的「关注」里列出的地方来了东西，先问它值不值得叫醒 agent，不值得就算 agent 看过了。不用的话，照常叫醒">
        <Choices label="谁来判断要不要叫醒 agent" items={[{ id: "", label: "不用" }, ...PROVIDERS.map((id) => ({ id, label: providerWord[id] }))]} value={on()} onChange={pick} />
      </Field>
      <If when={on()}>
        <Field label={fresh() ? `${providerWord[on() as JudgeProvider]} 的密钥` : "换一个密钥"} hint={fresh() ? "存下才换过去。封好了才存，存下后不再显示" : "已经存着一个，不显示。要换就填新的"}>
          <View class="flex-row items-center gap-2">
            <TextField secret label="密钥" placeholder="sk-…" width={280} value={key()} onChange={(v) => key.set(v)} onSubmit={() => void save()} />
            <If when={key().trim()}>
              <Button label="存下" onPress={() => void save()} />
            </If>
          </View>
        </Field>
        <If when={!fresh() ? j() : null}>
          {(kept) => (
            <Field label="模型" hint="不写就用它默认的">
              <Kept label="模型" placeholder="默认的" width={280} value={kept().model ?? ""} onSave={(model) => props.send({ kind: "judge_set", judge: { provider: kept().provider, ...(model ? { model } : {}), ...(kept().url ? { url: kept().url } : {}) } })} />
            </Field>
          )}
        </If>
      </If>
    </Card>
  );
}

function Data(props: { s: Snapshot }) {
  const copied = signal(false);
  const used = () => [...new Set(props.s.agents.map((a) => a.runtime))].map((id) => runtimeName(props.s, id)).join("、");
  const copy = () => void Clipboard.writeText(props.s.host.home).then((w) => copied.set(w !== "failed"), () => undefined);
  const facts = () => [
    { title: "留在 agent 所在的电脑上的", body: "对话、记忆、任务、日志和用量，都在下面这个目录里，只有你的账号能读。消息平台、插件和判断用的密钥封好了才存" },
    { title: "会送出去的", body: `agent 读到的和说的，会给它用的运行时${used() ? `（${used()}）` : ""}，还有你接上的消息平台和插件${props.s.judge ? `。「关注」里列出的地方来的东西，先给 ${providerWord[props.s.judge.provider]} 判断` : ""}${props.s.pushTargets.length ? "。有几件事在等你，会经 pa-hub 发给手机提醒用的 ntfy 服务器" : ""}` },
    { title: "移除一个 agent", body: `先导出一份再停，数据 ${props.s.settings.keepRemoved} 天后删掉。导出的那份和备份都在「备份」那一页` },
  ];
  return (
    <Card gap={12}>
      <CardHead title="数据和隐私" />
      <View>
        <Each of={facts()} key={(f) => f.title}>
          {(f, i) => (
            <Row first={i() === 0} top>
              <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                <Text style={{ ...type.body, color: token("foreground") }}>{f().title}</Text>
                <Meta>{f().body}</Meta>
              </View>
            </Row>
          )}
        </Each>
      </View>
      <View class="flex-row items-center gap-3" style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: token("radius-row"), backgroundColor: token("muted") }}>
        <View selectable class="flex-1" style={{ minWidth: 0 }}>
          <Text style={{ ...type.caption, ...num, color: token("foreground") }}>{props.s.host.home}</Text>
        </View>
        <Action label={copied() ? "拷贝好了" : "拷贝"} onPress={copy} />
      </View>
    </Card>
  );
}

function About(props: { desk: Desk; s: Snapshot; onService: (on: boolean) => void }) {
  const h = () => props.s.host;
  const mine = appInfo().version;
  const differs = () => !!mine && h().versions.daemon !== mine;
  const busy = () => props.desk.replacing() === "now";
  const lost = () => {
    const st = props.desk.replacing();
    return st && st !== "now" ? `没换成${st.detail ? `：${st.detail}` : ""}` : null;
  };
  const rows = () => [
    { name: "应用", version: mine ?? "没有版本号" },
    { name: "daemon", version: h().versions.daemon },
    { name: "@rien7/agent", version: h().versions.kit },
    { name: "@botiverse/oar", version: h().versions.oar },
  ];
  return (
    <Fitted>
      {(wide) => (
        <Card gap={20}>
          <CardHead title="daemon 和版本" />
          <Field label="登录时启动 daemon" hint={atLoginWord(h())}>
            <If when={h().service} else={<Text style={{ ...type.body, color: token("foreground") }}>设不了</Text>}>
              {(v) => (
                <Switch label="登录时启动" on={v().on} onChange={(on) => props.onService(on)} />
              )}
            </If>
          </Field>
          <View>
            <Each of={rows()} key={(r) => r.name}>
              {(r, i) => (
                <Row first={i() === 0} dense>
                  <Text class={wide() ? "flex-1" : undefined} style={{ ...type.body, color: token("foreground"), minWidth: 0 }}>{r().name}</Text>
                  <Text style={{ ...type.caption, ...num, color: token("foreground-secondary") }}>{r().version}</Text>
                </Row>
              )}
            </Each>
          </View>
          <If when={h().update && !props.desk.replace()}>
            <HostUpdateLine desk={props.desk} s={props.s} />
          </If>
          <If when={differs()}>
            <View class="flex-row flex-wrap items-center gap-3">
              <Text style={{ ...type.caption, color: token("foreground-secondary"), flexShrink: 1 }}>{busy() ? "正在换成应用这边的，手上的事做完就换" : `在运行的 daemon 是 ${h().versions.daemon}，应用是 ${mine}`}</Text>
              <If when={!busy() ? props.desk.replace() : null}>{(replace) => <Button small label="换成应用这边的" onPress={() => replace()()} />}</If>
            </View>
          </If>
          <Failed text={lost()} />
        </Card>
      )}
    </Fitted>
  );
}
