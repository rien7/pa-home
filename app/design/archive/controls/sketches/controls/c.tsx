// C · 仪表键: controls read as an instrument's keys, set apart from the
// readings around them. A button is a square-cornered key with a lip; the
// actions on a row are one strip of keys at its end; a setting is a selector
// with a lamp on the value it is at; a tag is a stamped label in mono; a row
// that opens says so with → at rest.
import { Text, token, View } from "nsh";

import { CardHead } from "../../../../../components/base/CardHead";
import { num, type } from "../../../../../components/theme";
import { type Act, type Kit, ld } from "./kit";

const R = 6;
const edge = () => ld("#D3D3CE", "#3C3C42");
const lip = () => ld("#BDBDB7", "#2A2A2E");

function Key(p: { label: string; kind?: "primary" | "secondary" | "danger"; small?: boolean; tiny?: boolean }) {
  const k = p.kind ?? "secondary";
  const h = () => (p.tiny ? 24 : p.small ? 28 : 32);
  return (
    <View
      role="button"
      class="items-center justify-center"
      style={{ height: h(), paddingHorizontal: p.tiny ? 8 : 12, borderRadius: R, backgroundColor: k === "primary" ? token("primary") : token("card"), borderWidth: 1, borderBottomWidth: 2, borderColor: k === "primary" ? token("primary") : edge(), borderBottomColor: k === "primary" ? ld("#000000", "#B9B9BE") : lip() }}
      hoverStyle={{ backgroundColor: k === "primary" ? token("primary") : token("muted") }}
      activeStyle={{ borderBottomWidth: 1, marginTop: 1 }}
    >
      <Text style={{ ...(p.small || p.tiny ? type.caption : type.body), fontWeight: "500", color: k === "primary" ? token("primary-foreground") : k === "danger" ? token("destructive") : token("foreground"), numberOfLines: 1 }}>{p.label}</Text>
    </View>
  );
}

/** Several keys as one strip, split by hairlines. */
function Strip(p: { acts: Act[] }) {
  return (
    <View class="flex-row" style={{ borderRadius: R, borderWidth: 1, borderBottomWidth: 2, borderColor: edge(), borderBottomColor: lip(), backgroundColor: token("card"), overflow: "hidden" }}>
      <Each of={p.acts}>
        {(x, i) => (
          <View role="button" hitSlop={{ top: 4, bottom: 4 }} class="justify-center" style={{ height: 23, paddingHorizontal: 8, borderLeftWidth: i() ? 1 : 0, borderColor: edge() }} hoverStyle={{ backgroundColor: token("muted") }}>
            <Text style={{ ...type.caption, color: x().danger ? token("destructive") : token("foreground"), numberOfLines: 1 }}>{x().label}</Text>
          </View>
        )}
      </Each>
    </View>
  );
}

function Go(p: { label: string }) {
  return (
    <Text role="button" hitSlop={10} style={{ ...type.caption, fontWeight: "500", color: token("foreground"), numberOfLines: 1 }} hoverStyle={{ textDecorationLine: "underline" }}>
      {p.label}
      <Text style={{ color: token("muted-foreground") }}>{" →"}</Text>
    </Text>
  );
}

function Link(p: Act) {
  return p.go ? <Go label={p.label} /> : <Strip acts={[p]} />;
}

/** A selector: one box, its values side by side, a lamp on the one it is at. */
function Selector(p: { items: { label: string; note?: string; lead?: any }[]; on: number }) {
  return (
    <View class="flex-row self-start" style={{ borderRadius: R, borderWidth: 1, borderColor: edge(), backgroundColor: token("muted"), padding: 2, gap: 2, maxWidth: "100%", flexWrap: "wrap" }}>
      <Each of={p.items}>
        {(x, i) => (
          <View role="radio" class="flex-row items-center gap-2" style={{ height: 28, paddingHorizontal: 10, borderRadius: R - 2, backgroundColor: i() === p.on ? token("card") : "transparent", borderWidth: 1, borderBottomWidth: i() === p.on ? 2 : 1, borderColor: i() === p.on ? edge() : "transparent", borderBottomColor: i() === p.on ? lip() : "transparent" }} hoverStyle={{ backgroundColor: i() === p.on ? token("card") : ld("#E8E8E4", "#29292E") }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: i() === p.on ? token("foreground") : ld("#CDCDC8", "#47474D") }} />
            {x().lead}
            <Text style={{ ...type.body, color: i() === p.on ? token("foreground") : token("foreground-secondary"), fontWeight: i() === p.on ? "600" : "400", numberOfLines: 1 }}>{x().label}</Text>
            <If when={x().note}>
              <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{x().note}</Text>
            </If>
          </View>
        )}
      </Each>
    </View>
  );
}

