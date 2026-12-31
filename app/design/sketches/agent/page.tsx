// One agent's own page: everything that is its, in one place, where today it is
// spread over 现在 (its settings, pause, remove), 插件, 联系人 (its messengers),
// 提醒 (its rules and what it watches), 记忆 (who it is, its todos and plugins)
// and 授权. Two directions that were not taken: A, a hub of rows that each say how
// it stands and open where it is changed; B, the agent's page in tabs, its
// settings edited in place. The one taken is in the app (screens/Agent.tsx).
// A sketch: the words are drawn here, the data is the fixture's.
import { signal, Text, token, View } from "nsh";
import { createNavStack, NavStack } from "nsh/base";

import { Action, Actions, AppShell, Button, Card, CardHead, col, cols, Face, Glyph, Group, ListRow, Meta, Page, PhoneScreen, PhoneShell, type PhoneTab, phone, Tag, type, Views, type ShellAgent, type ShellSection, type Status } from "../../../components";
import { Chevron } from "../../../components/base/Chevron";
import type { Snapshot } from "../../../../protocol/src/index.ts";
import { fixedDesk } from "../../../data/desk";
import { memory, messages, models, usual } from "../../../data/fixture";
import { moodOf, openAsks, statusOf } from "../../../data/words";
import { AgentForm, draftOf } from "../../../screens/AgentForm";

const s: Snapshot = usual;
const ID = "work";
const me = s.agents.find((a) => a.id === ID)!;

/** One fact of the agent: what it is, how it stands, and that it opens where it is changed. */
type Fact = { label: string; value: string; tag?: { text: string; tone?: "wait" | "live" | "plain" }; status?: Status };
type Block = { title: string; facts: Fact[]; more?: string };

/** What is its, by what one comes to it for. */
const BLOCKS: Block[] = [
  {
    title: "运行",
    facts: [
      { label: "运行时与模型", value: "Claude Code · Opus · 思考强度很高 · 快速" },
      { label: "工作目录", value: "独立目录" },
      { label: "并发 worker", value: "默认（上限 4）" },
      { label: "命令与文件审批", value: "跟随全局：每次询问" },
    ],
  },
  {
    title: "连接",
    facts: [
      { label: "消息平台", value: "Telegram 已连接 · 微信、飞书未连接", status: "done" },
      { label: "插件", value: "notes、tracker、field-notes", tag: { text: "tracker 缺 1 项配置", tone: "wait" } },
      { label: "联系人", value: "2 人 · 1 个群", tag: { text: "1 条陌生来信", tone: "wait" } },
    ],
  },
  {
    title: "触发",
    facts: [
      { label: "规则", value: "早上说今天的会、会前提醒", tag: { text: "2 条启用", tone: "live" } },
      { label: "关注", value: "2 个主题 · 2 个来源", tag: { text: "已启用", tone: "live" } },
    ],
  },
  {
    title: "记忆与授权",
    facts: [
      { label: "身份说明", value: "像熟人发消息那样说话，先说结果…" },
      { label: "记忆", value: "13 条", tag: { text: "3 条待确认", tone: "wait" } },
      { label: "待办", value: "2 项未完成" },
      { label: "授权", value: "4 项长期授权" },
    ],
  },
];

