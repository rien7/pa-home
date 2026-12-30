// The API pa-home gives to an extension, version 1.0: an nsh package that
// runs inside the app and adds pages to it (`docs/extensions.md`). An
// extension is a module whose default export takes this object:
//
//   import type { PaHome } from "./extension";      // this file, types only
//   export default function activate(home: PaHome) { … }
//
// It returns a function that takes back what it added; it is called before a
// newer build of it is activated and when it is uninstalled. This file stands on
// its own, so it can be copied into an extension. Functions marked "follows" read
// the app's state: called in a view or an effect, they run again when it changes.
//
// Adding to this API raises its minor version; taking away or changing what is
// there raises its major one.

/** `all`, or the id of the agent the sidebar is on. */
export type Scope = "all" | (string & {});

export type Icon = "now" | "tasks" | "reminders" | "memory" | "contacts" | "grants" | "streams" | "journal" | "runtimes" | "bridges" | "plugins" | "usage" | "settings" | "add";
/** The one status vocabulary, each with its mark (`ui.Glyph`). */
export type Status = "live" | "waiting" | "planned" | "done" | "failed" | "held";

/** What a view is given. Read it as `props.scope`: it changes. */
export interface ViewProps {
  scope: Scope;
}
export type View<P = ViewProps> = (props: P) => any;

/** A page of its own in the sidebar, after pa-home's. */
export interface Section {
  /** Its own among all extensions': start it with yours (`field-notes.list`). */
  id: string;
  label: string;
  /** Default: `plugins`. */
  icon?: Icon;
  /** Follows. A number after the label; 0 shows nothing. `urgent`: it waits for the owner. */
  count?: (scope: Scope) => number;
  urgent?: boolean;
  view: View;
}

/** A card on 现在, under pa-home's. The card and its title are pa-home's; `view` is what is in it. */
export interface Overview {
  /** As a section's. */
  id: string;
  title: string;
  /** Follows. After the title. */
  count?: (scope: Scope) => number | string;
  /** Follows. False: nothing to say now, and the card is not there. */
  show?: (scope: Scope) => boolean;
  /** The id of a section of yours the card leads to, and the words for it. */
  more?: { section: string; label: string };
  view: View;
}

export interface Agent {
  id: string;
  name: string;
  /** It is running and can be reached. */
  up: boolean;
}

/** Names an MCP server of a plugin an agent has. */
export interface ServerRef {
  agent: string;
  /** The name in the plugin's `plugin.json`; `mcp` for a server the owner gave the agent by hand. */
  plugin: string;
  /** The server's name in the plugin's `mcp.json`. */
  name: string;
}

export interface Server extends ServerRef {
  /**
   * `ready`: it can be used. `starting`: being connected, or tried again soon.
   * `needs_login`: the owner signs in to it (`login`). `needs_owner`: it waits
   * for a value or a yes the owner gives on the 插件 page. `failed`: see there.
   * `off`: turned off, or its agent does not run.
   */
  state: "ready" | "starting" | "needs_login" | "needs_owner" | "failed" | "off";
  /** Whether someone signed in; absent when it takes no sign-in. */
  login?: "none" | "done";
  /** A sign-in is open in the browser. */
  signingIn: boolean;
  /** `fetch` reaches it: a server at a URL, not a program. */
  fetchable: boolean;
}

export interface FetchInit {
  /** Default: GET. */
  method?: "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Without what lets it in: the daemon adds that. */
  headers?: Record<string, string>;
  /** Text only, 8 MB at most. */
  body?: string;
}

/**
 * What `fetch` rejects with when no answer of the server's came: an `Error`
 * with a `reason`. `needs_login`: begin a sign-in (`login`). `not_running`: the
 * agent is paused or stopped. `elsewhere`: another origin than the server's.
 * `unsettled`: the sign-in cannot be renewed just now; try again. `no_daemon`:
 * the daemon cannot be reached.
 */
export interface FetchError extends Error {
  reason: "not_found" | "not_running" | "elsewhere" | "needs_login" | "unsettled" | "too_large" | "unreachable" | "invalid" | "no_daemon";
}

/** How something asked for went. `error` is for a log: it is not the owner's language. */
export type Done = { ok: true } | { ok: false; error: string; code?: string };

/** A change held for five seconds with 撤回: pa-home's way of asking "are you sure". */
export interface Held {
  /** Follows. */
  pending: () => { what: string; left: number; seconds: number } | null;
  /** Follows. What came of the last one. */
  note: () => string | null;
  /** `what` finishes "5 秒后…" (`删掉「…」`); `send` does it when the time is over, or when the page is left before that, and says what came of it (shown on top of the next page when this one is gone). Take what it is about before `start`, as `scope` may be another by then. */
  start: (what: string, send: () => Promise<string>) => void;
  undo: () => void;
}

