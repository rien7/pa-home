// What a page may do with the screens over it on a phone, where an item's
// actions are on a screen of its own: open one, close it. And what is around
// the page there: what the system's bar says already, and the room its end
// needs over the bars. On a desktop there are no screens (`null`), and a page
// is on its own.
import { context } from "nsh";

export type Act = { label: string; /** What a screen reader says, where several say the same. */ name?: string; tone?: "plain" | "strong" | "danger"; onPress: () => void; /** The item's screen stays open after it. */ stay?: boolean };

/** An item opened from a list: what it is, and what can be done with it, at the foot. Both are read while it is open. */
export type Item = { title: string; body: () => any; acts?: () => Act[] };

export type Screens = { open: (item: Item) => void; close: () => void };
export const Screens = context<Screens | null>(null);

export type Around = { /** What the system's bar calls this screen. */ title?: string; /** Under what scrolls to the end: a tab bar, the home indicator. */ foot: () => number };
export const Around = context<Around | null>(null);
