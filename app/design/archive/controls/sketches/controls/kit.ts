// One set of base controls, as a direction draws them. The scene (Scene.tsx)
// is the same for every set, so the sets can be compared side by side.
import { colorScheme } from "nsh";

export type Opt = { id: string; label: string; note?: string; lead?: any };
/** An action said in a line: `go` leads somewhere, `danger` stops or removes. */
export type Act = { label: string; go?: boolean; danger?: boolean };

export type Kit = {
  /** Does something now. */
  Button: (p: { label: string; kind?: "primary" | "secondary" | "danger"; small?: boolean }) => any;
  /** An action written as words, in a line or at a row's end. */
  Link: (p: Act) => any;
  /** Pick one value of a setting. */
  Choices: (p: { items: Opt[]; value: string }) => any;
  /** Two values of a setting (today: a segmented control). */
  Pick2: (p: { items: [string, string]; on: number }) => any;
  /** Pick any of a few. */
  Toggles: (p: { items: Opt[]; on: string[] }) => any;
  /** A few views of one list. */
  Views: (p: { items: string[]; on: number }) => any;
  /** Typing. */
  Field: (p: { placeholder: string; small?: boolean; width?: number }) => any;
  /** A fact about a thing; never pressed. */
  Tag: (p: { text: string; tone?: "live" | "wait" | "plain" }) => any;
  /** A row in a card; `press` opens what it names; `hover` draws it hovered. */
  Row: (p: { children: any; first?: boolean; press?: boolean; hover?: boolean }) => any;
  /** A card's head; `more` leads to all of it (`moreGo`) or does something. */
  Head: (p: { title: string; count?: string; more?: string; moreGo?: boolean; right?: any }) => any;
  /** A line of state with what can be done about it. */
  ActLine: (p: { meta: string; acts: Act[] }) => any;
  /** What a page's head offers: places to go and things to do. */
  PageActs: (p: { acts: Act[] }) => any;
  /** A form's end: save and its way back. */
  FormEnd: (p: { save: string; cancel: string }) => any;
};

/** A value for light and one for dark: for sketch colours not in the theme yet. */
export const ld = (light: string, dark: string) => (colorScheme() === "dark" ? dark : light);
