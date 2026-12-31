// A sketch of the app's `ui` layer as nsh's design guide asks for it, in B′'s
// look: each control wraps its nsh/base element (behaviour, focus, keyboard,
// screen readers come from it) and only adds the look, from theme tokens.
// Buttons are pills on a fill ladder (primary, secondary, outline, ghost, danger);
// commands are buttons, never link-styled words; a link is underlined and only
// for an address; marks are drawn, never typed. `state` draws a state at rest,
// for the gallery only.
import { Canvas, Text, token, View, type CanvasRenderingContext2D } from "nsh";
import { Button, Checkbox, Input, Link, Radio, RadioGroup, Switch, Tab, Tabs, Toggle, Toolbar } from "nsh/base";

import { type } from "../../../../../components/theme";

export type Shown = "rest" | "hover" | "pressed" | "focus" | "disabled";

/** The keyboard's ring, outside the control. */
export const ring = () => ({ outlineWidth: 2, outlineStyle: "solid" as const, outlineColor: token("ring"), outlineOffset: 2 });

// ── Icons: drawn on the 16pt grid in 1.5pt strokes, as components/base/Icon.

export type Mark = "chevron" | "check" | "plus";
export function UiIcon(p: { name: Mark; size?: number; color?: string }) {
  const s = () => p.size ?? 16;
  return <Canvas accessible={false} style={{ width: s(), height: s(), flexShrink: 0 }} draw={(cx) => draw(cx, p.name, s(), p.color ?? token("muted-foreground"))} />;
}
function draw(cx: CanvasRenderingContext2D, n: Mark, s: number, col: string) {
  const k = s / 16;
  cx.save();
  cx.scale(k, k);
  cx.strokeStyle = col;
  cx.lineWidth = n === "check" ? 2 : 1.5;
  cx.lineCap = "round";
  cx.lineJoin = "round";
  cx.beginPath();
  if (n === "chevron") (cx.moveTo(6.5, 4), cx.lineTo(10.5, 8), cx.lineTo(6.5, 12));
  else if (n === "check") (cx.moveTo(4, 8.5), cx.lineTo(7, 11.5), cx.lineTo(12, 5));
  else (cx.moveTo(8, 4), cx.lineTo(8, 12), cx.moveTo(4, 8), cx.lineTo(12, 8));
  cx.stroke();
  cx.restore();
}

// ── Text roles: a screen says what a line is, never which grey it is.

export function Meta(p: { children: any; tone?: "plain" | "wrong" }) {
  return <Text style={{ ...type.caption, color: p.tone === "wrong" ? token("destructive") : token("muted-foreground"), flexShrink: 1 }}>{p.children}</Text>;
}
export function Label(p: { children: any }) {
  return <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground-secondary") }}>{p.children}</Text>;
}

// ── Buttons.

export type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger";
/** `row`: the small ghost size that ends a row (24pt). */
export type Size = "row" | "sm" | "md";

const fill = (v: Variant) => (v === "primary" ? token("primary") : v === "secondary" || v === "danger" ? token("accent") : "transparent");
const hoverFill = (v: Variant) => (v === "primary" ? token("primary") : v === "secondary" || v === "danger" ? token("border") : token("muted"));
const ink = (v: Variant) => (v === "primary" ? token("primary-foreground") : v === "danger" ? token("destructive") : token("foreground"));

export function UiButton(p: { label: string; variant?: Variant; size?: Size; go?: boolean; lead?: Mark; tone?: "danger"; state?: Shown; name?: string; onPress?: () => void }) {
  const v = () => p.variant ?? "secondary";
  const h = () => (p.size === "row" ? 24 : p.size === "sm" ? token("height-control-sm") : token("height-control"));
  const shown = () => p.state ?? "rest";
  const color = () => (p.tone === "danger" ? token("destructive") : ink(v()));
  return (
    <Button
      accessibilityLabel={p.name}
      disabled={shown() === "disabled"}
      hitSlop={p.size === "row" ? 4 : undefined}
      onPress={p.onPress}
      class="flex-row items-center justify-center"
      style={{
        height: h(),
        gap: 2,
        paddingLeft: p.size === "row" ? 8 : 12,
        paddingRight: p.go ? (p.size === "row" ? 4 : 8) : p.size === "row" ? 8 : 12,
        borderRadius: token("radius-pill"),
        backgroundColor: shown() === "hover" || shown() === "pressed" ? hoverFill(v()) : fill(v()),
        borderWidth: v() === "outline" ? 1 : 0,
        borderColor: token("border"),
        opacity: shown() === "disabled" ? 0.45 : shown() === "pressed" ? 0.75 : 1,
        ...(shown() === "focus" ? ring() : {}),
      }}
      hoverStyle={{ backgroundColor: hoverFill(v()) }}
      activeStyle={{ opacity: 0.75 }}
      focusVisibleStyle={ring()}
      disabledStyle={{ opacity: 0.45 }}
    >
      <If when={p.lead}>
        <UiIcon name={p.lead!} size={14} color={color()} />
      </If>
      <Text style={{ ...(p.size === "md" ? type.body : type.caption), fontWeight: "500", color: color(), numberOfLines: 1 }}>{p.label}</Text>
      <If when={p.go}>
        <UiIcon name="chevron" size={14} />
      </If>
    </Button>
  );
}

