// B′ · 墨水, in the colours the app has: B's shapes (filled buttons, outlined
// fields, an outlined pick, tabs for views, actions at a line's end) with no
// colour of its own. Only theme tokens: primary, accent, card, border, input,
// foreground, muted-foreground, destructive, muted.
// `link`: how a word that acts is told from the words around it without a colour.
import { Text, token, View } from "nsh";

import { CardHead } from "../../../../../components/base/CardHead";
import { type } from "../../../../../components/theme";
import type { Act, Kit } from "./kit";

export type LinkLook = "weight" | "underline";

function Btn(p: { label: string; kind?: "primary" | "secondary" | "danger"; small?: boolean }) {
  const k = p.kind ?? "secondary";
  return (
    <View
      role="button"
      class="items-center justify-center"
      style={{ height: p.small ? token("height-control-sm") : token("height-control"), paddingHorizontal: p.small ? 12 : 14, borderRadius: token("radius-pill"), backgroundColor: k === "primary" ? token("primary") : token("accent") }}
      hoverStyle={{ opacity: 0.85 }}
      focusVisibleStyle={{ borderWidth: 2, borderColor: token("ring") }}
    >
      <Text style={{ ...(p.small ? type.caption : type.body), fontWeight: "500", color: k === "primary" ? token("primary-foreground") : k === "danger" ? token("destructive") : token("foreground"), numberOfLines: 1 }}>{p.label}</Text>
    </View>
  );
}

const linkOf = (look: LinkLook) =>
  function Link(p: Act) {
    return (
      <Text
        role="button"
        hitSlop={10}
        style={{ ...type.caption, color: p.danger ? token("destructive") : token("foreground"), fontWeight: look === "weight" ? "500" : "400", textDecorationLine: look === "underline" ? "underline" : "none", numberOfLines: 1 }}
        hoverStyle={{ textDecorationLine: "underline" }}
      >
        {p.label}
        <If when={p.go}>
          <Text style={{ color: token("muted-foreground"), fontWeight: "400" }}>{" ›"}</Text>
        </If>
      </Text>
    );
  };

function Pill(p: { on: boolean; label: string; note?: string; lead?: any; check?: boolean }) {
  return (
    <View
      role="radio"
      class="flex-row items-center gap-2 px-3"
      style={{ height: 30, borderRadius: token("radius-pill"), borderWidth: p.on ? 1.5 : 1, borderColor: p.on ? token("foreground") : token("border"), backgroundColor: token("card") }}
      hoverStyle={{ backgroundColor: token("muted") }}
    >
      <If when={p.check && p.on}>
        <Text style={{ ...type.caption, fontWeight: "700", color: token("foreground") }}>✓</Text>
      </If>
      {p.lead}
      <Text style={{ ...type.body, color: token("foreground"), fontWeight: p.on ? "600" : "400", numberOfLines: 1 }}>{p.label}</Text>
      <If when={p.note}>
        <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{p.note}</Text>
      </If>
    </View>
  );
}

function Tag(p: { text: string; tone?: "live" | "wait" | "plain" }) {
  return (
    <View class="flex-row items-center gap-1">
      <If when={p.tone && p.tone !== "plain"}>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: p.tone === "live" ? token("live") : token("wait-mark") }} />
      </If>
      <Text style={{ ...type.micro, color: p.tone === "live" ? token("live") : p.tone === "wait" ? token("wait") : token("muted-foreground"), numberOfLines: 1 }}>{p.text}</Text>
    </View>
  );
}

export function bNoBlue(look: LinkLook): Kit {
  const Link = linkOf(look);
  return {
    Button: Btn,
    Link,
    Choices: (p) => (
      <View class="flex-row flex-wrap gap-2">
        <Each of={p.items}>{(o) => <Pill on={o().id === p.value} label={o().label} note={o().note} lead={o().lead} />}</Each>
      </View>
    ),
    Pick2: (p) => (
      <View class="flex-row gap-2">
        <Each of={p.items}>{(x, i) => <Pill on={i() === p.on} label={x()} />}</Each>
      </View>
    ),
    Toggles: (p) => (
      <View class="flex-row flex-wrap gap-2">
        <Each of={p.items}>{(o) => <Pill check on={p.on.includes(o().id)} label={o().label} lead={o().lead} />}</Each>
      </View>
    ),
    Views: (p) => (
      <View class="flex-row items-end gap-4" style={{ height: 24 }}>
        <Each of={p.items}>
          {(x, i) => (
            <View role="tab" class="justify-end" style={{ height: 24, borderBottomWidth: 2, borderColor: i() === p.on ? token("foreground") : "transparent" }}>
              <Text style={{ ...type.caption, color: i() === p.on ? token("foreground") : token("muted-foreground"), fontWeight: i() === p.on ? "600" : "400", paddingBottom: 3 }}>{x()}</Text>
            </View>
          )}
        </Each>
      </View>
    ),
    Field: (p) => (
      <View class="justify-center" style={{ height: p.small ? token("height-control-sm") : token("height-control"), width: p.width, flexGrow: p.width ? 0 : 1, minWidth: 0, paddingHorizontal: 10, borderRadius: token("radius-row"), backgroundColor: token("card"), borderWidth: 1, borderColor: token("input") }}>
        <Text style={{ ...(p.small ? type.caption : type.body), color: token("muted-foreground"), numberOfLines: 1 }}>{p.placeholder}</Text>
      </View>
    ),
    Tag,
    Row: (p) => (
      <View
        role={p.press ? "button" : undefined}
        class="flex-row items-start gap-3"
        style={{ paddingVertical: 10, paddingHorizontal: p.press ? 8 : 0, marginHorizontal: p.press ? -8 : 0, borderTopWidth: p.first || p.hover ? 0 : 1, borderColor: token("border"), borderRadius: p.hover ? token("radius-row") : 0, backgroundColor: p.hover ? token("muted") : "transparent" }}
        hoverStyle={p.press ? { backgroundColor: token("muted") } : undefined}
      >
        {p.children}
        <If when={p.press}>
          <Text style={{ fontSize: 18, lineHeight: 20, color: p.hover ? token("foreground") : token("muted-foreground"), alignSelf: "center" }}>›</Text>
        </If>
      </View>
    ),
    Head: (p) => (
      <View class="flex-row items-center gap-2" style={{ minHeight: 24 }}>
        <View class="flex-1" style={{ minWidth: 0 }}>
          <CardHead title={p.title} count={p.count} />
        </View>
        <If when={p.more}>
          <Link label={p.more!} go={p.moreGo} />
        </If>
        {p.right}
      </View>
    ),
    // Without a colour of their own, the actions keep to the line's end, apart from the state.
    ActLine: (p) => (
      <View class="flex-row flex-wrap items-center gap-4" style={{ paddingTop: 2 }}>
        <View class="flex-1" style={{ minWidth: 120 }}>
          <Text style={{ ...type.caption, color: token("muted-foreground") }}>{p.meta}</Text>
        </View>
        <View class="flex-row items-center gap-4">
          <Each of={p.acts}>{(x) => <Link {...x()} />}</Each>
        </View>
      </View>
    ),
    PageActs: (p) => (
      <View class="flex-row items-center gap-2">
        <Each of={p.acts}>{(x) => (x().go ? <View style={{ paddingRight: 8 }}><Link {...x()} /></View> : <Btn small label={x().label} kind={x().danger ? "danger" : "secondary"} />)}</Each>
      </View>
    ),
    FormEnd: (p) => (
      <View class="flex-row items-center gap-2">
        <Btn kind="primary" label={p.save} />
        <Btn label={p.cancel} />
      </View>
    ),
  };
}