function Lamp(p: { on: boolean; label: string; lead?: any }) {
  return (
    <View role="checkbox" class="flex-row items-center gap-2" style={{ height: 30, paddingHorizontal: 10, borderRadius: R, borderWidth: 1, borderBottomWidth: 2, borderColor: edge(), borderBottomColor: lip(), backgroundColor: token("card") }} hoverStyle={{ backgroundColor: token("muted") }}>
      <View style={{ width: 8, height: 8, borderRadius: 2, borderWidth: 1.5, borderColor: p.on ? token("foreground") : ld("#BDBDB8", "#55555B"), backgroundColor: p.on ? token("foreground") : "transparent" }} />
      {p.lead}
      <Text style={{ ...type.body, color: token("foreground"), fontWeight: p.on ? "600" : "400", numberOfLines: 1 }}>{p.label}</Text>
    </View>
  );
}

function Tag(p: { text: string; tone?: "live" | "wait" | "plain" }) {
  return (
    <View class="flex-row items-center gap-1 px-1" style={{ height: 18, borderRadius: 3, borderWidth: 1, borderColor: p.tone === "live" ? ld("#B9D6C6", "#2C4A3A") : p.tone === "wait" ? ld("#E9CF9F", "#54401C") : token("border") }}>
      <Text style={{ ...type.micro, ...num, color: p.tone === "live" ? token("live") : p.tone === "wait" ? token("wait") : token("muted-foreground"), numberOfLines: 1 }}>{p.text}</Text>
    </View>
  );
}

export const c: Kit = {
  Button: (p) => <Key {...p} />,
  Link,
  Choices: (p) => <Selector items={p.items} on={p.items.findIndex((o) => o.id === p.value)} />,
  Pick2: (p) => <Selector items={p.items.map((label) => ({ label }))} on={p.on} />,
  Toggles: (p) => (
    <View class="flex-row flex-wrap gap-2">
      <Each of={p.items}>{(o) => <Lamp on={p.on.includes(o().id)} label={o().label} lead={o().lead} />}</Each>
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
    <View class="justify-center" style={{ height: p.small ? 28 : 32, width: p.width, flexGrow: p.width ? 0 : 1, minWidth: 0, paddingHorizontal: 10, borderRadius: R, backgroundColor: token("muted"), borderWidth: 1, borderColor: edge(), borderTopColor: lip() }}>
      <Text style={{ ...(p.small ? type.caption : type.body), color: token("muted-foreground"), numberOfLines: 1 }}>{p.placeholder}</Text>
    </View>
  ),
  Tag,
  Row: (p) => (
    <View
      role={p.press ? "button" : undefined}
      class="flex-row items-start gap-3"
      style={{ paddingVertical: 10, paddingHorizontal: p.press ? 8 : 0, marginHorizontal: p.press ? -8 : 0, borderTopWidth: p.first || p.hover ? 0 : 1, borderColor: token("border"), borderRadius: p.hover ? R : 0, backgroundColor: p.hover ? token("muted") : "transparent" }}
      hoverStyle={p.press ? { backgroundColor: token("muted") } : undefined}
    >
      {p.children}
      <If when={p.press}>
        <Text style={{ ...type.body, color: p.hover ? token("foreground") : token("muted-foreground"), alignSelf: "center" }}>→</Text>
      </If>
    </View>
  ),
  Head: (p) => (
    <View class="flex-row items-center gap-2" style={{ minHeight: 24 }}>
      <View class="flex-1" style={{ minWidth: 0 }}>
        <CardHead title={p.title} count={p.count} />
      </View>
      <If when={p.more}>{p.moreGo ? <Go label={p.more!} /> : <Key tiny label={`+ ${p.more}`} />}</If>
      {p.right}
    </View>
  ),
  // The reading on the left; the keys for it in one strip at the end.
  ActLine: (p) => (
    <View class="flex-row flex-wrap items-center gap-3" style={{ paddingTop: 4 }}>
      <View class="flex-1" style={{ minWidth: 120 }}>
        <Text style={{ ...type.caption, color: token("muted-foreground") }}>{p.meta}</Text>
      </View>
      <Strip acts={p.acts} />
    </View>
  ),
  PageActs: (p) => (
    <View class="flex-row items-center gap-4">
      <Each of={p.acts.filter((x) => x.go)}>{(x) => <Go label={x().label} />}</Each>
      <Strip acts={p.acts.filter((x) => !x.go)} />
    </View>
  ),
  FormEnd: (p) => (
    <View class="flex-row items-center gap-2">
      <Key kind="primary" label={p.save} />
      <Key label={p.cancel} />
    </View>
  ),
};
