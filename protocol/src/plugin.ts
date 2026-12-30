// The API pa-home gives to a plugin's code, version 1.0 (`docs/plugins.md`).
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
  run(input: Record<string, unknown>, call: { where: Where; signal: AbortSignal }): Promise<ToolOutcome>;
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
  api: "1.0";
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
  /**
   * Tell the agent something where a call came from: it is woken, and reads
   * it as from this plugin. Rejects when that conversation is not there.
   */
  tell(where: Where, text: string): Promise<void>;
}

export interface PluginCode {
  tools: PluginTool[];
  /**
   * The options of a setting whose `options` are `"code"`, with what is set
   * now (for one that depends on another). Called when the owner opens the
   * plugin's settings, in the agent as it runs.
   */
  options?(setting: string, values: Readonly<Record<string, string>>, signal: AbortSignal): Promise<SettingOption[]>;
  /** The agent stops: let go of what runs. */
  close?(): void | Promise<void>;
}

/** What a plugin's module exports by default. */
export type Plugin = (api: PluginApi) => PluginCode | Promise<PluginCode>;
