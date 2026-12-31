// The code a plugin may have of its own (`plugin.json` `daemon`), and what it
// sets for an agent (`settings`). The code is a module in the plugin's
// directory whose default export takes `PluginApi` (`protocol/src/plugin.ts`).
// It runs in the daemon's process, so it is imported only once the owner
// approved the plugin's files as they are, and from a copy of them named by
// their hash (`packages.ts`): what runs is what was looked at, and a newer one
// is a module of its own.
//
// What the agent gets of it goes the agent's ways:
// - its tools are the plugin's, `<plugin>-<tool>`, hung on projects as its
//   servers are; the owner's ask for the plugin holds for them;
// - what it tells the agent is written by a member of its own, `plugin:<name>`,
//   and counts as from outside where that is judged (`outside.ts`); it wakes
//   the agent at once, or as something that happened (the kit's `auto`: a few
//   times an hour), or not;
// - what it tells of (`emit`) goes to the agent's rules (`rules.ts`), which
//   fire as they say;
// - one that fails to load, or is slow, leaves the agent without it, never
//   without the rest (`agent-packages.ts`).
// Workers do not have it: what it tells goes to the conversation a call came
// from, which is the lead's.

import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import { isAbsolute, join, normalize, relative } from "node:path";
import { pathToFileURL } from "node:url";
import type { Member } from "@rien7/agent/inbox";
import { type AgentPlugin, type KeyValue, type PluginParts, postAs, type TurnScope } from "@rien7/agent/kit";
import { check, fail, fromStandard, holdWhen, ok, type Tool } from "@rien7/agent/tools";
import type { AskMode, PluginEventKind, PluginSetting, SettingOption, SettingOptions } from "../../protocol/src/index.ts";
import type { InputSchema, PluginApi, PluginCode, PluginTool, TellOptions, ToolOutcome, Where } from "../../protocol/src/plugin.ts";
import { reminderText } from "./approval-text.ts";
import { scrubText } from "./scrub.ts";

/** The member a plugin's code writes as. */
export const CODE_MEMBER = "plugin:";
export const memberOf = (plugin: string): Member => ({ id: `${CODE_MEMBER}${plugin}`, kind: "system", name: plugin });
/** The plugin a member is the code of; null: it is none. */
export const pluginOfMember = (m: Pick<Member, "id" | "kind">): string | null => (m.kind === "system" && m.id.startsWith(CODE_MEMBER) ? m.id.slice(CODE_MEMBER.length) || null : null);

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** How long a key `tell` is given may be. */
const MAX_KEY = 200;
const TOOL = /^[a-z0-9_]{1,40}$/;
const MAX_SETTINGS = 40;
const MAX_OPTIONS = 500;
/** How long the owner waits for a setting's options. */
export const OPTIONS_MS = 15_000;
/** How long the agent waits for how things stand (`PluginCode.situation`), and how much of it it reads. */
export const SITUATION_MS = 15_000;
export const MAX_SITUATION = 2000;

const text = (v: unknown, max: number): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

/** The module it names, inside its directory; null: it names none. A string: why that is no module of its. */
export function entryOf(manifest: Record<string, unknown>): string | null | { problem: string } {
  const at = manifest.daemon;
  if (at === undefined) return null;
  if (typeof at !== "string" || !at.trim()) return { problem: "`daemon` is not a path" };
  const p = normalize(at.trim());
  if (isAbsolute(p) || p.startsWith("..") || !/\.(m?[jt]s)$/.test(p)) return { problem: "`daemon` names no .ts or .js file inside the plugin" };
  return p;
}

const option = (v: unknown): SettingOption | null => {
  const o = (v ?? {}) as Record<string, unknown>;
  const value = typeof o.value === "string" ? o.value : undefined;
  if (value === undefined) return null;
  return { value, label: text(o.label, 120) ?? value, ...(o.default === true ? { default: true as const } : {}) };
};