/** The commands for one thing, as one toolbar of row-sized ghost buttons: one stop of Tab, arrows between them. */
export function UiActions(p: { label: string; acts: { label: string; danger?: boolean; go?: boolean }[]; state?: Shown }) {
  return (
    <Toolbar accessibilityLabel={p.label} class="flex-row items-center" style={{ gap: 2, marginRight: -8 }}>
      <Each of={p.acts}>{(a, i) => <UiButton variant="ghost" size="row" label={a().label} go={a().go} tone={a().danger ? "danger" : undefined} state={i() === 0 ? p.state : undefined} />}</Each>
    </Toolbar>
  );
}

/** A link: only for an address outside the app. Underlined at rest. */
export function UiLink(p: { label: string; href: string }) {
  return (
    <Link href={p.href} hitSlop={6} style={{ paddingVertical: 2 }} focusVisibleStyle={ring()}>
      <Text style={{ ...type.caption, color: token("foreground"), textDecorationLine: "underline" }}>{p.label}</Text>
    </Link>
  );
}

// ── Picking.

export type Opt = { id: string; label: string; note?: string; lead?: any };

function PickFace(p: { on: boolean; label: string; note?: string; lead?: any; check?: boolean; state?: Shown }) {
  return (
    <View class="flex-row items-center gap-2">
      <If when={p.check && p.on}>
        <UiIcon name="check" size={14} color={token("foreground")} />
      </If>
      {p.lead}
      <Text style={{ ...type.body, color: token("foreground"), fontWeight: p.on ? "600" : "400", numberOfLines: 1 }}>{p.label}</Text>
      <If when={p.note}>
        <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{p.note}</Text>
      </If>
    </View>
  );
}
const pickStyle = (on: boolean, shown: Shown) => ({
  height: 30,
  paddingHorizontal: 12,
  borderRadius: token("radius-pill"),
  borderWidth: on ? 1.5 : 1,
  borderColor: on ? token("foreground") : token("border"),
  backgroundColor: shown === "hover" ? token("muted") : token("card"),
  opacity: shown === "disabled" ? 0.45 : 1,
  ...(shown === "focus" ? ring() : {}),
});

/** One of a few, all in view: a radio group; the one picked is outlined in ink. */
export function UiChoices(p: { label: string; items: Opt[]; value: string; state?: Shown }) {
  return (
    <RadioGroup accessibilityLabel={p.label} axis="horizontal" class="flex-row flex-wrap gap-2">
      <Each of={p.items} key={(o) => o.id}>
        {(o, i) => (
          <Radio checked={o().id === p.value} class="justify-center" style={pickStyle(o().id === p.value, i() === 1 ? (p.state ?? "rest") : "rest")} hoverStyle={{ backgroundColor: token("muted") }} focusVisibleStyle={ring()}>
            <PickFace on={o().id === p.value} label={o().label} note={o().note} lead={o().lead} />
          </Radio>
        )}
      </Each>
    </RadioGroup>
  );
}

/** Any of a few: toggles, a drawn check on those that are on. */
export function UiToggles(p: { label: string; items: Opt[]; on: string[] }) {
  return (
    <View accessibilityLabel={p.label} class="flex-row flex-wrap gap-2">
      <Each of={p.items} key={(o) => o.id}>
        {(o) => (
          <Toggle pressed={p.on.includes(o().id)} accessibilityLabel={`${p.label}：${o().label}`} class="justify-center" style={pickStyle(p.on.includes(o().id), "rest")} hoverStyle={{ backgroundColor: token("muted") }} focusVisibleStyle={ring()}>
            <PickFace check on={p.on.includes(o().id)} label={o().label} lead={o().lead} />
          </Toggle>
        )}
      </Each>
    </View>
  );
}

/** On or off, and it takes effect at once. */
export function UiSwitch(p: { label: string; on: boolean; state?: Shown }) {
  return (
    <Switch
      checked={p.on}
      accessibilityLabel={p.label}
      disabled={p.state === "disabled"}
      class="flex-row items-center gap-3 self-start" style={{ minHeight: 24 }}
      trackStyle={{ width: 32, height: 18, padding: 2, borderRadius: 9, justifyContent: "center", alignItems: p.on ? "flex-end" : "flex-start", backgroundColor: p.on ? token("foreground") : token("muted-foreground"), opacity: p.state === "disabled" ? 0.45 : 1 }}
      thumbStyle={{ width: 14, height: 14, borderRadius: 7, backgroundColor: token("card"), boxShadow: "0 1px 2px rgba(0,0,0,0.2)" }}
      focusVisibleStyle={ring()}
      hitSlop={4}
    >
      <Text style={{ ...type.body, color: token("foreground") }}>{p.label}</Text>
    </Switch>
  );
}

