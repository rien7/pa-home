// One agent's own page, which a face in the strip (or its card on 现在) opens:
// who it is and what it is doing, with the two ways on from its card (its
// record, its settings); what waits on you; what is under way; next and just
// now; what is off in what is its. Its settings are a page of their own: all
// that is its, each row how it stands and the way to where it is changed, and
// what is done to it as a whole last.
import { signal, Text, token, View } from "nsh";

import { Action, Actions, Card, CardHead, col, cols, Glyph, Group, IconButton, ListRow, Meta, Page, phone, Row, Tag, type } from "../components";
import { Chevron } from "../components/base/Chevron";
import type { AgentView, Snapshot } from "../../protocol/src/index.ts";
import type { AskRef } from "../data/alerts";
import type { Desk } from "../data/desk";
import type { Extended } from "../data/extensions";
import type { Hosts } from "../data/hosts";
import { awayOf } from "../data/ids";
import { bridgeName, effortWord, levelWord, modeWord, nameThen, refusalWord, runtimeName, tierWord, troublesOf } from "../data/words";
import { AskList } from "./Asks";
import { BridgeNotice } from "./Contacts";
import { Overviews } from "./Extensions";
import { Apart, Next, Presence, Recent, UnderWay } from "./Home";
import { QuotaNotice } from "./Usage";
import { Failed, ofExtension, Quiet, type Section } from "./parts";

/** Where its page leads, each for this agent. */
export type AgentWays = {
  /** One of the app's pages, showing this agent's things. */
  onSection: (id: Section) => void;
  onRecord: () => void;
  onSettings: () => void;
  onTask?: (agent: string, id: string) => void;
  onFix?: (runtime: string) => void;
  onUsage?: () => void;
};

