// Ways to hold the same screens. Each shell keeps where it is in a signal
// so the frame can be clicked through; the screens are the real ones.
import { Scroll, signal, Text, token, View } from "nsh";

import type { Snapshot } from "../../../../../../protocol/src/index.ts";
import { cardShadow, floatShadow, Icon, num, toneFill, type, type Tone } from "../../../../../components";
import type { Desk } from "../../../../../data/desk";
import { agentSub, hm, openAsks, streamLabel, underWay } from "../../../../../data/words";
import { inScope } from "../../../../../screens/parts";
import { AgentPick, agentsOf, Screen, type Section, SectionRow, sectionsOf, type Where } from "./screens";

function AllMark(props: { tones: Tone[]; size?: number }) {
  const s = () => props.size ?? 16;
  return (
    <View style={{ width: s() * 1.5, height: s() * 1.5 }}>
      <View style={{ position: "absolute", left: 0, top: s() / 4, width: s(), height: s(), borderRadius: s() * 0.375, backgroundColor: toneFill(props.tones[0] ?? "blue") }} />
      <View style={{ position: "absolute", left: s() / 2, top: s() / 4, width: s(), height: s(), borderRadius: s() * 0.375, backgroundColor: toneFill(props.tones[1] ?? "green"), borderWidth: 1.5, borderColor: token("sidebar") }} />
    </View>
  );
}

function GroupLabel(props: { text: string }) {
  return <Text style={{ ...type.micro, color: token("muted-foreground"), paddingHorizontal: 8, paddingBottom: 4 }}>{props.text}</Text>;
}

const useWhere = (first: Where) => {
  const at = signal<Where>(first);
  return { at, go: (w: Partial<Where>) => at.set({ ...at(), task: undefined, ...w }) };
};

function Scopes(props: { snap: Snapshot; scope: string; onScope: (id: string) => void }) {
  return (
    <View class="gap-1">
      <View
        role="button"
        onPress={() => props.onScope("all")}
        accessibilityState={{ selected: props.scope === "all" }}
        class="flex-row items-center gap-3 px-2"
        style={{ height: 36, borderRadius: token("radius-row"), backgroundColor: props.scope === "all" ? token("card") : "transparent", borderWidth: props.scope === "all" ? 1 : 0, borderColor: token("border") }}
        focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
      >
        <AllMark tones={props.snap.agents.map((a) => a.tone as Tone)} />
        <Text style={{ ...type.body, color: token("sidebar-foreground"), fontWeight: props.scope === "all" ? "600" : "400" }}>全部</Text>
      </View>
      <Each of={agentsOf(props.snap)}>
        {(a) => <AgentPick name={a().name} sub={agentSub(props.snap.agents.find((x) => x.id === a().id)!, props.snap)} tone={a().tone} mood={a().mood} badge={a().badge} selected={props.scope === a().id} onPress={() => props.onScope(a().id)} />}
      </Each>
    </View>
  );
}

const sidebarStyle = () => ({ width: token("width-sidebar"), backgroundColor: token("sidebar"), borderRightWidth: 1, borderColor: token("sidebar-border"), paddingVertical: 16, paddingHorizontal: 12 });

/* ── A · 分组的侧栏 ─────────────────────────────────────────────────────────── */

/** What a daily row says under its label, live (A·1): read off the snapshot, as the screen behind it would. */
function liveLines(snap: Snapshot, scope: string): Record<string, string | undefined> {
  const asks = openAsks(snap).filter((a) => inScope(scope, a.agent)).length;
  const st = snap.streams.filter((x) => inScope(scope, x.agent) && x.latest).sort((a, b) => b.latest!.at - a.latest!.at)[0];
  const tasks = snap.tasks.filter((t) => inScope(scope, t.agent) && underWay(t));
  const asking = tasks.filter((t) => t.status === "question" || t.status === "waiting").length;
  const next = snap.reminders.filter((r) => inScope(scope, r.agent) && r.at > snap.now).sort((a, b) => a.at - b.at)[0];
  return {
    now: asks ? `${asks} 件等你` : "都好好的",
    streams: st ? `${streamLabel(st)}：${st.latest!.text}` : undefined,
    tasks: tasks.length ? `${tasks.length} 个在做${asking ? ` · ${asking} 个等你` : ""}` : "没有在做的",
    reminders: next ? `${hm(next.at)} ${next.text}` : undefined,
  };
}

/** A daily row with its live line (A·1). */
function LiveRow(props: { s: Section; line?: string; selected: boolean; onPress: () => void }) {
  return (
    <View
      role="button"
      onPress={props.onPress}
      accessibilityState={{ selected: props.selected }}
      class="flex-row gap-3 px-2"
      style={{ paddingVertical: 7, borderRadius: token("radius-row"), backgroundColor: props.selected ? token("sidebar-accent") : "transparent" }}
      hoverStyle={{ backgroundColor: token("sidebar-accent") }}
      focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
    >
      <View style={{ paddingTop: 2 }}>
        <Icon name={props.s.icon} color={props.selected ? token("sidebar-foreground") : token("foreground-secondary")} />
      </View>
      <View class="flex-1" style={{ minWidth: 0 }}>
        <View class="flex-row items-center gap-2">
          <Text class="flex-1" style={{ ...type.body, color: props.selected ? token("sidebar-foreground") : token("foreground-secondary"), fontWeight: props.selected ? "600" : "400", numberOfLines: 1 }}>{props.s.label}</Text>
          <If when={props.s.count}>
            <Text style={{ ...type.caption, ...num, color: props.s.urgent ? token("wait") : token("muted-foreground"), fontWeight: props.s.urgent ? "600" : "400" }}>{props.s.count}</Text>
          </If>
        </View>
        <If when={props.line}>
          <Text style={{ ...type.micro, color: props.s.urgent && props.s.count ? token("wait") : token("muted-foreground"), numberOfLines: 1 }}>{props.line}</Text>
        </If>
      </View>
    </View>
  );
}

