// The API pa-home gives to a plugin's code, version 1.3 (`docs/plugins.md`).
// A plugin names a module in its `plugin.json` (`"daemon": "daemon/index.ts"`);
// once the owner approved its files, the daemon imports it in each agent that
// has the plugin, and calls its default export with this object:
//
//   import type { PluginApi, PluginCode } from "./plugin";   // this file, types only
//   export default function plugin(api: PluginApi): PluginCode { … }
//
// The code runs in the daemon's process and can do whatever the daemon can.
// What it gives the agent goes the agent's ways: its tools are asked about as
// the owner set for the plugin, and what it tells the agent counts as words
// from outside. This file stands on its own, so it can be copied into a plugin.
//
// Adding to this API raises its minor version; taking away or changing what is
// there raises its major one.

/** A JSON Schema for an object: what the model fills in. */
export type InputSchema = { type: "object"; properties?: Record<string, unknown>; required?: string[]; additionalProperties?: boolean; [k: string]: unknown };

/** Where a call came from: hand it to `tell` to answer there, now or after a restart. Opaque. */
export type Where = string & { readonly __where: unique symbol };

/** What a tool came to. `text` is what the model reads. */
export type ToolOutcome = { ok: true; text: string; data?: unknown } | { ok: false; error: string; retry?: boolean };

export interface PluginTool {
  /** Lowercase letters, digits and `_`; the agent has it as `<plugin>-<name>`. */
  name: string;
  /** For the model: what it does, when to use it. */
  description: string;
  /** No field called `project`: pa-home calls a plugin's tools for one of its projects with a parameter of that name, and leaves out a tool whose input has one (its plugin shows why). */
  input: InputSchema;
  /** `read`: changes nothing anywhere; the owner's ask for the plugin goes by this. */
  effect: "read" | "write";
  run(input: Record<string, unknown>, call: ToolCall): Promise<ToolOutcome>;
}

/** Of a call of one of its tools. */
export interface ToolCall {
  where: Where;
  signal: AbortSignal;
  /** The project the call is for, when the plugin hangs on projects: hand it to `tell`. Opaque. (1.1) */
  project?: string;
}

/**
 * How what it tells wakes the agent (1.1).
 * - `now` (the default): at once, as a person's message does; for an answer
 *   the agent waits for.
 * - `auto`: as something that happened: at most a few times an hour (the
 *   kit's `autoPerHour`, for all of the agent); for what comes of itself, a
 *   rule that fired.
 * - `later`: not at all: it is there when the agent next runs.
 */
export type Wake = "now" | "auto" | "later";

export interface TellOptions {
  wake?: Wake;
  /** Told once: the same key again, with the same text, is not told again; with another text it is refused. */
  key?: string;
  /** The project it is about (`ToolCall.project`): the agent is told which. */
  project?: string;
}

/**
 * Something that happened, or will, that its code tells of (1.2): what an
 * agent's rules watch (\`plugin.json\` \`events\` says which kinds there are).
 * Told again by the same key, it is that one as it is now: a rule of the
 * event fires again only when something of it changed.
 */
export interface Happening {
  /** One of those \`plugin.json\` \`events\` names. */
  kind: string;
  /** What it is, in the plugin's own terms (an id); at most 200 characters. */
  key: string;
  /** What the agent reads of it. Not needed with \`gone\`. */
  text?: string;
  /** When it will be, ms: a rule may fire so long before. */
  at?: number;
  /** What a rule's conditions are tried on: JSON, at most 20000 characters of it. */
  record?: Record<string, unknown>;
  /** It is no more (an event taken off a calendar): nothing fires before it. */
  gone?: true;
  /**
   * It is the case, not news (1.3): what the code finds when it looks, such
   * as what is open when it starts. Kept, so rules fire before it and the
   * agent looks at it when it is due (\`plugin.json\` \`events\` \`at\`); no rule
   * of the event fires for it, and it is not put to the agent's attention.
   * Told again without it once it changes, it is news.
   */
  standing?: true;
}

/** One of a setting's options. `default`: chosen when nothing is yet. */
export interface SettingOption {
  value: string;
  label: string;
  default?: true;
}

/** What it keeps for itself, in the agent's data; kept with it in a backup. */
export interface PluginStore {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export interface PluginApi {
  /** The API's version. */
  api: "1.3";
  /** The id of the agent it is in. */
  agent: string;
  /** What the owner set for this agent, by the names in `settings` (and those `mcp.json` asks for). */
  values: Readonly<Record<string, string>>;
  /** A directory of its own, in the agent's data. */
  dir: string;
  store: PluginStore;
  /** A line in the daemon's log. */
  log(line: string): void;
  /** Aborts when the agent stops: stop what runs then. */
  signal: AbortSignal;
  /** The conversation with the owner: where to tell what came from no call. (1.1) */
  owner: Where;
  /**
   * Tell the agent something where a call came from: it is woken as `wake`
   * says, and reads it as from this plugin. Rejects when that conversation is
   * not there, and for a key used with other text.
   */
  tell(where: Where, text: string, options?: TellOptions): Promise<void>;
  /**
   * Tell of something that happened, or will (1.2): the agent's rules that
   * watch it fire. Nothing wakes the agent of itself. Rejects for a kind
   * \`plugin.json\` does not name, and for what is not as \`Happening\` says.
   */
  emit(event: Happening): Promise<void>;
}

export interface PluginCode {
  tools: PluginTool[];
  /**
   * The options of a setting whose `options` are `"code"`, with what is set
   * now (for one that depends on another). Called when the owner opens the
   * plugin's settings, in the agent as it runs.
   */
  options?(setting: string, values: Readonly<Record<string, string>>, signal: AbortSignal): Promise<SettingOption[]>;
  /**
   * How things stand now, in a few lines for the agent (1.3): what is open,
   * what is due today, what is out of the ordinary. Asked when the agent
   * looks over the owner's day, a few times a day while its attention is on
   * and the plugin is on its list. null: nothing to say. Kept short: at most
   * 2000 characters are read, and it is given 15 seconds.
   */
  situation?(signal: AbortSignal): Promise<string | null>;
  /** The agent stops: let go of what runs. */
  close?(): void | Promise<void>;
}

/** What a plugin's module exports by default. */
export type Plugin = (api: PluginApi) => PluginCode | Promise<PluginCode>;