/** What does not work in its plugins, each in a line. */
const pluginTroubles = (s: Snapshot, id: string) => troublesOf(s, id, 0).filter((x) => /^(own|plugin|part|package)\//.test(x.id)).map((x) => x.text);

/** What is off in what is its, each with the way to where it is settled. */
function offOf(s: Snapshot, id: string): { key: string; title: string; sub?: string; to: Section }[] {
  const plugins = pluginTroubles(s, id);
  const findings = s.memory.find((m) => m.agent === id)?.findings ?? 0;
  const strangers = s.strangers.filter((x) => x.agent === id).length;
  return [
    ...(plugins.length ? [{ key: "plugins", title: `插件 ${plugins.length} 项待处理`, ...(plugins.length === 1 ? { sub: plugins[0] } : {}), to: "plugins" as Section }] : []),
    ...(findings ? [{ key: "memory", title: `记忆 ${findings} 处待处理`, to: "memory" as Section }] : []),
    ...(strangers ? [{ key: "contacts", title: `${strangers} 条陌生来信`, to: "contacts" as Section }] : []),
  ];
}

/** An overview entry whose end is what to do with it (on a phone, the row is the way): the action keeps the row's edge where a source icon would be. */
function ActEntry(props: { title: string; sub?: string; act: string; first?: boolean; onPress: () => void }) {
  return (
    <Row top first={props.first} onPress={phone() ? props.onPress : undefined}>
      <View style={{ paddingTop: 3 }}>
        <Glyph status="waiting" />
      </View>
      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
        <Text style={{ ...type.body, color: token("foreground") }}>{props.title}</Text>
        <If when={props.sub}>
          <Meta>{props.sub}</Meta>
        </If>
      </View>
      <If when={!phone()} else={<Chevron />}>
        <Action go edge="end" label={props.act} name={`${props.title}：${props.act}`} onPress={props.onPress} />
      </If>
    </Row>
  );
}

/** Its page. */
export function AgentHome(props: AgentWays & { desk: Desk; agent: string; extended?: Extended; on?: string; /** The ask to put first: a notice led to it. */ ask?: AskRef }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const a = () => s().agents.find((x) => x.id === props.agent);
  const off = () => offOf(s(), props.agent);
  const ways = (me: AgentView) => (
    <View class="flex-row items-center gap-1" style={{ marginRight: -8 }}>
      <IconButton icon="journal" label={`${me.name} · 记录`} onPress={props.onRecord} />
      <IconButton icon="settings" label={`${me.name} · 设置`} onPress={props.onSettings} />
    </View>
  );
  const offCard = () => (
    <If when={off().length}>
      <Card gap={0}>
        <CardHead title="配置问题" count={off().length} />
        <Each of={off()} key={(o) => o.key}>
          {(o, i) => <ActEntry first={i() === 0} title={o().title} sub={o().sub} act="查看" onPress={() => props.onSection(o().to)} />}
        </Each>
      </Card>
    </If>
  );
  const underWay = () => (
    <Card gap={0}>
      <CardHead title="进行中" more="任务" onMore={() => props.onSection("tasks")} />
      <UnderWay s={s()} scope={props.agent} bare onTask={props.onTask} />
    </Card>
  );
  /** Its conversations with others, while there are some. */
  const apart = (me: AgentView) => (
    <If when={me.apart.length}>
      <Card gap={0}>
        <CardHead title="和别人的对话" more="联系人" onMore={() => props.onSection("contacts")} />
        <Apart s={s()} agent={me} />
      </Card>
    </If>
  );
  const around = () => (
    <Card gap={0}>
      <CardHead title="即将" more="提醒" onMore={() => props.onSection("reminders")} />
      <Next s={s()} scope={props.agent} limit={2} bare />
      <View style={{ paddingTop: 16 }}>
        <CardHead title="最近" more="记录" onMore={props.onRecord} />
      </View>
      <Recent s={s()} scope={props.agent} limit={2} bare />
    </Card>
  );
  return (
    <If when={a()} else={<Page><Quiet text="这个 agent 不在了" /></Page>}>
      {(me) => (
        <Page>
          <Presence s={s()} agent={me()} on={props.on} onFix={props.onFix} aside={ways(me())} />
          <QuotaNotice s={s()} scope={props.agent} onUsage={props.onUsage} />
          <BridgeNotice s={s()} scope={props.agent} onContacts={() => props.onSection("contacts")} />
          <If
            when={phone()}
            else={
              <View style={cols()}>
                <View class="gap-4" style={col(1.2)}>
                  <AskList desk={props.desk} items={s().asks.filter((x) => x.agent === props.agent)} first={props.ask} />
                  {offCard()}
                </View>
                <View class="gap-4" style={col(1)}>
                  {underWay()}
                  {apart(me())}
                  {around()}
                  <Overviews extended={props.extended} scope={props.agent} onOpen={(id) => props.onSection(ofExtension(id))} />
                </View>
              </View>
            }
          >
            <AskList desk={props.desk} items={s().asks.filter((x) => x.agent === props.agent)} first={props.ask} />
            {underWay()}
            {apart(me())}
            {around()}
            <Overviews extended={props.extended} scope={props.agent} onOpen={(id) => props.onSection(ofExtension(id))} />
            {offCard()}
          </If>
        </Page>
      )}
    </If>
  );
}

/** One fact of the agent: what it is, how it stands, and where it is changed. */
type Fact = { label: string; value: string; tag?: { text: string; tone?: "wait" | "live" }; onPress: () => void };
type Block = { title: string; facts: Fact[] };

const many = (xs: string[], none: string) => (xs.length ? xs.join("、") : none);

/** All that is its, by what one comes to it for. */
function blocksOf(s: Snapshot, a: AgentView, go: { form: () => void; section: (id: Section) => void; project: (id: string) => void }): Block[] {
  const id = a.id;
  const bridges = s.bridges.filter((b) => b.agent === id);
  const linked = bridges.filter((b) => b.state === "open").map((b) => bridgeName[b.bridge]);
  const unlinked = (Object.keys(bridgeName) as (keyof typeof bridgeName)[]).filter((k) => !bridges.some((b) => b.bridge === k && b.state === "open")).map((k) => bridgeName[k]);
  const expired = bridges.filter((b) => b.state === "expired").map((b) => bridgeName[b.bridge]);
  const plugins = s.plugins.filter((p) => p.agent === id).map((p) => p.name);
  const pluginsOff = pluginTroubles(s, id).length;
  const contacts = s.contacts.filter((c) => c.agent === id).length;
  const groups = s.groups.filter((g) => g.agent === id).length;
  const strangers = s.strangers.filter((x) => x.agent === id).length;
  const rules = s.rules.filter((r) => r.agent === id && r.state === "on");
  const att = s.attention.find((v) => v.agent === id);
  const memory = s.memory.find((m) => m.agent === id);
  const home = s.projects.find((p) => p.kind === "home" && p.agents.includes(id));
  const todos = home?.mounts.flatMap((m) => (m.plugin === "todo" ? m.items.filter((t) => !t.doneAt) : [])) ?? [];
  const grants = s.grants.filter((g) => g.agent === id).length;
  return [
    {
      title: "运行",
      facts: [
        { label: "运行时与模型", value: [runtimeName(s, a.runtime), a.model ?? "默认模型", a.effort ? effortWord(a.effort) : "", a.serviceTier ? tierWord(a.serviceTier) : ""].filter(Boolean).join(" · "), onPress: go.form },
        { label: "工作目录", value: a.cwd ?? "独立目录", onPress: go.form },
        { label: "并发 worker", value: a.maxWorkers ? String(a.maxWorkers) : "默认", onPress: go.form },
        { label: "命令与文件审批", value: a.approvals ? modeWord[a.approvals].label : `跟随全局：${modeWord[s.settings.approvals].label}`, onPress: go.form },
      ],
    },
    {
      title: "连接",
      facts: [
        { label: "消息平台", value: [linked.length ? nameThen(linked.join("、"), "已连接") : "", unlinked.length ? nameThen(unlinked.join("、"), "未连接") : ""].filter(Boolean).join(" · "), ...(expired.length ? { tag: { text: `${expired.join("、")} 已过期`, tone: "wait" as const } } : {}), onPress: () => go.section("contacts") },
        { label: "插件", value: many(plugins, "未添加"), ...(pluginsOff ? { tag: { text: `${pluginsOff} 项待处理`, tone: "wait" as const } } : {}), onPress: () => go.section("plugins") },
        { label: "联系人", value: [`${contacts} 人`, groups ? `${groups} 个群` : ""].filter(Boolean).join(" · "), ...(strangers ? { tag: { text: `${strangers} 条陌生来信`, tone: "wait" as const } } : {}), onPress: () => go.section("contacts") },
      ],
    },
    {
      title: "触发",
      facts: [
        { label: "规则", value: many(rules.map((r) => r.title), "无启用的规则"), ...(rules.length ? { tag: { text: `${rules.length} 条启用`, tone: "live" as const } } : {}), onPress: () => go.section("reminders") },
        { label: "关注", value: att?.on ? [levelWord[att.level], att.concerns.length ? `${att.concerns.length} 个主题` : "", att.sources.length ? `${att.sources.length} 个来源` : ""].filter(Boolean).join(" · ") : "未启用", ...(att?.on ? { tag: { text: "已启用", tone: "live" as const } } : {}), onPress: () => go.section("reminders") },
      ],
    },
    {
      title: "记忆与授权",
      facts: [
        { label: "记忆", value: memory ? `${memory.notes} 篇笔记` : "无", ...(memory?.findings ? { tag: { text: `${memory.findings} 处待处理`, tone: "wait" as const } } : {}), onPress: () => go.section("memory") },
        ...(home ? [{ label: "待办", value: todos.length ? `${todos.length} 项未完成` : "无未完成", onPress: () => go.project(home.id) }] : []),
        { label: "授权", value: grants ? `${grants} 项长期授权` : "无", onPress: () => go.section("grants") },
      ],
    },
  ];
}

function FactRow(props: { f: Fact; first?: boolean }) {
  return (
    <View style={{ borderTopWidth: props.first ? 0 : 1, borderColor: token("border") }}>
      <ListRow inCard onPress={props.f.onPress}>
        <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
          <View class="flex-row items-center gap-2">
            <Text class="flex-1" style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{props.f.label}</Text>
            <If when={props.f.tag}>{(t) => <Tag text={t().text} tone={t().tone} />}</If>
          </View>
          <Meta one>{props.f.value}</Meta>
        </View>
        <If when={!phone()}>
          <Chevron />
        </If>
      </ListRow>
    </View>
  );
}

function BlockCard(props: { b: Block }) {
  return (
    <Card gap={8}>
      <CardHead title={props.b.title} />
      <View>
        <Each of={props.b.facts} key={(f) => f.label}>{(f, i) => <FactRow f={f()} first={i() === 0} />}</Each>
      </View>
    </Card>
  );
}

/** Its settings: all that is its, and what is done to it as a whole, last; 移除 the only red. */
export function AgentSettings(props: {
  desk: Desk;
  agent: string;
  hosts?: Hosts;
  /** Back to its page; on a phone the bar has the way back. */
  onBack?: () => void;
  onSection: (id: Section) => void;
  onProject: (id: string) => void;
  /** To the form of what it runs on, its name and its look; there too: a template of it, and the way to another computer. */
  onForm: () => void;
  onLike: (agent: string) => void;
  onRemove: (agent: string, name: string) => void;
}) {
  const s = () => props.desk.snapshot() as Snapshot;
  const a = () => s().agents.find((x) => x.id === props.agent);
  const failed = signal<string | null>(null);
  const hold = async (me: AgentView) => {
    const paused = me.state === "paused";
    const r = await props.desk.command({ kind: paused ? "agent_resume" : "agent_pause", agent: me.id });
    failed.set(r.ok ? null : `${paused ? "没能继续" : "没能暂停"}：${refusalWord(r)}`);
  };
  const blocks = (me: AgentView) => blocksOf(s(), me, { form: props.onForm, section: props.onSection, project: props.onProject });
  return (
    <If when={a()} else={<Page><Quiet text="这个 agent 不在了" /></Page>}>
      {(me) => (
        <If
          when={phone()}
          else={
            <Page>
              <If when={props.onBack}>
                {(back) => (
                  <View class="flex-row">
                    <Action lead="back" edge="start" label={me().name} name={`回到${me().name}`} onPress={back()} />
                  </View>
                )}
              </If>
              <Text accessibilityLevel={1} style={{ ...type.title, color: token("foreground") }}>{nameThen(me().name, "· 设置")}</Text>
              <Failed text={failed()} />
              <View style={cols(860)}>
                <View class="gap-4" style={col(1, 860)}>
                  <Each of={blocks(me()).slice(0, 2)} key={(b) => b.title}>{(b) => <BlockCard b={b()} />}</Each>
                </View>
                <View class="gap-4" style={col(1, 860)}>
                  <Each of={blocks(me()).slice(2)} key={(b) => b.title}>{(b) => <BlockCard b={b()} />}</Each>
                  <Card gap={12}>
                    <CardHead title="管理" />
                    <Actions edge="start">
                      <Action label={me().state === "paused" ? "继续" : "暂停"} onPress={() => void hold(me())} />
                      <Action label="复制为新 agent" go onPress={() => props.onLike(me().id)} />
                      <Action label="存为模板" go onPress={props.onForm} />
                      <If when={props.hosts && !awayOf(me())}>
                        <Action label="迁移到其他电脑" go onPress={props.onForm} />
                      </If>
                      <Action label="移除" tone="danger" onPress={() => props.onRemove(me().id, me().name)} />
                    </Actions>
                  </Card>
                </View>
              </View>
            </Page>
          }
        >
          <Page
            foot={[
              { label: me().state === "paused" ? "继续" : "暂停", onPress: () => void hold(me()) },
              { label: "复制为新 agent", onPress: () => props.onLike(me().id) },
              { label: "移除", tone: "danger", onPress: () => props.onRemove(me().id, me().name) },
            ]}
          >
            <Failed text={failed()} />
            <Each of={blocks(me())} key={(b) => b.title}>
              {(b) => (
                <Group title={b().title}>
                  <Each of={b().facts} key={(f) => f.label}>{(f, i) => <FactRow f={f()} first={i() === 0} />}</Each>
                </Group>
              )}
            </Each>
          </Page>
        </If>
      )}
    </If>
  );
}