/** What it says the owner sets, and then, as secrets, what else `mcp.json` asks for. One it says twice, or wrongly, is left out. */
export function settingsOf(manifest: Record<string, unknown>, needs: readonly string[]): PluginSetting[] {
  const out: PluginSetting[] = [];
  const said = Array.isArray(manifest.settings) ? manifest.settings.slice(0, MAX_SETTINGS) : [];
  for (const v of said) {
    const s = (v ?? {}) as Record<string, unknown>;
    const name = typeof s.name === "string" ? s.name : "";
    const kind = s.kind === "text" || s.kind === "secret" || s.kind === "choice" ? s.kind : null;
    if (!NAME.test(name) || !kind || out.some((x) => x.name === name)) continue;
    const options = kind !== "choice" ? undefined : s.options === "code" ? ("code" as const) : Array.isArray(s.options) ? s.options.slice(0, MAX_OPTIONS).flatMap((o) => option(o) ?? []) : undefined;
    if (kind === "choice" && options === undefined) continue;
    const [label, description] = [text(s.label, 80), text(s.description, 500)];
    out.push({ name, kind, ...(label ? { label } : {}), ...(description ? { description } : {}), ...(s.required === true ? { required: true as const } : {}), ...(options ? { options } : {}) });
  }
  for (const n of needs) if (!out.some((x) => x.name === n)) out.push({ name: n, kind: "secret", required: true });
  return out;
}

const KIND = /^[a-z0-9][a-z0-9_.:-]{0,59}$/;

/** The kinds a plugin says its code tells of (`plugin.json` `events`); one it says twice, or wrongly, is left out. */
export function eventsOf(manifest: Record<string, unknown>): PluginEventKind[] {
  const out: PluginEventKind[] = [];
  for (const v of Array.isArray(manifest.events) ? manifest.events.slice(0, 50) : []) {
    const e = (v ?? {}) as Record<string, unknown>;
    const kind = typeof e.kind === "string" ? e.kind : "";
    if (!KIND.test(kind) || out.some((x) => x.kind === kind)) continue;
    const description = typeof e.description === "string" && e.description.trim() ? e.description.trim().slice(0, 500) : undefined;
    const at = e.at === "starts" || e.at === "due" ? e.at : undefined;
    out.push({ kind, ...(description ? { description } : {}), ...(at ? { at } : {}) });
  }
  return out;
}

/** Every file of a directory, by path, and one hash of them all: of each path and its content. */
export async function filesOf(dir: string): Promise<{ hash: string; files: string[] }> {
  const files: { path: string; hash: string }[] = [];
  const walk = async (rel: string): Promise<void> => {
    for (const e of (await readdir(join(dir, rel))).sort()) {
      const at = rel ? `${rel}/${e}` : e;
      const s = await lstat(join(dir, at));
      if (s.isDirectory()) await walk(at);
      else if (s.isSymbolicLink()) files.push({ path: at, hash: `link:${relative(dir, join(dir, at))}` });
      else if (s.isFile()) files.push({ path: at, hash: createHash("sha256").update(await readFile(join(dir, at))).digest("hex") });
    }
  };
  await walk("");
  const all = createHash("sha256");
  for (const f of files) all.update(`${f.path}\0${f.hash}\n`);
  return { hash: all.digest("hex"), files: files.map((f) => f.path) };
}

/** The handle of the conversation a call came from. */
const whereOf = (stream: string): Where => Buffer.from(JSON.stringify({ s: stream })).toString("base64url") as Where;
const streamOf = (where: unknown): string | null => {
  try {
    const s = (JSON.parse(Buffer.from(String(where), "base64url").toString()) as { s?: unknown }).s;
    return typeof s === "string" && s ? s : null;
  } catch {
    return null;
  }
};

/** An input as the kit checks it: an object, with what is required and of the types said at its top. The tool sees nothing else wrong. */
function inputOf(schema: InputSchema) {
  const props = (schema.properties ?? {}) as Record<string, { type?: unknown }>;
  const required = Array.isArray(schema.required) ? schema.required.filter((x): x is string => typeof x === "string") : [];
  const closed = schema.additionalProperties === false;
  const typeOk = (t: unknown, v: unknown) =>
    typeof t !== "string" || (t === "integer" ? Number.isInteger(v) : t === "array" ? Array.isArray(v) : t === "object" ? !!v && typeof v === "object" && !Array.isArray(v) : t === "null" ? v === null : typeof v === t);
  return fromStandard<Record<string, unknown>>({
    "~standard": {
      validate(value: unknown) {
        if (!value || typeof value !== "object" || Array.isArray(value)) return { issues: [{ message: "expected an object" }] };
        const v = value as Record<string, unknown>;
        const issues = [
          ...required.filter((k) => v[k] === undefined).map((k) => ({ message: "required", path: [k] })),
          ...Object.entries(v).flatMap(([k, x]) => (props[k] ? (x === undefined || typeOk(props[k]!.type, x) ? [] : [{ message: `expected ${String(props[k]!.type)}`, path: [k] }]) : closed ? [{ message: "unknown field", path: [k] }] : [])),
        ];
        return issues.length ? { issues } : { value: v };
      },
      jsonSchema: { input: () => ({ ...schema, type: "object" }) },
    },
  });
}

