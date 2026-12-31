// A · 刻度: the modules' own marks, no new colour. Only buttons are pills;
// a value is picked by a ring (the plan's ○ ●) or a box; words that act are
// ink and medium, words that lead end in ›; a field is a sunk panel; a tag is
// a dot and words, never a pill.
import { Text, token, View } from "nsh";

import { CardHead } from "../../../../../components/base/CardHead";
import { type } from "../../../../../components/theme";
import { type Act, type Kit, ld } from "./kit";

const ink = () => token("foreground");

function Btn(p: { label: string; kind?: "primary" | "secondary" | "danger"; small?: boolean }) {
  const k = p.kind ?? "secondary";
  return (
    <View
      role="button"
      class="items-center justify-center"
      style={{ height: p.small ? token("height-control-sm") : token("height-control"), paddingHorizontal: p.small ? 12 : 14, borderRadius: token("radius-pill"), backgroundColor: k === "primary" ? token("primary") : token("card"), borderWidth: k === "primary" ? 0 : 1, borderColor: k === "danger" ? ld("#E6C3BD", "#5A2E28") : ld("#D6D6D1", "#3A3A3F") }}
      hoverStyle={{ backgroundColor: k === "primary" ? token("primary") : token("muted") }}
    >
      <Text style={{ ...(p.small ? type.caption : type.body), fontWeight: "500", color: k === "primary" ? token("primary-foreground") : k === "danger" ? token("destructive") : ink(), numberOfLines: 1 }}>{p.label}</Text>
    </View>
  );
}

function Link(p: Act) {
  return (
    <Text role="button" hitSlop={10} style={{ ...type.caption, fontWeight: "500", color: p.danger ? token("destructive") : ink(), numberOfLines: 1 }} hoverStyle={{ textDecorationLine: "underline" }}>
      {p.label}
      <If when={p.go}>
        <Text style={{ color: token("muted-foreground"), fontWeight: "400" }}>{" ›"}</Text>
      </If>
    </Text>
  );
}

/** The plan's marks: ○ for a value not picked, ● inside a ring for the one picked. */
function Ring(p: { on: boolean }) {
  return (
    <View class="items-center justify-center" style={{ width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, borderColor: p.on ? ink() : ld("#A9A9A4", "#5C5C62") }}>
      <If when={p.on}>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: ink() }} />
      </If>
    </View>
  );
}
function Box(p: { on: boolean }) {
  return (
    <View class="items-center justify-center" style={{ width: 14, height: 14, borderRadius: 4, borderWidth: 1.5, borderColor: p.on ? ink() : ld("#A9A9A4", "#5C5C62"), backgroundColor: p.on ? ink() : "transparent" }}>
      <If when={p.on}>
        <Text style={{ fontSize: 10, lineHeight: 11, fontWeight: "700", color: token("card") }}>✓</Text>
      </If>
    </View>
  );
}

function Pick(p: { on: boolean; mark: any; label: string; note?: string; lead?: any }) {
  return (
    <View role="radio" class="flex-row items-center gap-2" style={{ height: 28, paddingHorizontal: 8, marginHorizontal: -8, borderRadius: token("radius-row") }} hoverStyle={{ backgroundColor: token("muted") }}>
      {p.mark}
      {p.lead}
      <Text style={{ ...type.body, color: token("foreground"), fontWeight: p.on ? "600" : "400", numberOfLines: 1 }}>{p.label}</Text>
      <If when={p.note}>
        <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{p.note}</Text>
      </If>
    </View>
  );
}

function Tag(p: { text: string; tone?: "live" | "wait" | "plain" }) {
  const c = () => (p.tone === "live" ? token("live") : p.tone === "wait" ? token("wait") : token("muted-foreground"));
  return (
    <View class="flex-row items-center gap-1">
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: p.tone === "live" ? token("live") : p.tone === "wait" ? token("wait-mark") : ld("#BDBDB8", "#55555B") }} />
      <Text style={{ ...type.micro, color: c(), numberOfLines: 1 }}>{p.text}</Text>
    </View>
  );
}

export const a: Kit = {
  Button: Btn,
  Link,
  Choices: (p) => (
    <View class="flex-row flex-wrap items-center" style={{ columnGap: 24, rowGap: 4, paddingLeft: 8 }}>
      <Each of={p.items}>{(o) => <Pick on={o().id === p.value} mark={<Ring on={o().id === p.value} />} label={o().label} note={o().note} lead={o().lead} />}</Each>
    </View>
  ),
  Pick2: (p) => (
    <View class="flex-row items-center" style={{ columnGap: 24, paddingLeft: 8 }}>
      <Each of={p.items}>{(x, i) => <Pick on={i() === p.on} mark={<Ring on={i() === p.on} />} label={x()} />}</Each>
    </View>
  ),
  Toggles: (p) => (
    <View class="flex-row flex-wrap items-center" style={{ columnGap: 24, paddingLeft: 8 }}>
      <Each of={p.items}>{(o) => <Pick on={p.on.includes(o().id)} mark={<Box on={p.on.includes(o().id)} />} label={o().label} lead={o().lead} />}</Each>
    </View>
  ),
  // Views of a list keep today's segmented control: the one control that switches what is shown.
  Views: (p) => (
    <View class="flex-row" style={{ padding: 2, borderRadius: token("radius-pill"), backgroundColor: token("muted") }}>
      <Each of={p.items}>
        {(x, i) => (
          <View class="justify-center px-3" style={{ height: 24, borderRadius: token("radius-pill"), backgroundColor: i() === p.on ? token("card") : "transparent", boxShadow: i() === p.on ? "0 1px 2px rgba(0,0,0,0.08)" : undefined }}>
            <Text style={{ ...type.caption, color: i() === p.on ? token("foreground") : token("muted-foreground"), fontWeight: i() === p.on ? "600" : "400" }}>{x()}</Text>
          </View>
        )}
      </Each>
    </View>
  ),
  Field: (p) => (
    <View class="justify-center" style={{ height: p.small ? token("height-control-sm") : token("height-control"), width: p.width, flexGrow: p.width ? 0 : 1, minWidth: 0, paddingHorizontal: 10, borderRadius: token("radius-row"), backgroundColor: token("muted"), borderWidth: 1, borderColor: "transparent", borderBottomColor: ld("#D6D6D1", "#3A3A3F") }}>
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
        <Text style={{ fontSize: 18, lineHeight: 20, color: p.hover ? token("foreground") : ld("#8E8E89", "#6E6E74"), alignSelf: "center" }}>›</Text>
      </If>
    </View>
  ),
  Head: (p) => (
    <View class="flex-row items-center gap-2" style={{ minHeight: 24 }}>
      <View class="flex-1" style={{ minWidth: 0 }}>
        <CardHead title={p.title} count={p.count} />
      </View>
      <If when={p.more}>
        <Link label={p.moreGo ? p.more! : `+ ${p.more}`} go={p.moreGo} />
      </If>
      {p.right}
    </View>
  ),
  // The state says itself in grey; what can be done is set apart at the line's end, in ink.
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
    <View class="flex-row items-center gap-4">
      <Btn kind="primary" label={p.save} />
      <Link label={p.cancel} />
    </View>
  ),
};
