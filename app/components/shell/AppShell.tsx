// The app's skeleton. Wide: a strip across the top picks the scope (all agents,
// or one), beside the window's buttons on a desktop; the sidebar under it picks
// a plugin, in groups, setup small at its foot; the page sits on their plane as
// a raised sheet. Below 720pt the sidebar folds into a top
// bar: the plugin you are on, and scope as faces. What the agents are, the
// counts, the groups and the footer come from the host; the shell knows no agent.
import { effect, safeArea, Scroll, type ScrollRef, signal, Text, token, View } from "nsh";
import { TitleBar, Tooltip } from "nsh/base";
import { titleBar } from "nsh/desktop";

import { Face } from "../agent/Face";
import { Icon, type IconName } from "../base/Icon";
import { floatShadow, narrow, num, type, type Mood, type Tone, type Look } from "../theme";

export type ShellAgent = { id: string; name: string; sub?: string; tone: Tone; look?: Look; mood: Mood; badge?: boolean; /** Of the computer it is on, when there are several: said above its first. */ group?: string };
export type ShellSection = { id: string; label: string; icon: IconName; count?: number; urgent?: boolean; /** The group it is in, said above its first; sections of one group come together. Left out: the first group, which has no heading. */ group?: string; /** Setup: small, at the sidebar's foot. */ foot?: boolean };
/** `onScope`: "all" or an agent id; `onSection`: a section id. */
type Props = { agents: ShellAgent[]; sections: ShellSection[]; scope: string; section: string; footer?: string; /** The footer opens where the link is settled: the computers. */ onFooter?: () => void; onScope?: (id: string) => void; onSection?: (id: string) => void; /** Opens the way to add an agent; `adding`: it is open. */ onAdd?: () => void; adding?: boolean; /** 全部 is a choice; false: the agents are ways to their own pages, and none is picked but the one whose page is open. */ all?: boolean; /** What the narrow bar calls a page that is none of the sections. */ title?: string };

/** All agents in one mark, their faces side by side: none yet, an empty outline; one large; two, three or four small in a square; past four, three and how many more. */
function AllMark(props: { agents: ShellAgent[] }) {
  const n = () => props.agents.length;
  // Where each small face sits in the 24pt square, by how many there are.
  const spots = (): [number, number][] => (n() === 2 ? [[0, 6.5], [13, 6.5]] : n() === 3 ? [[0, 0], [13, 0], [6.5, 13]] : [[0, 0], [13, 0], [0, 13], [13, 13]]);
  return (
    <View style={{ width: 24, height: 24 }}>
      <If when={n() === 0}>
        <View style={{ width: 24, height: 24, borderRadius: 24 * 0.34, borderWidth: 1.5, borderColor: token("border") }} />
      </If>
      <If when={n() === 1} else={
        <Each of={props.agents.slice(0, n() > 4 ? 3 : 4)}>
          {(a, i) => (
            <View style={{ position: "absolute", left: spots()[i()]![0], top: spots()[i()]![1] }}>
              <Face tone={a().tone} look={a().look} mood={a().mood} size={11} />
            </View>
          )}
        </Each>
      }>
        <Face tone={props.agents[0]!.tone} look={props.agents[0]!.look} mood={props.agents[0]!.mood} size={24} />
      </If>
      <If when={n() > 4}>
        <View class="items-center justify-center" style={{ position: "absolute", left: 13, top: 13, width: 11, height: 11, borderRadius: 11 * 0.34, backgroundColor: token("sidebar-accent") }}>
          <Text style={{ fontFamily: token("font-mono"), fontSize: 8, lineHeight: 10, color: token("foreground-secondary"), fontWeight: "600" }}>{`+${n() - 3}`}</Text>
        </View>
      </If>
    </View>
  );
}

/** How far a title bar's content keeps from its edge: past the window's buttons where they are (macOS's at the left, Windows' and GTK's at the right), else `rest`. */
const past = (edge: "left" | "right", rest = 12) => (titleBar()[edge] > 0 ? titleBar()[edge] + 8 : rest);