/** A section as a tile, icon over label (A·3): the groups that are not opened every day. */
function Tile(props: { s: Section; selected: boolean; onPress: () => void }) {
  return (
    <View
      role="button"
      onPress={props.onPress}
      accessibilityLabel={props.s.label}
      accessibilityState={{ selected: props.selected }}
      class="items-center justify-center gap-1"
      style={{ flexBasis: 0, flexGrow: 1, height: 56, borderRadius: token("radius-row"), backgroundColor: props.selected ? token("card") : "transparent", borderWidth: 1, borderColor: props.selected ? token("border") : "transparent" }}
      hoverStyle={{ backgroundColor: props.selected ? token("card") : token("sidebar-accent") }}
      focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
    >
      <View class="flex-row items-center gap-1">
        <Icon name={props.s.icon} size={18} color={props.selected ? token("sidebar-foreground") : token("foreground-secondary")} />
        <If when={props.s.count}>
          <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{props.s.count}</Text>
        </If>
      </View>
      <Text style={{ ...type.micro, color: props.selected ? token("sidebar-foreground") : token("foreground-secondary"), fontWeight: props.selected ? "600" : "400" }}>{props.s.label}</Text>
    </View>
  );
}

/**
 * A: the same sidebar, its sections in three groups by how often they are opened; setup sinks to the foot.
 * On top of it, each alone or together: `live` (A·1) daily rows say what is behind them; `sheet` (A·2) the page is
 * a raised sheet over the sidebar's plane; `tiles` (A·3) the daily group is a block of its own, the rest tiles.
 */
export function GroupedShell(props: { desk: Desk; first?: Where; live?: boolean; sheet?: boolean; tiles?: boolean }) {
  const { at, go } = useWhere(props.first ?? { section: "now", scope: "all" });
  const snap = () => props.desk.snapshot() as Snapshot;
  const sec = () => sectionsOf(snap(), at().scope);
  const lines = () => liveLines(snap(), at().scope);
  const row = (id: string, quiet?: boolean) => <SectionRow s={sec()[id]!} selected={at().section === id} onPress={() => go({ section: id })} quiet={quiet} />;
  const daily = (id: string) => (props.live ? <LiveRow s={sec()[id]!} line={lines()[id]} selected={at().section === id} onPress={() => go({ section: id })} /> : row(id));
  const tile = (id: string) => <Tile s={sec()[id]!} selected={at().section === id} onPress={() => go({ section: id })} />;
  return (
    <View class="flex-1 flex-row" style={{ backgroundColor: props.sheet ? token("sidebar") : token("background") }}>
      <View class="gap-3" style={{ ...sidebarStyle(), borderRightWidth: props.sheet ? 0 : 1 }}>
        <Scroll class="flex-1" contentClass="gap-6" scrollbar={false}>
          <Scopes snap={snap()} scope={at().scope} onScope={(id) => go({ scope: id })} />
          <If
            when={props.tiles}
            else={
              <>
                <View class="gap-1">
                  {daily("now")}
                  {daily("streams")}
                  {daily("tasks")}
                  {daily("reminders")}
                </View>
                <View class="gap-1">
                  <GroupLabel text="它记着的" />
                  {row("projects")}
                  {row("memory")}
                  {row("contacts")}
                  {row("grants")}
                </View>
                <View class="gap-1">
                  <GroupLabel text="回头看" />
                  {row("journal")}
                  {row("usage")}
                </View>
              </>
            }
          >
            <View class="gap-1" style={{ padding: 4, borderRadius: token("radius"), backgroundColor: token("card"), borderWidth: 1, borderColor: token("border"), boxShadow: cardShadow }}>
              {daily("now")}
              {daily("streams")}
              {daily("tasks")}
              {daily("reminders")}
            </View>
            <View class="gap-1">
              <GroupLabel text="它记着的" />
              <View class="flex-row gap-1">
                {tile("projects")}
                {tile("memory")}
              </View>
              <View class="flex-row gap-1">
                {tile("contacts")}
                {tile("grants")}
              </View>
            </View>
            <View class="gap-1">
              <GroupLabel text="回头看" />
              <View class="flex-row gap-1">
                {tile("journal")}
                {tile("usage")}
              </View>
            </View>
          </If>
        </Scroll>
        <View class="gap-0.5" style={{ borderTopWidth: 1, borderColor: token("sidebar-border"), paddingTop: 8 }}>
          {row("plugins", true)}
          {row("runtimes", true)}
          {row("settings", true)}
          <View class="flex-row items-center gap-2 px-2" style={{ paddingTop: 6 }}>
            <Icon name="bridges" size={14} color={token("muted-foreground")} />
            <Text style={{ ...type.micro, color: token("muted-foreground") }}>已连上 daemon</Text>
          </View>
        </View>
      </View>
      <If when={props.sheet} else={<Screen desk={props.desk} at={at()} go={go} />}>
        <View class="flex-1" style={{ marginVertical: 8, marginRight: 8, borderRadius: token("radius"), backgroundColor: token("background"), borderWidth: 1, borderColor: token("border"), boxShadow: floatShadow, overflow: "hidden" }}>
          <Screen desk={props.desk} at={at()} go={go} />
        </View>
      </If>
    </View>
  );
}