const errorText = (e: unknown) => scrubText(e instanceof Error ? e.message : String(e));

/** The kit's tool of one of the code's. */
export function toolOf(prefix: string, t: PluginTool): Tool<TurnScope> {
  if (!TOOL.test(String(t?.name))) throw new Error(`a tool is called ${JSON.stringify(t?.name)}: lowercase letters, digits and _ only`);
  if (t.effect !== "read" && t.effect !== "write") throw new Error(`${t.name}: effect is read or write`);
  return check<TurnScope>({
    name: `${prefix}-${t.name}`,
    description: String(t.description ?? ""),
    input: inputOf(t.input ?? { type: "object" }),
    effect: t.effect,
    external: true,
    run: async (input, c) => {
      let r: ToolOutcome;
      try {
        r = await t.run(input as Record<string, unknown>, { where: whereOf(c.scope.stream ?? ""), signal: c.signal, ...(c.scope.mount === undefined ? {} : { project: c.scope.mount }) });
      } catch (e) {
        return fail("internal", errorText(e));
      }
      if (r?.ok === true) return ok(r.data ?? null, String(r.text ?? ""));
      return fail("unavailable", String(r?.error ?? "it failed"), r?.retry ? { retry: "later" } : { retry: "never" });
    },
  });
}

/** What `tell` was given, checked: a plugin's code is not typed. */
function tellOptions(o: TellOptions | undefined): TellOptions {
  if (o === undefined || o === null) return {};
  if (typeof o !== "object") throw new Error("tell's options are an object");
  const { wake, key, project } = o;
  if (wake !== undefined && wake !== "now" && wake !== "auto" && wake !== "later") throw new Error(`wake is now, auto or later, not ${JSON.stringify(wake)}`);
  if (key !== undefined && (typeof key !== "string" || !key || key.length > MAX_KEY)) throw new Error(`a key is a string of 1 to ${MAX_KEY} characters`);
  if (project !== undefined && (typeof project !== "string" || !project)) throw new Error("a project is what a call was given as one");
  return { ...(wake === undefined ? {} : { wake }), ...(key === undefined ? {} : { key }), ...(project === undefined ? {} : { project }) };
}

/** What it keeps, in the agent's kv. */
const storeOf = (kv: KeyValue) => ({
  get: (k: string) => kv.get(k),
  put: (k: string, v: unknown) => kv.put(k, v),
  delete: (k: string) => kv.put(k, undefined),
  keys: async () => (await kv.list("")).map((e) => e.key),
});

export interface CodeSpec {
  /** The plugin's name. */
  name: string;
  /** The module, in the copy its hash names. */
  module: string;
  values: Readonly<Record<string, string>>;
  dir: string;
  ask: AskMode;
  /** Where a call without a conversation of its own is answered. */
  chat: string;
  /** What it tells of goes to the agent's rules (\`rules.ts\`); absent: the agent has none. */
  emit?(event: unknown): Promise<void>;
  log(line: string): void;
}

/** The code, once it is set up in the agent: for what the owner's page asks of it. */
export interface LoadedCode {
  options(setting: string, values: Readonly<Record<string, string>>, signal: AbortSignal): Promise<SettingOptions>;
  /** How things stand, as its code says (`PluginCode.situation`); null: it says nothing, or has nothing to say. Throws when it failed. */
  situation(signal: AbortSignal): Promise<string | null>;
}

/**
 * The plugin with its code: the code is set up with the rest. When it throws,
 * the agent has the rest and `failed` says why. `loaded` hears of it, set up.
 */