/** One choice of scope in the wide top strip: `lead` (a face, or the agents' mark), and `label` shown beside it only while it is picked; `tip`: what the hint under it says. */
function ScopeChip(props: { label: string; tip?: string; selected: boolean; lead: any; onPress?: () => void }) {
  return (
    <View
      role="button"
      onPress={props.onPress}
      accessibilityLabel={props.label}
      accessibilityState={{ selected: props.selected }}
      tooltip={
        <Tooltip placement="bottom" class="gap-0.5 px-2 py-1" style={{ borderRadius: token("radius-row"), backgroundColor: token("card"), borderWidth: 1, borderColor: token("border"), boxShadow: floatShadow }}>
          <Text style={{ ...type.caption, color: token("foreground") }}>{props.label}</Text>
          <If when={props.tip}>
            <Text style={{ ...type.micro, color: token("muted-foreground") }}>{props.tip}</Text>
          </If>
        </Tooltip>
      }
      class="flex-row items-center justify-center gap-2"
      style={{ height: token("height-control"), minWidth: token("height-control"), paddingLeft: props.selected ? 4 : 0, paddingRight: props.selected ? 12 : 0, borderRadius: token("radius-pill"), backgroundColor: props.selected ? token("card") : "transparent", borderWidth: props.selected ? 1 : 0, borderColor: token("border") }}
      hoverStyle={{ backgroundColor: props.selected ? token("card") : token("sidebar-accent") }}
      focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
    >
      {props.lead}
      <If when={props.selected}>
        <Text style={{ ...type.body, fontWeight: "600", color: token("sidebar-foreground"), maxWidth: 160, numberOfLines: 1 }}>{props.label}</Text>
      </If>
    </View>
  );
}

/** Wide: whose things are shown, picked in the strip across the window's top, beside the window's buttons on a desktop that hides the system's title bar; a hairline goes between the agents of one computer and the next. */
function ScopeStrip(props: Props) {
  const picker = (
    <>
      <If when={props.all !== false}>
        <ScopeChip label="全部" selected={!props.adding && props.scope === "all"} lead={<AllMark agents={props.agents} />} onPress={() => props.onScope?.("all")} />
      </If>
      <Each of={props.agents}>
        {(a, i) => (
          <>
            <If when={a().group && a().group !== props.agents[i() - 1]?.group}>
              <View style={{ width: 1, height: 16, marginHorizontal: 4, backgroundColor: token("sidebar-border") }} />
            </If>
            <ScopeChip label={a().name} tip={[a().group, a().sub].filter(Boolean).join(" · ") || undefined} selected={!props.adding && props.scope === a().id} lead={<Face tone={a().tone} look={a().look} mood={a().mood} size={24} badge={a().badge} />} onPress={() => props.onScope?.(a().id)} />
          </>
        )}
      </Each>
      <If when={props.onAdd}>
        <ScopeChip label="新 agent" selected={!!props.adding} lead={<View class="items-center justify-center" style={{ width: 24, height: 24 }}><Icon name="add" /></View>} onPress={() => props.onAdd?.()} />
      </If>
    </>
  );
  // At the strip's right end, away from macOS's window buttons; in the title bar it keeps clear of the buttons on either side by the width they take.
  return (
    <If when={titleBar().height > 0} else={<View class="flex-row items-center justify-end gap-1" style={{ height: 48 + safeArea().top, paddingTop: safeArea().top, paddingLeft: 12 + safeArea().left, paddingRight: 12 + safeArea().right }}>{picker}</View>}>
      <TitleBar class="items-center" style={{ height: titleBar().height, paddingLeft: 0, paddingRight: 0 }}>
        <View class="flex-1 flex-row items-center justify-end gap-1" style={{ alignSelf: "stretch", minWidth: 0, paddingLeft: past("left"), paddingRight: past("right") }}>
          {picker}
        </View>
      </TitleBar>
    </If>
  );
}

/** The sections in runs of one group, in their order. */
function runs(list: ShellSection[]): ShellSection[][] {
  const out: ShellSection[][] = [];
  for (const x of list) {
    const last = out[out.length - 1];
    if (last && last[0]!.group === x.group) last.push(x);
    else out.push([x]);
  }
  return out;
}

/** A section in the sidebar: its icon, label and count; `quiet`: setup, small, at the foot. */
function SectionRow(props: Props & { s: ShellSection; quiet?: boolean }) {
  const on = () => props.section === props.s.id;
  // Its icon moves when the row is under the pointer, not only the icon.
  const over = signal(false);
  return (
    <View
      role="button"
      onPress={() => props.onSection?.(props.s.id)}
      onMouseEnter={() => over.set(true)}
      onMouseLeave={() => over.set(false)}
      accessibilityState={{ selected: on() }}
      class="flex-row items-center gap-3 px-2"
      style={{ height: props.quiet ? token("height-control-sm") : token("height-control"), borderRadius: token("radius-row"), backgroundColor: on() ? token("sidebar-accent") : "transparent" }}
      hoverStyle={{ backgroundColor: token("sidebar-accent") }}
      focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
    >
      <Icon name={props.s.icon} hover={over()} size={props.quiet ? 14 : 16} color={on() ? token("sidebar-foreground") : props.quiet ? token("muted-foreground") : token("foreground-secondary")} />
      <Text class="flex-1" style={{ ...(props.quiet ? type.caption : type.body), color: on() ? token("sidebar-foreground") : props.quiet ? token("muted-foreground") : token("foreground-secondary"), fontWeight: on() ? "600" : "400", numberOfLines: 1 }}>
        {props.s.label}
      </Text>
      <If when={props.s.count}>
        <Text style={{ ...type.caption, ...num, color: props.s.urgent ? token("wait") : token("muted-foreground"), fontWeight: props.s.urgent ? "600" : "400" }}>{props.s.count}</Text>
      </If>
    </View>
  );
}

