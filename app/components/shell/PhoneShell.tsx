// The app's skeleton on a phone, of the system's parts: its tab bar at the
// bottom (`TabBar`: UITabBar, Liquid Glass on iOS 26) and, in each tab, its
// stack of screens (`NavStack`: big titles, back by swiping from the edge).
// A tab keeps its screens while another shows. A browser has neither, so
// there, and on the canvas, they are drawn (DrawnBars.tsx).
import { effect, platform, safeArea, signal, token, untracked, View } from "nsh";
import { NavPage } from "nsh/base";
// By the module: in a browser it has no `Icon` (nsh 0.11), and naming that would stop the app there.
import * as mobile from "nsh/mobile";

import { DrawnNavBar, DrawnTabBar, WhoMenu } from "./DrawnBars";
import { Around } from "./Stack";
import { type TabIconName, tabIcons } from "./tabIcons";

export type PhoneTab = { id: string; label: string; icon: TabIconName; count?: number };

/** Whose things are shown: a button in the bar that opens the choices. */
export type Who = { /** "all", or an agent's id. */ on: string; choices: { id: string; label: string; badge?: boolean }[]; onPick: (id: string) => void; /** Opens the way to add one. */ onAdd?: () => void };

/** The system's bar without its home indicator, on iPhones. */
const BAR = 49;

export function PhoneShell(props: { tabs: PhoneTab[]; on: string; onTab: (id: string) => void; /** A screen is open over the tab's own: the drawn bar steps aside, as the system's does by itself. */ deep: boolean; /** Shown above everything while there is some. */ top?: any; children: (tab: string) => any }) {
  // A tab is made when it is first opened, and kept.
  const seen = signal<string[]>([props.on]);
  effect(() => {
    const { on } = props;
    untracked(() => seen().includes(on) || seen.set([...seen(), on]));
  });
  return (
    <View class="flex-1" style={{ backgroundColor: token("background") }}>
      {props.top}
      <View class="flex-1">
        <Each of={props.tabs.map((t) => t.id).filter((id) => id === props.on || seen().includes(id))} key={(id) => id}>
          {(id) => <View style={{ flex: 1, display: id() === props.on ? "flex" : "none" }}>{props.children(id())}</View>}
        </Each>
      </View>
      <If when={mobile.isAvailable} else={<If when={!props.deep}><DrawnTabBar tabs={props.tabs} on={props.on} onTab={props.onTab} /></If>}>
        <mobile.TabBar
          testID="tabs"
          items={props.tabs.map((t) => ({ title: t.label, icon: <mobile.Icon svg={tabIcons[t.icon].svg} symbol={tabIcons[t.icon].symbol} />, badge: t.count ? String(t.count) : undefined }))}
          selectedIndex={props.tabs.findIndex((t) => t.id === props.on)}
          onChange={({ index }) => props.onTab(props.tabs[index]!.id)}
          style={{ position: "absolute", left: 0, right: 0, bottom: 0, minHeight: BAR + safeArea().bottom }}
        />
      </If>
    </View>
  );
}

/**
 * One screen of a tab. `large`: a list's, with its title big until it scrolls;
 * it has to start with what scrolls. On iOS the system itself keeps what
 * scrolls there clear of the home indicator, so only the tab bar is left to
 * make room for; everywhere else all of it is.
 */
export function PhoneScreen(props: { title: string; /** Nothing is under it to go back to. */ root?: boolean; /** There is no tab bar: the app has one screen yet. */ bare?: boolean; large?: boolean; who?: Who; onBack?: () => void; children: any }) {
  const own = () => (platform.os === "ios" && props.large ? 0 : safeArea().bottom);
  const label = () => props.who?.choices.find((c) => c.id === props.who?.on)?.label ?? "";
  return (
    <NavPage
      title={props.title}
      headerLargeTitle={!!props.large}
      hidesBottomBarWhenPushed={!props.root}
      popOnSwipe
      headerStyle={{ color: token("foreground"), tintColor: token("foreground"), ...(platform.os === "android" ? { backgroundColor: token("background") } : {}) }}
      ios={{
        headerRightItems: props.who
          ? [
            {
              key: "who",
              label: label(),
              menu: [
                ...props.who.choices.map((c) => ({ label: c.badge ? `${c.label} · 有事等你` : c.label, checked: c.id === props.who!.on, onSelect: () => props.who!.onPick(c.id) })),
                ...(props.who.onAdd ? [{ type: "separator" as const }, { label: "新 agent", onSelect: () => props.who!.onAdd!() }] : []),
              ],
            },
          ]
          : [],
      }}
      // The same, drawn: Android's bar shows it; on iOS the buttons above win over it.
      headerRight={platform.desktop || !props.who ? undefined : <WhoMenu who={props.who} />}
      header={<DrawnNavBar title={props.title} large={props.large} who={props.who} onBack={props.root ? undefined : props.onBack} />}
      style={{ backgroundColor: token("background") }}
    >
      <Around.Provider value={{ title: props.title, foot: () => own() + (props.root && !props.bare ? BAR : 0) + 24 }}>
        {/* Held sideways, a notch is at one of its sides. */}
        <View class="flex-1" style={{ paddingLeft: safeArea().left, paddingRight: safeArea().right }}>{props.children}</View>
      </Around.Provider>
    </NavPage>
  );
}
