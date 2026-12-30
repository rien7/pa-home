// Sketch: the app on a phone, the way a phone is held. The sections that are
// opened many times a day are tabs at the bottom, under the thumb; the rest is
// one list behind 更多. Who is shown (全部 or one agent) is a button at the
// top. A detail opens as a screen of its own, with the way back at the top
// left, and the tab bar steps aside for a conversation.
//
// On iOS the tab bar is the system's (`TabBar` of nsh/mobile: UITabBar, Liquid
// Glass on iOS 26), the screens a `NavStack` of `NavPage`s (big titles, back by
// swiping from the edge, the tab bar hidden on a pushed page) and the header's
// buttons the system's; the canvas has none of them, so they are drawn here as
// stand-ins, with an iPhone's safe area.
import { Scroll, Text, token, View } from "nsh";

import { Button, Face, floatShadow, Glyph, Icon, type IconName, num, Steps, Tag, type, type Tone } from "../../../components";
import type { Snapshot, TaskView } from "../../../../protocol/src/index.ts";
import { agentOf, forProject, hm, originOf, stepsOf, taskLine, taskStatus, underWay } from "../../../data/words";

export const TABS: { id: string; label: string; icon: IconName }[] = [
  { id: "now", label: "现在", icon: "now" },
  { id: "streams", label: "对话", icon: "streams" },
  { id: "tasks", label: "任务", icon: "tasks" },
  { id: "reminders", label: "提醒", icon: "reminders" },
  { id: "more", label: "更多", icon: "settings" },
];

/** An iPhone's insets: the status bar with the Dynamic Island above, the home indicator below. On a phone the app reads them from `safeArea()`; the canvas has none, so the sketch takes these. */
export const IPHONE = { top: 62, bottom: 34 };
/** Room the floating tab bar takes over the home indicator, for what scrolls under it. */
export const UNDER_TABS = IPHONE.bottom + 62 + 16;

/** The stand-in for the system's tab bar on iOS 26: a capsule of Liquid Glass floating over the content, above the home indicator; the picked tab sits on a lens of its own, a count is a badge. */
export function TabBar(props: { on: string; badges?: Record<string, number> }) {
  return (
    <View
      class="flex-row items-center"
      style={{ position: "absolute", left: 16, right: 16, bottom: IPHONE.bottom - 12, height: 62, paddingHorizontal: 4, borderRadius: 31, glassEffect: "regular interactive", backdropFilter: "blur(24px)", backgroundColor: token("card"), opacity: 0.96, borderWidth: 1, borderColor: token("border"), boxShadow: floatShadow }}
    >
      <Each of={TABS}>
        {(t) => (
          <View role="button" accessibilityLabel={t().label} accessibilityState={{ selected: t().id === props.on }} class="flex-1 items-center justify-center gap-1" style={{ height: 54, borderRadius: 27, backgroundColor: t().id === props.on ? token("muted") : "transparent" }}>
            <View>
              <Icon name={t().icon} size={22} color={t().id === props.on ? token("foreground") : token("foreground-secondary")} />
              <If when={props.badges?.[t().id]}>
                <View class="items-center justify-center" style={{ position: "absolute", top: -4, left: 14, minWidth: 16, height: 16, paddingHorizontal: 4, borderRadius: 8, backgroundColor: token("wait") }}>
                  <Text style={{ ...type.micro, ...num, color: token("primary-foreground"), fontWeight: "600" }}>{props.badges![t().id]}</Text>
                </View>
              </If>
            </View>
            <Text style={{ ...type.micro, color: t().id === props.on ? token("foreground") : token("foreground-secondary"), fontWeight: t().id === props.on ? "600" : "400" }}>{t().label}</Text>
          </View>
        )}
      </Each>
    </View>
  );
}

/** A round glass button of the system's header (iOS 26), at least a finger wide. */
function GlassButton(props: { label: string; children: any }) {
  return (
    <View role="button" accessibilityLabel={props.label} class="flex-row items-center justify-center gap-1" style={{ minWidth: 44, height: 44, paddingHorizontal: 10, borderRadius: 22, glassEffect: "regular interactive", backdropFilter: "blur(24px)", backgroundColor: token("card"), borderWidth: 1, borderColor: token("border"), boxShadow: floatShadow }}>
      {props.children}
    </View>
  );
}