function Sidebar(props: Props) {
  return (
    <View class="gap-3" style={{ width: token("width-sidebar"), backgroundColor: token("sidebar"), paddingTop: 4, paddingBottom: 16 + safeArea().bottom, paddingLeft: 12 + safeArea().left, paddingRight: 12 }}>
      {/* The sections scroll when there are many; the footer stays. */}
      <Scroll class="flex-1" contentClass="gap-6" scrollbar={false}>
        <Each of={runs(props.sections.filter((x) => !x.foot))}>
          {(run) => (
            <View class="gap-1">
              <If when={run()[0]!.group}>
                <Text style={{ ...type.micro, color: token("muted-foreground"), paddingHorizontal: 8, paddingBottom: 4, numberOfLines: 1 }}>{run()[0]!.group}</Text>
              </If>
              <Each of={run()}>{(s) => <SectionRow {...props} s={s()} />}</Each>
            </View>
          )}
        </Each>
      </Scroll>
      <If when={props.sections.some((x) => x.foot) || props.footer}>
        <View class="gap-0.5" style={{ borderTopWidth: props.sections.some((x) => x.foot) ? 1 : 0, borderColor: token("sidebar-border"), paddingTop: 8 }}>
          <Each of={props.sections.filter((x) => x.foot)}>{(s) => <SectionRow {...props} s={s()} quiet />}</Each>
          <If when={props.footer}>
            <View
              role={props.onFooter ? "button" : undefined}
              onPress={props.onFooter}
              accessibilityLabel={props.onFooter ? `${props.footer}，看电脑` : undefined}
              class="flex-row items-center gap-2 px-2"
              style={{ marginTop: 6, minHeight: token("height-control-sm"), borderRadius: token("radius-row") }}
              hoverStyle={props.onFooter ? { backgroundColor: token("sidebar-accent") } : undefined}
              focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
            >
              <Icon name="bridges" size={14} color={token("muted-foreground")} />
              <Text class="flex-1" style={{ ...type.micro, color: token("muted-foreground") }}>{props.footer}</Text>
              <If when={props.onFooter}>
                <Icon name="chevron" size={12} color={token("muted-foreground")} />
              </If>
            </View>
          </If>
        </View>
      </If>
    </View>
  );
}

/** The narrow top bar's frame: the window's own title bar on a desktop that hides the system's, else a bar that runs up under a phone's status bar. In the title bar its content starts past the window's buttons (macOS's at the left, Windows' and GTK's at the right), by the width they take. */
function Bar(props: { own: boolean; children: any }) {
  const look = () => ({ height: 52, borderBottomWidth: 1, borderColor: token("sidebar-border"), backgroundColor: token("sidebar") });
  return (
    <If when={props.own} else={<View class="flex-row items-center gap-3 px-4" style={{ ...look(), height: 52 + safeArea().top, paddingTop: safeArea().top }}>{props.children}</View>}>
      <TitleBar class="items-center" style={{ ...look(), paddingLeft: 0, paddingRight: 0 }}>
        <View class="flex-1 flex-row items-center gap-3" style={{ alignSelf: "stretch", minWidth: 0, paddingLeft: past("left", 16), paddingRight: past("right", 16) }}>
          {props.children}
        </View>
      </TitleBar>
    </If>
  );
}