export interface TextStyle {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  fontWeight?: "600";
  letterSpacing?: number;
}

export type Choice = { id: string; label: string; note?: string };

/**
 * pa-home's components. They follow its theme; colours and sizes of your own
 * views come from it too (`token("muted-foreground")` of `nsh`).
 */
export interface Ui {
  /** The frame of a page: scrolls, with the paddings every page has. */
  Page: View<{ children?: any }>;
  /** Its title, one line of what is in it, and what stands at its end. */
  PageHead: View<{ title: string; sub: string; children?: any }>;
  Card: View<{ children?: any; pad?: number; gap?: number }>;
  CardHead: View<{ icon?: Icon; title: string; count?: string | number }>;
  /** A line of a card's list; `first` has no hairline above it. */
  Row: View<{ children?: any; first?: boolean; top?: boolean; onPress?: () => void }>;
  /** A line with a lead, a title and a line under it. */
  Entry: View<{ lead: any; title: string; sub?: string; dim?: boolean; tail?: any; first?: boolean; children?: any }>;
  /** A line of a list that opens something. */
  ListRow: View<{ children?: any; selected?: boolean; inCard?: boolean; onPress?: () => void }>;
  /** Something that is off, with one way to where it is settled. */
  Notice: View<{ status: Status; text: string; act?: { label: string; press: () => void } }>;
  /** What stands where a list is empty. */
  Quiet: View<{ text: string }>;
  Tag: View<{ text: string; tone?: "wait" | "live" | "plain" }>;
  Glyph: View<{ status: Status; size?: number }>;
  Icon: View<{ name: Icon; size?: number; color?: string }>;
  Meter: View<{ value: number; width?: number; tone?: "plain" | "muted" | "live" | "wait" | "failed"; label?: string }>;
  /** One `primary` to a block. */
  Button: View<{ label: string; kind?: "primary" | "secondary" | "quiet" | "danger"; small?: boolean; onPress?: () => void }>;
  TextLink: View<{ label: string; tone?: "plain" | "strong" | "danger"; onPress?: () => void }>;
  Field: View<{ label: string; hint?: string; error?: string | null; children: any }>;
  TextField: View<{ placeholder: string; label?: string; value?: string; width?: number; grow?: boolean; small?: boolean; secret?: boolean; onChange?: (value: string) => void; onSubmit?: (value: string) => void }>;
  /** Pick one of a few; `Toggles`: any of them. */
  Choices: View<{ label: string; items: Choice[]; value: string | null; onChange: (id: string) => void }>;
  Toggles: View<{ label: string; items: Choice[]; on: string[]; onChange: (id: string, on: boolean) => void }>;
  /** Shows a held change while it waits, then what came of it. */
  HeldBar: View<{ held: Held }>;
  /** Call it in a view. A change that still waits when the view goes is not made. */
  heldChange: (seconds?: number) => Held;
  /** Text styles, to spread into a `style` (`{ ...ui.type.body }`). */
  type: { readonly micro: TextStyle; readonly caption: TextStyle; readonly body: TextStyle; readonly read: TextStyle; readonly title: TextStyle };
  /** Follows. The window is narrow: a list and what it opens are two screens. */
  narrow: () => boolean;
}

export interface PaHome {
  /** The version of this API the app has. */
  readonly api: string;
  /** Adds a page. What it returns takes it away. Throws when the id is taken. */
  addSection(section: Section): () => void;
  /** Adds a card on 现在, as `addSection`. */
  addOverview(overview: Overview): () => void;
  /** Goes to a section of yours; `scope`: and to an agent. */
  open(section: string, scope?: Scope): void;
  /** Follows. The agents on every computer the app shows. */
  agents(): Agent[];
  /** Follows. The MCP servers those agents have; look for your plugin's by its name. */
  servers(): Server[];
  /**
   * Sends a request to a server, with its configured headers and the owner's
   * sign-in, which the daemon adds and nobody here sees. `url` is resolved
   * against the server's own (`/notes`: at its root) and stays at its origin. Redirects are not followed and
   * cookies are not told. Any answer of the server's resolves, a 404 too; else
   * it rejects with a `FetchError`.
   */
  fetch(server: ServerRef, url: string, init?: FetchInit): Promise<Response>;
  /** Begins a sign-in and opens its page in the browser. It is done when the server's `login` says so. */
  login(server: ServerRef): Promise<Done>;
  /**
   * Writes to an agent in the owner's conversation with it, as the owner: it
   * trusts these words like theirs. Send what the owner wrote or pressed for,
   * never text a server gave you.
   */
  send(agent: string, text: string): Promise<Done>;
  readonly ui: Ui;
}