/** A screen's top, under the status bar: who is shown at the right and a big title (none: the page says its own), or, opened from a list, the way back and a small title. */
export function NavBar(props: { title: string; back?: string; tones?: Tone[] }) {
  return (
    <If
      when={props.back}
      else={
        <View class="gap-1" style={{ paddingTop: IPHONE.top, paddingHorizontal: 16, paddingBottom: 8, backgroundColor: token("background") }}>
          <View class="flex-row items-center justify-end">
            <GlassButton label="看谁：全部">
              <Each of={props.tones ?? (["blue", "green"] as Tone[])}>{(t) => <Face tone={t()} mood="idle" size={20} />}</Each>
              <Text style={{ ...type.caption, color: token("foreground"), paddingLeft: 2 }}>全部</Text>
            </GlassButton>
          </View>
          <If when={props.title}>
            <Text style={{ ...type.display, color: token("foreground") }}>{props.title}</Text>
          </If>
        </View>
      }
    >
      <View class="flex-row items-center gap-2" style={{ paddingTop: IPHONE.top, paddingBottom: 6, paddingHorizontal: 16, backgroundColor: token("background") }}>
        <GlassButton label={`回${props.back}`}>
          <Text style={{ ...type.title, color: token("foreground") }}>‹</Text>
        </GlassButton>
        <Text class="flex-1" style={{ ...type.read, fontWeight: "600", color: token("foreground"), textAlign: "center", numberOfLines: 1 }}>{props.title}</Text>
        <View style={{ width: 44 }} />
      </View>
    </If>
  );
}

/** What the phone draws itself, for the canvas only: the status bar with the Dynamic Island, and the home indicator. */
function Device() {
  return (
    <>
      <View data-seji-layer="ignore" class="flex-row items-center" style={{ position: "absolute", top: 0, left: 0, right: 0, height: 54, paddingHorizontal: 36 }}>
        <Text style={{ ...type.body, ...num, fontWeight: "600", color: token("foreground") }}>9:41</Text>
        <View class="flex-1 items-center">
          <View style={{ width: 124, height: 36, borderRadius: 18, backgroundColor: "#000000" }} />
        </View>
        <Text style={{ ...type.caption, color: token("foreground") }}>▮▮▮</Text>
      </View>
      <View data-seji-layer="ignore" class="items-center" style={{ position: "absolute", left: 0, right: 0, bottom: 8 }}>
        <View style={{ width: 140, height: 5, borderRadius: 3, backgroundColor: token("foreground") }} />
      </View>
    </>
  );
}

/** A phone's screen: its top, what it shows (scrolling under the tab bar), the tab bar unless it stepped aside, and the phone's own parts. */
export function Phone(props: { children: any; title: string; tab?: string; back?: string; badges?: Record<string, number>; bare?: boolean }) {
  return (
    <View class="flex-1" style={{ backgroundColor: token("background") }}>
      <If when={!props.bare}>
        <NavBar title={props.title} back={props.back} />
      </If>
      <View class="flex-1">{props.children}</View>
      <If when={props.tab}>{(t) => <TabBar on={t()} badges={props.badges} />}</If>
      <Device />
    </View>
  );
}

/** Rows grouped under a small heading, edge to edge on the card's width: a phone's list. */
export function Group(props: { title?: string; children: any; foot?: string }) {
  return (
    <View class="gap-2">
      <If when={props.title}>
        <Text style={{ ...type.caption, fontWeight: "600", color: token("muted-foreground"), paddingHorizontal: 16 }}>{props.title}</Text>
      </If>
      <View style={{ backgroundColor: token("card"), borderRadius: token("radius"), borderWidth: 1, borderColor: token("border"), overflow: "hidden" }}>{props.children}</View>
      <If when={props.foot}>
        <Text style={{ ...type.caption, color: token("muted-foreground"), paddingHorizontal: 16 }}>{props.foot}</Text>
      </If>
    </View>
  );
}

/** One row of a group: at least a finger high, the whole row opens what it names. */
export function Item(props: { children: any; first?: boolean; open?: boolean; lead?: any }) {
  return (
    <View role="button" class="flex-row items-center gap-3" style={{ minHeight: 52, paddingVertical: 10, paddingLeft: 16, paddingRight: 12 }}>
      <If when={props.lead}>{props.lead}</If>
      <View class="flex-1" style={{ minWidth: 0, alignSelf: "stretch", justifyContent: "center", borderTopWidth: props.first ? 0 : 1, borderColor: token("border"), marginTop: props.first ? 0 : -10, paddingTop: props.first ? 0 : 10 }}>
        {props.children}
      </View>
      <If when={props.open !== false}>
        <Text style={{ ...type.read, color: token("muted-foreground") }}>›</Text>
      </If>
    </View>
  );
}

const groups: { title: string; pick: (t: TaskView) => boolean }[] = [
  { title: "等你", pick: (t) => t.status === "waiting" || t.status === "question" },
  { title: "进行中", pick: (t) => t.status === "running" },
  { title: "没做成", pick: (t) => t.status === "failed" || t.status === "cancelled" },
  { title: "做完的", pick: (t) => t.status === "done" },
];

