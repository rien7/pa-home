// The app's skeleton. Wide: a sidebar whose top picks the scope (all agents, or
// one) and whose list picks a plugin. Below 720pt the sidebar folds into a top
// bar: the plugin you are on, and scope as faces. What the agents are, the
// counts and the footer come from the host; the shell knows no agent.
import { effect, Scroll, type ScrollRef, Text, token, View } from "nsh";

import { Face } from "../agent/Face";
import { Icon, type IconName } from "../base/Icon";
import { narrow, num, toneFill, type, type Mood, type Tone } from "../theme";

export type ShellAgent = { id: string; name: string; sub?: string; tone: Tone; mood: Mood; badge?: boolean; /** Of the computer it is on, when there are several: said above its first. */ group?: string };
export type ShellSection = { id: string; label: string; icon: IconName; count?: number; urgent?: boolean };
/** `onScope`: "all" or an agent id; `onSection`: a section id. */
type Props = { agents: ShellAgent[]; sections: ShellSection[]; scope: string; section: string; footer?: string; onScope?: (id: string) => void; onSection?: (id: string) => void; /** Opens the way to add an agent; `adding`: it is open. */ onAdd?: () => void; adding?: boolean };

function AllMark(props: { tones: Tone[] }) {
  return (
    <View style={{ width: 24, height: 24 }}>
      <View style={{ position: "absolute", left: 0, top: 4, width: 16, height: 16, borderRadius: 6, backgroundColor: toneFill(props.tones[0] ?? "blue") }} />
      <View style={{ position: "absolute", left: 8, top: 4, width: 16, height: 16, borderRadius: 6, backgroundColor: toneFill(props.tones[1] ?? "green"), borderWidth: 1.5, borderColor: token("sidebar") }} />
    </View>
  );
}

function ScopeRow(props: { label: string; sub?: string; selected: boolean; lead: any; onPress?: () => void }) {
  return (
    <View
      role="button"
      onPress={props.onPress}
      accessibilityState={{ selected: props.selected }}
      class="flex-row items-center gap-3 px-2"
      style={{ height: props.sub ? 44 : 36, borderRadius: token("radius-row"), backgroundColor: props.selected ? token("card") : "transparent", borderWidth: props.selected ? 1 : 0, borderColor: token("border") }}
      hoverStyle={{ backgroundColor: props.selected ? token("card") : token("sidebar-accent") }}
      focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
    >
      {props.lead}
      <View class="flex-1" style={{ minWidth: 0 }}>
        <Text style={{ ...type.body, color: token("sidebar-foreground"), fontWeight: props.selected ? "600" : "400" }}>{props.label}</Text>
        <If when={props.sub}>
          <Text style={{ ...type.micro, color: token("muted-foreground"), numberOfLines: 1 }}>{props.sub}</Text>
        </If>
      </View>
    </View>
  );
}

function Sidebar(props: Props) {
  return (
    <View class="gap-3" style={{ width: token("width-sidebar"), backgroundColor: token("sidebar"), borderRightWidth: 1, borderColor: token("sidebar-border"), paddingVertical: 16, paddingHorizontal: 12 }}>
      {/* Agents and plugins scroll when there are many agents; the footer stays. */}
      <Scroll class="flex-1" contentClass="gap-6" scrollbar={false}>
        <View class="gap-1">
          <ScopeRow label="全部" selected={!props.adding && props.scope === "all"} lead={<AllMark tones={props.agents.map((a) => a.tone)} />} onPress={() => props.onScope?.("all")} />
          <Each of={props.agents}>
            {(a, i) => (
              <>
                <If when={a().group && a().group !== props.agents[i() - 1]?.group}>
                  <Text style={{ ...type.micro, color: token("muted-foreground"), paddingHorizontal: 8, paddingTop: 12, paddingBottom: 2, numberOfLines: 1 }}>{a().group}</Text>
                </If>
                <ScopeRow label={a().name} sub={a().sub} selected={!props.adding && props.scope === a().id} lead={<Face tone={a().tone} mood={a().mood} size={24} badge={a().badge} />} onPress={() => props.onScope?.(a().id)} />
              </>
            )}
          </Each>
          <If when={props.onAdd}>
            <ScopeRow label="新 agent" selected={!!props.adding} lead={<View class="items-center justify-center" style={{ width: 24, height: 24 }}><Icon name="add" /></View>} onPress={() => props.onAdd?.()} />
          </If>
        </View>
        <View class="gap-1">
          <Each of={props.sections}>
            {(s) => (
              <View
                role="button"
                onPress={() => props.onSection?.(s().id)}
                accessibilityState={{ selected: props.section === s().id }}
                class="flex-row items-center gap-3 px-2"
                style={{ height: token("height-control"), borderRadius: token("radius-row"), backgroundColor: props.section === s().id ? token("sidebar-accent") : "transparent" }}
                hoverStyle={{ backgroundColor: token("sidebar-accent") }}
                focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
              >
                <Icon name={s().icon} color={props.section === s().id ? token("sidebar-foreground") : token("foreground-secondary")} />
                <Text class="flex-1" style={{ ...type.body, color: props.section === s().id ? token("sidebar-foreground") : token("foreground-secondary"), fontWeight: props.section === s().id ? "600" : "400", numberOfLines: 1 }}>
                  {s().label}
                </Text>
                <If when={s().count}>
                  <Text style={{ ...type.caption, ...num, color: s().urgent ? token("wait") : token("muted-foreground"), fontWeight: s().urgent ? "600" : "400" }}>{s().count}</Text>
                </If>
              </View>
            )}
          </Each>
        </View>
      </Scroll>
      <If when={props.footer}>
        <View class="flex-row flex-wrap gap-2 px-2">
          <Icon name="bridges" size={14} color={token("muted-foreground")} />
          <Text style={{ ...type.micro, color: token("muted-foreground") }}>{props.footer}</Text>
        </View>
      </If>
    </View>
  );
}

function TopBar(props: Props) {
  const s = () => props.sections.find((x) => x.id === props.section) ?? (props.adding ? { icon: "add" as const, label: "新 agent" } : { icon: "settings" as const, label: "agent 的设置" });
  return (
    <View class="flex-row items-center gap-3 px-4" style={{ height: 52, marginTop: 44, borderBottomWidth: 1, borderColor: token("sidebar-border"), backgroundColor: token("sidebar") }}>
      <Icon name={s().icon} color={token("sidebar-foreground")} />
      <Text class="flex-1" style={{ ...type.body, fontWeight: "600", color: token("sidebar-foreground") }}>
        {s().label}
      </Text>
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
            <Face tone={a().tone} mood={a().mood} size={24} badge={a().badge} />
          </View>
        )}
      </Each>
      <If when={props.onAdd}>
        <View role="button" onPress={() => props.onAdd?.()} accessibilityLabel="新 agent" class="items-center justify-center" style={{ width: token("height-control"), height: token("height-control"), borderRadius: 10 }} focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}>
          <Icon name="add" />
        </View>
      </If>
    </View>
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
        <View class="flex-1 flex-row" style={{ backgroundColor: token("background") }}>
          <Sidebar {...props} />
          <View class="flex-1">{props.children}</View>
        </View>
      }
    >
      <View class="flex-1" style={{ backgroundColor: token("background") }}>
        <TopBar {...props} />
        <If when={props.onSection}>
          <SectionTabs {...props} />
        </If>
        <View class="flex-1">{props.children}</View>
      </View>
    </If>
  );
}