export function withCode(base: AgentPlugin, o: CodeSpec, hooks: { loaded(code: LoadedCode | null): void; failed(why: string): void }): AgentPlugin {
  const prefix = o.name.replaceAll(".", "-");
  return {
    ...base,
    async setup(ctx) {
      const parts: PluginParts = await base.setup(ctx);
      let made: PluginCode;
      const stop = new AbortController();
      ctx.signal.addEventListener("abort", () => stop.abort(), { once: true });
      const api: PluginApi = {
        api: "1.3",
        agent: ctx.agent,
        values: { ...o.values },
        dir: o.dir,
        store: storeOf(ctx.kv("code")),
        log: (line) => o.log(`plugin ${o.name}: ${String(line)}`),
        signal: stop.signal,
        owner: whereOf(o.chat),
        async emit(event) {
          if (stop.signal.aborted) throw new Error("the agent stopped");
          if (!o.emit) throw new Error("this agent has no rules to tell");
          await o.emit(event);
        },
        async tell(where, said, options) {
          if (stop.signal.aborted) throw new Error("the agent stopped");
          const { wake, key, project } = tellOptions(options);
          const stream = streamOf(where) ?? o.chat;
          if (!(await ctx.inbox.stream(stream))) throw new Error("that conversation is not there");
          const text = project === undefined ? String(said) : reminderText(String(said), project, ctx.mounts?.name(project));
          // An event: for the agent, not said to anyone, nor sent to a messenger. Told now, `agent.ts` has it wait for the agent as a message would; else it says how it wakes.
          await postAs(ctx.inbox, stream, memberOf(o.name), { text, ...(project === undefined ? {} : { data: { mount: project } }) }, key === undefined ? undefined : `${CODE_MEMBER}${o.name}:${key}`, {
            kind: "event",
            ...(wake === "auto" ? { wake: "auto" as const } : wake === "later" ? { wake: "never" as const } : {}),
          });
        },
      };
      try {
        const mod = (await import(pathToFileURL(o.module).href)) as { default?: unknown };
        if (typeof mod.default !== "function") throw new Error("its module has no default export that is a function");
        made = (await (mod.default as (api: PluginApi) => PluginCode | Promise<PluginCode>)(api)) ?? { tools: [] };
      } catch (e) {
        hooks.failed(errorText(e));
        hooks.loaded(null);
        return parts;
      }
      let tools: Tool<TurnScope>[];
      try {
        tools = (Array.isArray(made.tools) ? made.tools : []).map((t) => toolOf(prefix, t));
      } catch (e) {
        hooks.failed(errorText(e));
        hooks.loaded(null);
        await Promise.resolve(made.close?.()).catch(() => undefined);
        return parts;
      }
      const ours = new Set(tools.map((t) => t.name));
      const asking = o.ask === "never" ? [] : [holdWhen<TurnScope>({ match: (t) => ours.has(t.name) && (o.ask === "always" || t.effect !== "read"), reason: `the owner asks before a call of ${o.name}`, apply: "on_answer" })];
      hooks.loaded({
        async options(setting, values, signal) {
          if (typeof made.options !== "function") return { problem: "not_found" };
          const until = AbortSignal.any([signal, stop.signal, AbortSignal.timeout(OPTIONS_MS)]);
          try {
            const list = await made.options(setting, values, until);
            return { options: (Array.isArray(list) ? list : []).slice(0, MAX_OPTIONS).flatMap((x) => option(x) ?? []) };
          } catch (e) {
            return { problem: "failed", detail: errorText(e).slice(0, 600) };
          }
        },
        async situation(signal) {
          if (typeof made.situation !== "function") return null;
          const said = await made.situation(AbortSignal.any([signal, stop.signal, AbortSignal.timeout(SITUATION_MS)]));
          return typeof said === "string" && said.trim() ? said.trim().slice(0, MAX_SITUATION) : null;
        },
      });
      return {
        ...parts,
        tools: [...(parts.tools ?? []), ...tools],
        toolPolicies: [...(parts.toolPolicies ?? []), ...asking],
        async close() {
          stop.abort();
          hooks.loaded(null);
          await Promise.resolve(made.close?.()).catch((e) => o.log(`plugin ${o.name}: ${errorText(e)}`));
          await parts.close?.();
        },
      };
    },
  };
}