/** A checkbox, for one independent yes or no inside a form. */
export function UiCheckbox(p: { label: string; on: boolean }) {
  return (
    <Checkbox
      checked={p.on}
      hitSlop={4}
      focusVisibleStyle={ring()}
      class="flex-row items-center gap-2 self-start" style={{ minHeight: 24 }}
      indicatorStyle={{ width: 16, height: 16, borderRadius: 4, borderWidth: 1.5, borderColor: p.on ? token("foreground") : token("muted-foreground"), backgroundColor: p.on ? token("foreground") : "transparent", alignItems: "center", justifyContent: "center" }}
      indicator={<If when={p.on}><UiIcon name="check" size={12} color={token("card")} /></If>}
    >
      <Text style={{ ...type.body, color: token("foreground") }}>{p.label}</Text>
    </Checkbox>
  );
}

/** Views of one list: tabs, a line under the one shown. */
export function UiTabs(p: { label: string; items: string[]; on: number }) {
  return (
    <Tabs accessibilityLabel={p.label} class="flex-row items-end gap-4" style={{ height: 24 }}>
      <Each of={p.items}>
        {(x, i) => (
          <Tab selected={i() === p.on} class="justify-end" style={{ height: 24, borderBottomWidth: 2, borderColor: i() === p.on ? token("foreground") : "transparent" }} hoverStyle={{ borderColor: i() === p.on ? token("foreground") : token("border") }} focusVisibleStyle={ring()}>
            <Text style={{ ...type.caption, color: i() === p.on ? token("foreground") : token("muted-foreground"), fontWeight: i() === p.on ? "600" : "400", paddingBottom: 3 }}>{x()}</Text>
          </Tab>
        )}
      </Each>
    </Tabs>
  );
}

// ── Typing.

export function UiField(p: { placeholder: string; label?: string; value?: string; small?: boolean; width?: number; state?: Shown | "wrong" }) {
  return (
    <Input
      value={p.value}
      placeholder={p.placeholder}
      accessibilityLabel={p.label ?? p.placeholder}
      style={{
        ...(p.small ? type.caption : type.body),
        color: token("foreground"),
        height: p.small ? token("height-control-sm") : token("height-control"),
        width: p.width,
        flexGrow: p.width ? 0 : 1,
        flexShrink: 1,
        minWidth: 0,
        paddingHorizontal: 10,
        borderRadius: token("radius-row"),
        borderWidth: 1,
        borderColor: p.state === "wrong" ? token("destructive") : p.state === "focus" ? token("ring") : token("input"),
        backgroundColor: token("card"),
        opacity: p.state === "disabled" ? 0.45 : 1,
      }}
      focusVisibleStyle={{ borderColor: token("ring") }}
    />
  );
}

// ── Saying.

/** A fact about a thing; never pressed: a dot in its tone and small words. */
export function UiTag(p: { text: string; tone?: "live" | "wait" | "plain" }) {
  return (
    <View class="flex-row items-center gap-1">
      <If when={p.tone && p.tone !== "plain"}>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: p.tone === "live" ? token("live") : token("wait-mark") }} />
      </If>
      <Text style={{ ...type.micro, color: p.tone === "live" ? token("live") : p.tone === "wait" ? token("wait") : token("muted-foreground"), numberOfLines: 1 }}>{p.text}</Text>
    </View>
  );
}

/** A row in a card; `press`: it opens what it names, and ends in a drawn chevron. */
export function UiRow(p: { children: any; first?: boolean; press?: boolean; state?: Shown }) {
  const lit = () => p.state === "hover";
  return (
    <View
      role={p.press ? "button" : undefined}
      class="flex-row items-start gap-3"
      style={{ paddingVertical: 10, paddingHorizontal: p.press ? 8 : 0, marginHorizontal: p.press ? -8 : 0, borderTopWidth: p.first || lit() ? 0 : 1, borderColor: token("border"), borderRadius: lit() ? token("radius-row") : 0, backgroundColor: lit() ? token("muted") : "transparent" }}
      hoverStyle={p.press ? { backgroundColor: token("muted") } : undefined}
      focusVisibleStyle={p.press ? ring() : undefined}
    >
      {p.children}
      <If when={p.press}>
        <View style={{ alignSelf: "center" }}>
          <UiIcon name="chevron" color={lit() ? token("foreground") : token("muted-foreground")} />
        </View>
      </If>
    </View>
  );
}
