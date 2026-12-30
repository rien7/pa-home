// The phone's bars where the system has none to give: a browser on a phone,
// and the canvas. The same parts in the same places as the system's (tabs at
// the bottom, whose things at the top right, the way back at the top left),
// in the app's own look; they do not pretend to be its glass.
import { safeArea, Text, token, View } from "nsh";
import { Menu, MenuItem, MenuSeparator, Tab, Tabs } from "nsh/base";

import { Icon } from "../base/Icon";
import { floatShadow, num, type } from "../theme";
import type { PhoneTab, Who } from "./PhoneShell";

export function DrawnTabBar(props: { tabs: PhoneTab[]; on: string; onTab: (id: string) => void }) {
  return (
    <Tabs accessibilityLabel="分区" class="flex-row" style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 49 + safeArea().bottom, paddingBottom: safeArea().bottom, paddingLeft: safeArea().left, paddingRight: safeArea().right, borderTopWidth: 1, borderColor: token("border"), backgroundColor: token("card") }}>
      <Each of={props.tabs} key={(t) => t.id}>
        {(t) => (
          <Tab selected={t().id === props.on} onPress={() => props.onTab(t().id)} accessibilityLabel={t().count ? `${t().label}，${t().count}` : t().label} class="flex-1 items-center justify-center" style={{ gap: 2 }} focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}>
            <View>
              <Icon name={t().icon} size={22} color={t().id === props.on ? token("foreground") : token("muted-foreground")} />
              <If when={t().count}>
                <View class="items-center justify-center" style={{ position: "absolute", top: -4, left: 14, minWidth: 16, height: 16, paddingHorizontal: 4, borderRadius: token("radius-pill"), backgroundColor: token("wait") }}>
                  <Text style={{ ...type.micro, ...num, fontWeight: "600", color: token("primary-foreground") }}>{t().count}</Text>
                </View>
              </If>
            </View>
            <Text style={{ ...type.micro, color: t().id === props.on ? token("foreground") : token("muted-foreground"), fontWeight: t().id === props.on ? "600" : "400" }}>{t().label}</Text>
          </Tab>
        )}
      </Each>
    </Tabs>
  );
}

export function DrawnNavBar(props: { title: string; large?: boolean; who?: Who; onBack?: () => void }) {
  return (
    <View style={{ paddingTop: safeArea().top, paddingLeft: safeArea().left, paddingRight: safeArea().right, backgroundColor: token("background") }}>
      <View class="flex-row items-center" style={{ height: 44, paddingHorizontal: 16 }}>
        <View style={{ minWidth: 44 }}>
          <If when={props.onBack}>
            <View role="button" accessibilityLabel="返回" onPress={() => props.onBack?.()} class="justify-center" style={{ width: 44, height: 44 }} focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring"), borderRadius: 8 }}>
              <Text style={{ fontSize: 28, lineHeight: 32, color: token("foreground") }}>‹</Text>
            </View>
          </If>
        </View>
        <Text class="flex-1" style={{ ...type.read, fontWeight: "600", color: token("foreground"), textAlign: "center", numberOfLines: 1 }}>{props.large ? "" : props.title}</Text>
        <View class="items-end" style={{ minWidth: 44 }}>
          <If when={props.who}>{(who) => <WhoMenu who={who()} />}</If>
        </View>
      </View>
      <If when={props.large}>
        <Text accessibilityLevel={1} style={{ ...type.display, color: token("foreground"), paddingHorizontal: 16, paddingBottom: 8 }}>{props.title}</Text>
      </If>
    </View>
  );
}

export function WhoMenu(props: { who: Who }) {
  const on = () => props.who.choices.find((c) => c.id === props.who.on);
  const item = (label: string, press: () => void, checked = false) => (
    <MenuItem onSelect={press} class="flex-row items-center gap-3 px-4" style={{ minHeight: 48 }} activeStyle={{ backgroundColor: token("muted") }} focusStyle={{ backgroundColor: token("muted") }}>
      <Text class="flex-1" style={{ ...type.read, color: token("foreground"), fontWeight: checked ? "600" : "400" }}>{label}</Text>
      <If when={checked}>
        <Text style={{ ...type.read, color: token("foreground") }}>✓</Text>
      </If>
    </MenuItem>
  );
  return (
    <Menu
      align="end"
      offset={4}
      popupStyle={{ minWidth: 200, paddingVertical: 4, borderRadius: token("radius"), backgroundColor: token("popover"), boxShadow: floatShadow }}
      backdropStyle={{ backgroundColor: "rgba(0,0,0,0.3)" }}
      trigger={
        <View accessibilityLabel={`看谁：${on()?.label ?? ""}`} class="justify-center px-3" style={{ height: token("height-control"), borderRadius: token("radius-pill"), borderWidth: 1, borderColor: token("border"), backgroundColor: token("card") }} focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}>
          <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 1, maxWidth: 140 }}>{on()?.label}</Text>
        </View>
      }
    >
      <Each of={props.who.choices} key={(c) => c.id}>{(c) => item(c().badge ? `${c().label} · 有事等你` : c().label, () => props.who.onPick(c().id), c().id === props.who.on)}</Each>
      <If when={props.who.onAdd}>
        <MenuSeparator style={{ height: 1, marginVertical: 4, backgroundColor: token("border") }} />
        {item("新 agent", () => props.who.onAdd?.())}
      </If>
    </Menu>
  );
}