function FactRow(props: { f: Fact; first?: boolean }) {
  return (
    <View style={{ borderTopWidth: props.first ? 0 : 1, borderColor: token("border") }}>
      <ListRow inCard>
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

/** Who it is and how it is now, with what is done to it as a whole. */
function Head(props: { compact?: boolean }) {
  return (
    <View class="gap-4">
      <View class="flex-row items-center gap-4">
        <Face tone={me.tone} mood={moodOf(me, s)} size={props.compact ? 40 : 56} badge />
        <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
          <Text style={{ ...(props.compact ? type.title : type.display), color: token("foreground") }}>{me.name}</Text>
          <View class="flex-row items-center gap-2">
            <Glyph status="live" />
            <Meta one>在回飞书 · Ann · Claude Code · Opus</Meta>
          </View>
        </View>
        <If when={!phone()}>
          <Actions buttons>
            <Button small label="暂停" />
            <Button small label="照着它建" />
          </Actions>
        </If>
      </View>
    </View>
  );
}

/** A: the hub. Each fact a row that says how it stands and opens where it is changed. */
export function Hub() {
  return (
    <Page>
      <Head />
      <View style={cols(860)}>
        <View class="gap-4" style={col(1, 860)}>
          <Each of={BLOCKS.slice(0, 2)} key={(b) => b.title}>{(b) => <BlockCard b={b()} />}</Each>
        </View>
        <View class="gap-4" style={col(1, 860)}>
          <Each of={BLOCKS.slice(2)} key={(b) => b.title}>{(b) => <BlockCard b={b()} />}</Each>
          <Elsewhere />
        </View>
      </View>
    </Page>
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

/** What is done to it as a whole, last and quiet; 移除 is the only red. */
function Elsewhere() {
  return (
    <Card gap={12}>
      <CardHead title="它自己" />
      <Meta>存成模板，以后照着建；搬到别的电脑，对话、记忆、任务和文件跟着走</Meta>
      <Actions edge="start">
        <Action label="存成模板" />
        <Action label="搬到别的电脑" go />
        <Action label="移除" tone="danger" />
      </Actions>
    </Card>
  );
}

/** A, on a phone: the same blocks as the system's grouped lists, what is done to it at the foot. */
export function HubPhone() {
  const stack = createNavStack(["it"]);
  const tabs: PhoneTab[] = [
    { id: "now", label: "现在", icon: "now", count: 2 },
    { id: "streams", label: "对话", icon: "streams", count: 1 },
    { id: "tasks", label: "任务", icon: "tasks", count: 2 },
    { id: "reminders", label: "提醒", icon: "reminders" },
    { id: "more", label: "更多", icon: "more" },
  ];
  return (
    <PhoneShell tabs={tabs} on="now" onTab={() => {}} deep>
      {() => (
        <NavStack state={stack} style={{ flex: 1 }}>
          {() => (
    <PhoneScreen title={me.name} onBack={() => {}}>
      <Page foot={[{ label: "暂停", onPress: () => {} }, { label: "复制为新 agent", onPress: () => {} }, { label: "移除", tone: "danger", onPress: () => {} }]}>
        <Head compact />
        <Each of={BLOCKS} key={(b) => b.title}>
          {(b) => (
            <Group title={b().title}>
              <Each of={b().facts} key={(f) => f.label}>{(f, i) => <FactRow f={f()} first={i() === 0} />}</Each>
            </Group>
          )}
        </Each>
      </Page>
    </PhoneScreen>
          )}
        </NavStack>
      )}
    </PhoneShell>
  );
}

const TABS = ["今天", "设置", "接上的", "记着的"];

/** B: the agent's page in tabs; 设置 is the form itself, edited in place. */
export function Tabbed(props: { tab: number }) {
  const on = signal(props.tab);
  const desk = fixedDesk(s, messages, memory, models);
  const draft = signal(draftOf(s, ID)!);
  return (
    <Page>
      <Head />
      <Views label="看它的哪一面" items={TABS} on={on()} onChange={(i) => on.set(i)} />
      <If when={on() === 1}>
        <View style={{ width: "100%", maxWidth: 640 }}>
          <Card>
            <AgentForm desk={desk} draft={draft()} onDraft={(d) => draft.set(d)} onDone={() => {}} onRuntime={() => {}} />
          </Card>
        </View>
      </If>
      <If when={on() === 2}>
        <View class="gap-4" style={{ width: "100%", maxWidth: 760 }}>
          <BlockCard b={BLOCKS[1]!} />
          <BlockCard b={BLOCKS[2]!} />
        </View>
      </If>
      <If when={on() === 3}>
        <View class="gap-4" style={{ width: "100%", maxWidth: 760 }}>
          <BlockCard b={BLOCKS[3]!} />
          <Elsewhere />
        </View>
      </If>
      <If when={on() === 0}>
        <Card>
          <Meta>今天：就是现在的「现在」选了它以后的那一页（它的一天、等你、进行中、接下来），这里不重画</Meta>
        </Card>
      </If>
    </Page>
  );
}

/** The agents in the strip: their faces, and in the hint how each is and what waits. */
const agents: ShellAgent[] = s.agents.map((a) => ({ id: a.id, name: a.name, tone: a.tone, mood: moodOf(a, s), sub: statusOf(a, s), badge: openAsks(s).some((x) => x.agent === a.id) }));
/** The sidebar as it is. */
const sections: ShellSection[] = [
  { id: "now", label: "现在", icon: "now", count: 2, urgent: true },
  { id: "streams", label: "对话", icon: "streams", count: 1 },
  { id: "tasks", label: "任务", icon: "tasks", count: 2 },
  { id: "reminders", label: "提醒", icon: "reminders", count: 2 },
  { id: "projects", label: "项目", icon: "projects", group: "它记着的" },
  { id: "memory", label: "记忆", icon: "memory", count: 3, group: "它记着的" },
  { id: "contacts", label: "联系人", icon: "contacts", count: 1, group: "它记着的" },
  { id: "grants", label: "授权", icon: "grants", group: "它记着的" },
  { id: "journal", label: "日志", icon: "journal", group: "回头看" },
  { id: "usage", label: "用量", icon: "usage", group: "回头看" },
  { id: "plugins", label: "插件", icon: "plugins", foot: true },
  { id: "runtimes", label: "运行时", icon: "runtimes", foot: true },
  { id: "settings", label: "设置", icon: "settings", foot: true },
];

/** Placed in the app's shell. `strip`: the faces at the top are ways to each agent's page (no 全部); `open`: whose page is open. Left out: the strip as it is today, a filter. */
export function InShell(props: { strip?: boolean; open?: string; section?: string; children: any }) {
  return (
    <AppShell agents={agents} sections={props.strip ? sections.filter((x) => x.group !== "回头看") : sections} all={!props.strip} scope={props.open ?? (props.strip ? "" : ID)} section={props.section ?? ""} footer="已连上 daemon" onAdd={() => {}}>
      {props.children}
    </AppShell>
  );
}
