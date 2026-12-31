// Buttons, on nsh/base's Button: pills on one ladder of fill. Primary (ink) is
// the one commit a block has, what Return would do; secondary (a grey wash) is
// an ordinary action; outline stands apart from washes beside it; ghost is a
// quiet command, ink words that are still a button (a hover wash, a ring);
// danger stops or removes, in red on the wash. A command is never words alone.
// Every kind keeps the same height and padding, so swapping a kind never moves
// the row.
import { Text, token } from "nsh";
import { Button as Press, Toolbar } from "nsh/base";

import { phone, ring, type } from "../theme";
import { Icon, type IconName } from "./Icon";

export type ButtonKind = "primary" | "secondary" | "outline" | "ghost" | "danger";

const fill = (k: ButtonKind) => (k === "primary" ? token("primary") : k === "secondary" || k === "danger" ? token("accent") : "transparent");
const wash = (k: ButtonKind) => (k === "primary" ? token("primary") : k === "secondary" || k === "danger" ? token("border") : token("muted"));
const ink = (k: ButtonKind) => (k === "primary" ? token("primary-foreground") : k === "danger" ? token("destructive") : token("foreground"));

export function Button(props: {
  label: string;
  /** What a screen reader says, where several say the same. */
  name?: string;
  kind?: ButtonKind;
  small?: boolean;
  /** The size that ends a row or a line of small words (24pt), for ghost commands. */
  row?: boolean;
  /** A phone's, at the foot of a screen: whole-width, a finger high. */
  large?: boolean;
  grow?: boolean;
  /** It leads somewhere: a drawn chevron after the words. */
  go?: boolean;
  /** A mark before the words (`plus` for one that makes a new thing). */
  lead?: IconName;
  /** Red words, on a ghost: stops or removes. */
  danger?: boolean;
  disabled?: boolean;
  /** At a line's start or end: a ghost's words keep the line's edge, its wash reaching past it. */
  edge?: "start" | "end";
  /** In a line lower than itself (a card's 20pt head): it reaches past it above and below, so the line keeps its height. */
  bleed?: boolean;
  onPress?: () => void;
}) {
  const k = () => props.kind ?? "secondary";
  const color = () => (props.danger ? token("destructive") : ink(k()));
  const small = () => (props.small || props.row) && !props.large;
  return (
    <Press
      accessibilityLabel={props.name}
      disabled={props.disabled}
      onPress={props.onPress}
      hitSlop={props.row ? 4 : phone() && !props.large ? 6 : undefined}
      class="flex-row items-center justify-center"
      style={{
        height: props.large ? token("height-control-lg") : props.row && !phone() ? 24 : props.small && !phone() ? token("height-control-sm") : token("height-control"),
        gap: 2,
        paddingLeft: props.row ? 8 : 12,
        paddingRight: props.go ? (props.row ? 4 : 8) : props.row ? 8 : 12,
        borderRadius: token("radius-pill"),
        flexGrow: props.grow ? 1 : 0,
        flexShrink: 1,
        maxWidth: "100%",
        minWidth: 0,
        marginLeft: props.edge === "start" ? (props.row ? -8 : -12) : 0,
        marginVertical: props.bleed ? -2 : 0,
        marginRight: props.edge === "end" ? (props.go ? (props.row ? -4 : -8) : props.row ? -8 : -12) : 0,
        backgroundColor: fill(k()),
        borderWidth: k() === "outline" ? 1 : 0,
        borderColor: token("border"),
      }}
      hoverStyle={{ backgroundColor: wash(k()) }}
      activeStyle={{ opacity: 0.75 }}
      focusVisibleStyle={ring()}
      disabledStyle={{ opacity: 0.45 }}
    >
      {props.lead ? <Icon name={props.lead} size={14} color={color()} /> : null}
      <Text style={{ ...(small() && !phone() ? type.caption : type.body), fontWeight: props.large ? "600" : "500", color: color(), maxWidth: "100%", flexShrink: 1, numberOfLines: 1 }}>{props.label}</Text>
      {props.go ? <Icon name="chevron" size={14} color={token("muted-foreground")} /> : null}
    </Press>
  );
}

/** A quiet command, or a way somewhere, written small: a ghost button of a row's size. Strong is the one thing to do in a quiet block (on the wash). */
export function Action(props: { label: string; name?: string; tone?: "plain" | "strong" | "danger"; go?: boolean; lead?: IconName; edge?: "start" | "end"; bleed?: boolean; onPress?: () => void }) {
  return <Button row kind={props.tone === "strong" ? "secondary" : "ghost"} danger={props.tone === "danger"} label={props.label} name={props.name} go={props.go} lead={props.lead} edge={props.tone === "strong" ? undefined : props.edge} bleed={props.bleed} onPress={props.onPress} />;
}

/** The commands for one thing, as one toolbar: one stop of Tab, the arrows between them. Of Actions, at a row's end its last words keep the row's edge; of buttons (a page head's), they stand apart and keep their own. */
export function Actions(props: { label?: string; children: any; edge?: "start" | "end"; buttons?: boolean }) {
  const edge = () => (props.buttons ? undefined : (props.edge ?? "end"));
  return (
    <Toolbar accessibilityLabel={props.label} class="flex-row flex-wrap items-center" style={{ gap: props.buttons ? 8 : 2, marginRight: edge() === "end" ? -8 : 0, marginLeft: edge() === "start" ? -8 : 0, flexShrink: 1 }}>
      {props.children}
    </Toolbar>
  );
}

/** A command drawn as its icon alone, named for the screen reader: a round ghost of a control's height. For a card's head, where words would crowd its name. */
export function IconButton(props: { icon: IconName; label: string; onPress?: () => void }) {
  return (
    <Press
      accessibilityLabel={props.label}
      onPress={props.onPress}
      hitSlop={phone() ? 4 : undefined}
      class="items-center justify-center"
      style={{ width: token("height-control"), height: token("height-control"), borderRadius: token("radius-pill") }}
      hoverStyle={{ backgroundColor: token("muted") }}
      activeStyle={{ opacity: 0.75 }}
      focusVisibleStyle={ring()}
    >
      <Icon name={props.icon} color={token("foreground-secondary")} />
    </Press>
  );
}
