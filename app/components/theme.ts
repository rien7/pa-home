// Shared style values, all read from the theme in nsh.json (`token()` is
// reactive to the appearance). Text styles are getters, so `...type.body`
// inside JSX follows a theme change.
import { platform, token, windowSize } from "nsh";

type Size = "micro" | "caption" | "body" | "read" | "title" | "display";
// Literal names, so a reader (and `seji tokens`) can see every token in use.
const sizes = {
  micro: () => [token("text-micro"), token("leading-micro")],
  caption: () => [token("text-caption"), token("leading-caption")],
  // A phone is held further from the eye than it is wide: what is read there is the reading size.
  body: () => (phone() ? [token("text-read"), token("leading-read")] : [token("text-body"), token("leading-body")]),
  read: () => [token("text-read"), token("leading-read")],
  title: () => [token("text-title"), token("leading-title")],
  display: () => [token("text-display"), token("leading-display")],
} satisfies Record<Size, () => number[]>;

const style = (size: Size) => {
  const [fontSize, lineHeight] = sizes[size]();
  return { fontFamily: token("font-sans"), fontSize, lineHeight };
};

export const type = {
  get micro() {
    return style("micro");
  },
  get caption() {
    return style("caption");
  },
  get body() {
    return style("body");
  },
  get read() {
    return style("read");
  },
  get title() {
    return { ...style("title"), fontWeight: "600" as const, letterSpacing: -0.2 };
  },
  get display() {
    return { ...style("display"), fontWeight: "600" as const, letterSpacing: -0.4 };
  },
};

/**
 * A field's words (`<Input>`): the text style, on an iPhone with no family, so
 * the system font itself. `font-sans` starts with it anyway, but nsh (0.11.1)
 * gives an iPhone's text view the list as a copy of it with the others as its
 * cascade, and what is typed there comes out in a serif.
 */
export const typed = <T extends { fontFamily?: string }>(s: T): Omit<T, "fontFamily"> | T => {
  if (platform.os !== "ios") return s;
  const { fontFamily: _, ...rest } = s;
  return rest;
};

/** Numbers and tool names: mono with tabular figures. */
export const num = {
  get fontFamily() {
    return token("font-mono");
  },
  fontVariant: ["tabular-nums"] as any,
};

/** The keyboard's ring: drawn outside the control, so its fill stays as it is. */
export const ring = () => ({ outlineWidth: 2, outlineStyle: "solid" as const, outlineColor: token("ring"), outlineOffset: 2 });

/** The one elevation, for cards; floating layers add their own. nsh keeps no shadow token. */
export const cardShadow = "0 1px 2px rgba(0,0,0,0.05)";
export const floatShadow = "0 2px 8px rgba(0,0,0,0.08)";

/** The system draws Liquid Glass: iOS and macOS 26, Android 13 and later. */
export const nativeGlass = () => {
  const v = parseFloat(platform.version) || 0;
  return ((platform.os === "ios" || platform.os === "macos") && v >= 26) || (platform.os === "android" && v >= 33);
};
/** What floats over content (the chat's field, the way down to the newest): the system's glass where it draws one, a blurred see-through card where the system blurs (Apple's before 26), and a card with `floatShadow` elsewhere (the web, Linux, Windows), which never looks like glass. */
export const glass = (press?: boolean) =>
  nativeGlass()
    ? { glassEffect: (press ? "regular interactive" : "regular") as "regular" | "regular interactive", backgroundColor: "transparent" }
    : platform.os === "ios" || platform.os === "macos"
      ? { backgroundColor: token("card-glass"), backdropFilter: "blur(24px)", borderWidth: 1, borderColor: token("border") }
      : { backgroundColor: token("card"), boxShadow: floatShadow, borderWidth: 1, borderColor: token("border") };

/** A phone or a tablet held in the hand: the system's bars and stacks, rows a finger finds (PhoneShell). Never by the window's width: a narrow window on a desktop is not a phone. */
export const phone = () => !platform.desktop;
/** Below 720pt the sidebar folds into a top bar and side-by-side columns stack. */
export const narrow = (below = 720) => windowSize().width < below;
/** A row of columns that stacks below a window width (720 by default; pages with fixed panes stack sooner). */
export const cols = (below = 720) => ({
  flexDirection: (narrow(below) ? "column" : "row") as "column" | "row",
  alignItems: (narrow(below) ? "stretch" : "flex-start") as "stretch" | "flex-start",
  gap: 16,
});
/** One column's share of the row; nothing when stacked. */
export const col = (n: number, below = 720) => (narrow(below) ? {} : { flex: n, minWidth: 0 });
/** Page side padding: 32 on a desktop, 16 when narrow. */
export const padX = () => (narrow() ? 16 : 32);

/** What an agent is doing, as its face shows it. */
export type Mood = "idle" | "thinking" | "working" | "offline" | "parked";
/** The one status vocabulary: plans, tasks, turns, reminders. */
export type Status = "live" | "waiting" | "planned" | "done" | "failed" | "held";
/** An agent's colour, as the owner picked it, and the rest of its face. */
export type { Look, Tone } from "../../protocol/src/index.ts";
import type { Tone } from "../../protocol/src/index.ts";

// Literal names, as above. A tone this app does not know yet (a newer daemon's) is drawn grey.
const fills = { green: () => token("agent-green"), blue: () => token("agent-blue"), violet: () => token("agent-violet"), teal: () => token("agent-teal"), rose: () => token("agent-rose"), off: () => token("agent-off") };
const faces = { green: () => token("agent-green-face"), blue: () => token("agent-blue-face"), violet: () => token("agent-violet-face"), teal: () => token("agent-teal-face"), rose: () => token("agent-rose-face"), off: () => token("agent-off-face") };

/** An agent's tone: the face fill and the features drawn on it. Offline is grey whatever the tone. */
export const toneFill = (t: Tone | "off") => (fills[t] ?? fills.off)();
export const toneFace = (t: Tone | "off") => (faces[t] ?? faces.off)();