/** 任务 on a phone: grouped rows; stopping one is on its page. */
export function PhoneTasks(props: { s: Snapshot }) {
  return (
    <Scroll class="flex-1" contentClass="gap-6" contentStyle={{ paddingHorizontal: 16, paddingBottom: UNDER_TABS }}>
      <Each of={groups.filter((g) => props.s.tasks.some(g.pick))}>
        {(g) => (
          <Group title={`${g().title} ${props.s.tasks.filter(g().pick).length}`}>
            <Each of={props.s.tasks.filter(g().pick)}>
              {(t, i) => (
                <Item first={i() === 0} lead={<Glyph status={taskStatus(t().status)} />}>
                  <View class="gap-1">
                    <View class="flex-row items-center gap-2">
                      <Text style={{ ...type.read, color: token("foreground"), flexShrink: 1, numberOfLines: 1 }}>{t().title}</Text>
                      <View class="flex-1" />
                      <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{underWay(t()) ? `${hm(t().startedAt)} 起` : hm(t().lastAt)}</Text>
                    </View>
                    <Text style={{ ...type.caption, color: t().status === "failed" ? token("destructive") : token("muted-foreground"), numberOfLines: 1 }}>{taskLine(t())}</Text>
                  </View>
                </Item>
              )}
            </Each>
          </Group>
        )}
      </Each>
    </Scroll>
  );
}

/** One task's page, opened from the list: what it is at, then the one thing to do with it, full width under the thumb. */
export function PhoneTask(props: { s: Snapshot; t: TaskView }) {
  const t = () => props.t;
  const st = () => stepsOf(t());
  return (
    <View class="flex-1">
      <Scroll class="flex-1" contentClass="gap-6 pt-6 pb-6" contentStyle={{ paddingHorizontal: 16 }}>
        <View class="gap-2">
          <View class="flex-row items-center gap-2">
            <Glyph status={taskStatus(t().status)} />
            <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`${hm(t().startedAt)} 起 · ${[t().profile, originOf(props.s, t().agent, t().origin)].filter(Boolean).join(" · ")}`}</Text>
          </View>
          <Text style={{ ...type.title, color: token("foreground") }}>{t().title}</Text>
          <If when={forProject(props.s, t().project)}>
            {(name) => (
              <View class="flex-row">
                <Tag text={name()} />
              </View>
            )}
          </If>
        </View>
        <Group title="计划">
          <Item first open={false} lead={<Face tone={agentOf(props.s, t().agent)?.tone ?? "blue"} mood="idle" size={20} />}>
            <View class="gap-2">
              <Text style={{ ...type.read, color: token("foreground") }}>{taskLine(t())}</Text>
              <If when={st()}>{(x) => <Steps n={x().n} done={x().done} status={taskStatus(t().status)} width={200} />}</If>
            </View>
          </Item>
        </Group>
      </Scroll>
      <If when={underWay(t())}>
        <View style={{ padding: 16, paddingBottom: IPHONE.bottom + 8, borderTopWidth: 1, borderColor: token("border"), backgroundColor: token("background") }}>
          <Button label="停止这个任务" onPress={() => {}} />
        </View>
      </If>
    </View>
  );
}

const MORE: { label: string; icon: IconName; count?: number; group: string }[] = [
  { label: "项目", icon: "projects", group: "它记着的" },
  { label: "记忆", icon: "memory", count: 4, group: "它记着的" },
  { label: "联系人", icon: "contacts", count: 1, group: "它记着的" },
  { label: "授权", icon: "grants", group: "它记着的" },
  { label: "日志", icon: "journal", group: "回头看" },
  { label: "用量", icon: "usage", group: "回头看" },
  { label: "插件", icon: "plugins", group: "设置" },
  { label: "运行时", icon: "runtimes", group: "设置" },
  { label: "设置", icon: "settings", group: "设置" },
];

/** 更多: every other section, grouped as the sidebar groups them. */
export function PhoneMore() {
  return (
    <Scroll class="flex-1" contentClass="gap-6" contentStyle={{ paddingHorizontal: 16, paddingBottom: UNDER_TABS }}>
      <Each of={["它记着的", "回头看", "设置"]}>
        {(g) => (
          <Group title={g()}>
            <Each of={MORE.filter((m) => m.group === g())}>
              {(m, i) => (
                <Item first={i() === 0} lead={<Icon name={m().icon} size={20} color={token("foreground-secondary")} />}>
                  <View class="flex-row items-center">
                    <Text class="flex-1" style={{ ...type.read, color: token("foreground") }}>{m().label}</Text>
                    <If when={m().count}>
                      <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{m().count}</Text>
                    </If>
                  </View>
                </Item>
              )}
            </Each>
          </Group>
        )}
      </Each>
    </Scroll>
  );
}