function TopBar(props: Props) {
  const s = () => props.sections.find((x) => x.id === props.section) ?? (props.adding ? { icon: "add" as const, label: "新 agent" } : { icon: "settings" as const, label: props.title ?? "agent 的设置" });
  // On a desktop with the app's own title bar, the bar is the title bar, beside the window's buttons; on a phone it sits under the status bar.
  return (
    <Bar own={titleBar().height > 0}>
      <Icon name={s().icon} color={token("sidebar-foreground")} />
      <Text class="flex-1" style={{ ...type.body, fontWeight: "600", color: token("sidebar-foreground"), minWidth: 0, numberOfLines: 1 }}>
        {s().label}
      </Text>
      {/* Whose things are shown: at the bar's right end, away from the window's buttons. */}
      <If when={props.all !== false}>
      <View
        role="button"
        onPress={() => props.onScope?.("all")}
        accessibilityState={{ selected: props.scope === "all" }}
        class="justify-center px-3"
        style={{ height: token("height-control"), borderRadius: token("radius-pill"), backgroundColor: props.scope === "all" ? token("card") : "transparent", borderWidth: props.scope === "all" ? 1 : 0, borderColor: token("border") }}
        focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
      >
        <Text style={{ ...type.caption, color: token("sidebar-foreground") }}>全部</Text>
      </View>
      </If>
      <Each of={props.agents}>
        {(a) => (
          <View
            role="button"
            onPress={() => props.onScope?.(a().id)}
            accessibilityLabel={a().name}
            accessibilityState={{ selected: props.scope === a().id }}
            class="items-center justify-center"
            style={{ width: token("height-control"), height: token("height-control"), borderRadius: 10, borderWidth: props.scope === a().id ? 1.5 : 0, borderColor: token("ring") }}
            focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
          >
            <Face tone={a().tone} look={a().look} mood={a().mood} size={24} badge={a().badge} />
          </View>
        )}
      </Each>
      <If when={props.onAdd}>
        <View role="button" onPress={() => props.onAdd?.()} accessibilityLabel="新 agent" class="items-center justify-center" style={{ width: token("height-control"), height: token("height-control"), borderRadius: 10 }} focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}>
          <Icon name="add" />
        </View>
      </If>
    </Bar>
  );
}

/** Narrow: the sections as a row of tabs under the top bar, scrolling sideways when they do not fit; the open one is scrolled into view. */
function SectionTabs(props: Props) {
  let bar: ScrollRef | undefined;
  // A tab's width from its words: padding, the label at caption size, the count.
  const width = (x: ShellSection) => 24 + x.label.length * 12 + (x.count ? 8 + String(x.count).length * 7 : 0);
  effect(() => {
    const i = props.sections.findIndex((x) => x.id === props.section);
    const x = props.sections.slice(0, Math.max(0, i)).reduce((n, t) => n + width(t) + 4, 0);
    setTimeout(() => bar?.scrollTo({ x: Math.max(0, x - 48), animated: false }), 0);
  });
  return (
    <Scroll ref={(r: ScrollRef) => (bar = r)} horizontal scrollbar={false} style={{ flexGrow: 0, borderBottomWidth: 1, borderColor: token("sidebar-border"), backgroundColor: token("sidebar") }} contentClass="flex-row gap-1 px-3 py-2">
      <Each of={props.sections}>
        {(s) => (
          <View
            role="tab"
            onPress={() => props.onSection?.(s().id)}
            accessibilityLabel={s().label}
            accessibilityState={{ selected: props.section === s().id }}
            class="flex-row items-center gap-2 px-3"
            style={{ height: token("height-control-sm"), borderRadius: token("radius-pill"), backgroundColor: props.section === s().id ? token("card") : "transparent", borderWidth: props.section === s().id ? 1 : 0, borderColor: token("border") }}
            focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
          >
            <Text style={{ ...type.caption, color: props.section === s().id ? token("sidebar-foreground") : token("foreground-secondary"), fontWeight: props.section === s().id ? "600" : "400" }}>{s().label}</Text>
            <If when={s().count}>
              <Text style={{ ...type.micro, ...num, color: s().urgent ? token("wait") : token("muted-foreground") }}>{s().count}</Text>
            </If>
          </View>
        )}
      </Each>
    </Scroll>
  );
}

export function AppShell(props: Props & { children: any }) {
  return (
    <If
      when={narrow()}
      else={
        <View class="flex-1" style={{ backgroundColor: token("sidebar") }}>
          {/* The sidebar's plane runs up into the strip; with the app's own title bar, the strip is it, beside the window's buttons, and moves the window. */}
          <ScopeStrip {...props} />
          <View class="flex-1 flex-row">
            <Sidebar {...props} />
            {/* The page: a sheet on the sidebar's plane, so where you are and what you read are two layers. */}
            <View class="flex-1" style={{ marginBottom: 8 + safeArea().bottom, marginRight: 8 + safeArea().right, borderRadius: token("radius"), backgroundColor: token("background"), borderWidth: 1, borderColor: token("border"), boxShadow: floatShadow, overflow: "hidden" }}>
              {props.children}
            </View>
          </View>
        </View>
      }
    >
      {/* Below the home indicator, and beside a notch on its side, nothing is drawn but the page's ground. */}
      <View class="flex-1" style={{ backgroundColor: token("background"), paddingBottom: safeArea().bottom, paddingLeft: safeArea().left, paddingRight: safeArea().right }}>
        <TopBar {...props} />
        <If when={props.onSection}>
          <SectionTabs {...props} />
        </If>
        <View class="flex-1">{props.children}</View>
      </View>
    </If>
  );
}
