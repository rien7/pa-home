// The MCP servers the owner gave an agent. Each is a plugin of the kit's, as
// each hangs on projects of its own (`mounts.ts`); the app has them as the
// parts of one (`mcp`). The kit serves their tools itself, so what asks before
// a call, the journal and the grants hold for them as for the agent's own
// tools. The workers have them too, over the same connections, wherever they
// hang.
//
// What a server is given to know (its environment, its headers, sign-ins) is
// sealed, and never sent to the app; the rest is plain in the agent's data.
// The kit takes its servers when an agent is assembled, so a change starts the
// agent again. A new or changed server is tried first, on the side: its tools
// are then known, and the agent is not held up by one that is slow to start.
// One that never answered is left out until it is tried again and does.
//
// On a project a server may have values of its own (`mounts.ts`): there it is
// started with those over the others, and is a connection apart. It is tried
// with all it has where it hangs, until one does; first with what it has
// everywhere, or with what a project was just given.

import { type Agent, type AgentPlugin, type KeyValue, type PartRef, type PartStatus, prefixKv, type SecretStore, type ToolSet } from "@rien7/agent/kit";
import { connectMcp, type McpPool, mcpPlugin } from "@rien7/agent/kit/external";
import { type AskMode, type HungOn, type PartView, type PluginSpec, type PluginState, type PluginView, PROJECT_FIELD } from "../../protocol/src/index.ts";
import { expand } from "./home.ts";
import { Refused } from "./refused.ts";
import { canonical, type SignIns } from "./sign-ins.ts";

/** What the app knows these by, as one plugin. */
export const PLUGIN = "mcp";
/** What the kit knows one by. No installed plugin can have such a name. */
export const pluginOf = (server: string) => `${PLUGIN}:${server}`;
/** How long a server may take to answer the first time (a command may be downloaded first). */
const TRY_MS = 45_000;
/** How much of what a command said last is kept, to tell why it failed. */
const SAID = 600;

interface Kept {
  name: string;
  at: string;
  /** Names of the values, sealed apart. */
  values: string[];
  ask: AskMode;
  on: boolean;
  client?: string;
  /** Wherever it hangs, unless it was said otherwise there. */
  private?: true;
  /** It was tried as it is now, and may start with the agent. */
  known?: true;
  /** What it said of itself then (its instructions). */
  about?: string;
  /** It did not start when it was tried (`why`; absent: it did not answer in time): the agent goes without it. */
  out?: { at: number; why?: string };
}
/** A server as another agent may have it: `values` are only names. */
export type PluginShape = Pick<Kept, "name" | "at" | "values" | "ask" | "on" | "client" | "private">;
interface Sealed {
  values: Record<string, string>;
  clientSecret?: string;
}

export interface PluginsOptions {
  kv: KeyValue;
  secrets: SecretStore;
  signIns: SignIns;
  pool: McpPool;
  /** Whether a plugin of the agent's has tools that could be called as this server's. */
  clash(name: string): boolean;
  /** The projects one hangs on, and whether the agent can work in any of those that are not put away. */
  hangsOn(name: string): { mounts: HungOn[]; used: boolean };
  /** It is there newly, or no more: it hangs where it does by default. */
  unhang(name: string): void;
  /** Its values of its own on a project; null: they are lost. */
  own(name: string, project: string): Record<string, string> | null | undefined;
  loseOwn(name: string): void;
  /** Whether it is private where nothing else was said. */
  declare(name: string, hidden: boolean): void;
  onChange(): void;
  /** Start the agent again, to have the servers as they are now. */
  reload(): void;
  log(line: string): void;
  now?: () => number;
  tryMs?: number;
}

export interface Plugins {
  /** The kit's plugins with the servers as they are now, for one assembly of the agent. */
  plugins(): { name: string; plugin: AgentPlugin }[];
  attach(kit: Agent): void;
  view(agent: string, live: boolean): PluginView[];
  /** The same as the parts of a plugin. */
  parts(agent: string, live: boolean): PartView[];
  /** What the kit calls a part of that. */
  ref(part: string): PartRef;
  add(spec: PluginSpec): Promise<void>;
  update(spec: PluginSpec): Promise<void>;
  set(name: string, to: { ask?: AskMode; on?: boolean }): Promise<void>;
  remove(name: string): Promise<void>;
  retry(name: string): Promise<void>;
  /** Refuses values of its own that it cannot take. */
  checkOwn(name: string, values: readonly { name: string; value?: string }[]): void;
  /** It has other values of its own on that project: one that did not start may with them. */
  ownChanged(name: string, project: string): void;
  /** Begins a sign-in: the page to open, and what names it. */
  login(name: string, redirectUrl: string): Promise<{ url: string; state: string }>;
  /** Where the browser was sent back to. */
  finish(name: string, given: string): Promise<void>;
  logout(name: string): Promise<void>;
  /** The servers, for another agent to have. */
  shapes(): PluginShape[];
  /** Another's, in one that has none and is not started: each is tried once it is. */
  begin(all: readonly PluginShape[]): Promise<void>;
  close(): void;
}

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isUrl = (at: string) => /^https?:\/\//i.test(at);
const SERVER = "server:";
const partOf = (name: string) => ({ plugin: pluginOf(name), id: `${SERVER}${name}` });

/** A header is refused where it is given: sent, it fails with nothing that says why. */
const oneLine = (name: string, value: string) => {
  if (/[\r\n]/.test(value)) throw new Refused("invalid", `values: ${name}: a header is one line`, "values");
};

/** Whether a server that was at one place is another's at the other: what was kept for it is not for that. */
const elsewhere = (was: string, at: string) => isUrl(was) && (!isUrl(at) || new URL(was).origin !== new URL(at).origin);

/** A command line as its words: quotes and backslashes as in a shell, `~/` at a word's start, and nothing else of one. */
export function commandWords(line: string): string[] {
  const words: string[] = [];
  let word: string | null = null;
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote) {
      if (c === quote) quote = "";
      else if (c === "\\" && quote === '"' && /["\\]/.test(line[i + 1] ?? "")) word += line[++i]!;
      else word += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      word ??= "";
    } else if (c === "\\" && i + 1 < line.length) word = (word ?? "") + line[++i]!;
    else if (/\s/.test(c)) {
      if (word !== null) words.push(word);
      word = null;
    } else word = c === "~" && word === null && /^(\/|\s|$)/.test(line.slice(i + 1, i + 2)) ? expand("~") : (word ?? "") + c;
  }
  if (quote) throw new Refused("invalid", "at: a quote is not closed", "at");
  if (word !== null) words.push(word);
  return words;
}

/** The kit's plugin with its server's tools under a domain of the server's name, with what it says of itself. */
function named(s: Pick<Kept, "name" | "about">, p: AgentPlugin): AgentPlugin {
  return {
    ...p,
    async setup(ctx) {
      const parts = await p.setup(ctx);
      // In place: its exposure is read anew each time.
      for (const set of (parts.tools ?? []) as ToolSet[]) set.domain = { name: s.name, ...(s.about ? { about: s.about } : {}) };
      return parts;
    },
  };
}

/** The tools of a server that the kit leaves out, for a field of theirs is called as the one for the project. It says which only in words. */
export function unusableOf(p: PartStatus): { unusable?: string[] } {
  if (p.reason !== "field_clash") return {};
  const [, names = ""] = (p.message ?? "").match(new RegExp(`a field named ${PROJECT_FIELD}, [^:]*: ([^;]+)`)) ?? [];
  return { unusable: names.split(", ").filter(Boolean) };
}

export async function createPlugins(o: PluginsOptions): Promise<Plugins> {
  const now = o.now ?? Date.now;
  const { pool, signIns } = o;
  const { credentials } = signIns;
  const cache = prefixKv(o.kv, "tools/");
  let servers: Kept[] = ((await o.kv.get("servers")) as Kept[] | undefined) ?? [];
  let kit: Agent | null = null;
  let closed = false;
  /** Being tried on the side; the token tells a try from a later one of the same server. */
  const trying = new Map<string, object>();
  const said = new Map<string, string>();
  /** Those the agent was last assembled with. */
  let assembled = new Set<string>();
  /** The sealed values, opened: null when they cannot be. */
  const opened = new Map<string, Sealed | null>();

  const keep = async (next: Kept[]) => {
    servers = next;
    await o.kv.put("servers", next);
  };
  const patch = (name: string, to: Partial<Kept>) => keep(servers.map((s) => (s.name === name ? { ...s, ...to } : s)));
  const find = (name: string): Kept => {
    const s = servers.find((x) => x.name === name);
    if (!s) throw new Refused("not_found", `no server ${name}`);
    return s;
  };
  const readSignIns = () => signIns.know(servers.flatMap((s) => (isUrl(s.at) ? [s.at] : [])));
  const loggedIn = (s: Kept) => isUrl(s.at) && signIns.has(s.at);

  for (const s of servers) opened.set(s.name, s.values.length || s.client ? (((await o.secrets.get(`mcp/${s.name}`).catch(() => undefined)) as Sealed | undefined) ?? null) : { values: {} });
  await readSignIns();
  for (const s of servers) o.declare(s.name, !!s.private);

  const missing = (s: Kept): string[] => {
    const have = opened.get(s.name);
    return have ? s.values.filter((n) => have.values[n] === undefined) : s.values;
  };
  /** `own`: what goes over its values. */
  const kitSpec = (s: Kept, own: Record<string, string> = {}) => {
    const { values: all = {}, clientSecret } = opened.get(s.name) ?? {};
    // A header is the same one however it is written.
    const said = new Set(Object.keys(own).map((n) => n.toLowerCase()));
    const values = isUrl(s.at) ? { ...Object.fromEntries(Object.entries(all).filter(([n]) => !said.has(n.toLowerCase()))), ...own } : { ...all, ...own };
    if (isUrl(s.at)) return { name: s.name, url: s.at, headers: values, ...(s.client ? { oauth: { clientId: s.client, ...(clientSecret ? { clientSecret } : {}) } } : {}) };
    const [command = "", ...args] = commandWords(s.at);
    return { name: s.name, command, args, env: values };
  };

  /** All it has of its own on projects. */
  const owns = (name: string) => o.hangsOn(name).mounts.flatMap((m): Record<string, string>[] => {
      const own = m.own && o.own(name, m.project);
      return own ? [own] : [];
    });
  /** Without the values it was given: a command may print its environment. */
  const masked = (name: string, t: string) => {
    let out = t;
    for (const v of [opened.get(name)?.values ?? {}, ...owns(name)].flatMap((x) => Object.values(x))) if (v.length >= 4) out = out.replaceAll(v, "•••");
    return out;
  };
  const heard = (name: string, t: string) => void said.set(name, ((said.get(name) ?? "") + t).slice(-SAID * 2));
  const detailOf = (name: string, why: string | undefined) => {
    const last = said.get(name)?.trim().split("\n").slice(-6).join("\n");
    return masked(name, [why, last].filter(Boolean).join("\n")).slice(0, SAID) || undefined;
  };

  /** What it is tried with, one after another: all it has where it hangs. First what it has on `first`, then what it has everywhere. */
  const triesOf = (name: string, first?: string) => {
    const rank = (x: { project: string; own?: Record<string, string> | null }) => (x.project === first ? 0 : x.own ? 2 : 1);
    const all = o.hangsOn(name).mounts.map((m) => ({ project: m.project, own: o.own(name, m.project) })).filter((x) => x.own !== null).sort((a, b) => rank(a) - rank(b));
    const each = [...new Map(all.map((x) => [JSON.stringify(x.own ?? {}), x.own ?? undefined])).values()];
    return each.length ? each : [undefined];
  };

  /** Connects on the side until it did once, so that its tools are known; then the agent starts again with it, or without. `first`: the project whose values come first. */
  const attempt = async (name: string, first?: string) => {
    const mine = {};
    trying.set(name, mine);
    said.delete(name);
    o.onChange();
    const current = () => trying.get(name) === mine && !closed && servers.some((s) => s.name === name);
    /** What is told of is the first that did not do. */
    let failed: Kept["out"];
    let out: Kept["out"];
    let about: string | undefined;
    for (const own of triesOf(name, first)) {
      const told = !failed;
      let login = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      out = undefined;
      const connecting = connectMcp(kitSpec(find(name), own), {
        prefix: name,
        cache,
        credentials,
        onStderr: (t) => told && trying.get(name) === mine && heard(name, t),
        onEvent: (e) => {
          if (e.kind === "needs_auth") login = true;
        },
      });
      const late = new Promise<"late">((r) => (timer = setTimeout(() => r("late"), o.tryMs ?? TRY_MS)));
      try {
        const got = await Promise.race([connecting, late]);
        if (got === "late") {
          out = { at: now() };
          // It may still answer: then it is taken after all.
          void connecting.then(
            async (c) => {
              await c.close().catch(() => undefined);
              if (!current() || !servers.find((s) => s.name === name)?.out) return;
              await patch(name, { out: undefined, known: true, about: c.instructions });
              o.reload();
            },
            () => undefined,
          );
        } else {
          about = got.instructions;
          await got.close().catch(() => undefined);
        }
      } catch (e) {
        if (!login) out = { at: now(), why: text(e) };
      } finally {
        clearTimeout(timer);
      }
      if (!current()) return;
      // One that is slow is so with any.
      if (out?.why === undefined) break;
      failed ??= out;
      out = failed;
    }
    if (!out && failed) said.delete(name);
    if (out) o.log(`mcp ${name}: ${out.why === undefined ? "did not answer" : `did not start (${masked(name, out.why)})`}`);
    const had = assembled.has(name);
    await patch(name, { out, known: out ? undefined : true, ...(out ? {} : { about }) });
    if (!out || out.why !== undefined) trying.delete(name);
    // One the agent does not have, and still cannot, changes nothing for it.
    if (!out || had) o.reload();
    o.onChange();
  };

  const clean = (given: PluginSpec, was: Kept | undefined): { kept: Kept; sealed: Sealed } => {
    const bad = (field: "name" | "at" | "values", why: string): never => {
      throw new Refused("invalid", `${field}: ${why}`, field);
    };
    const name = String(given?.name ?? "").trim();
    if (!/^[a-z][a-z0-9-]{0,23}$/.test(name)) bad("name", "lowercase letters, digits and hyphens, from a letter");
    const at = String(given.at ?? "").trim();
    if (!at) bad("at", "empty");
    if (isUrl(at)) {
      try {
        new URL(at);
      } catch {
        bad("at", "not a URL");
      }
    } else if (!commandWords(at).length) bad("at", "empty");
    if (!["never", "writes", "always"].includes(given.ask)) bad("name", "ask");
    const before = (was && opened.get(was.name)) ?? { values: {} };
    const values: Record<string, string> = {};
    for (const v of given.values ?? []) {
      const n = String(v.name ?? "").trim();
      const value = v.value ?? before.values[n];
      if (!n && !v.value) continue;
      if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(n) || n in values) bad("values", "a name that cannot be one, or twice");
      if (value === undefined || (v.value === undefined && was && elsewhere(was.at, at))) bad("values", `${n}: no value`);
      if (isUrl(at)) oneLine(n, value!);
      values[n] = value!;
    }
    const client = String(given.client?.id ?? "").trim();
    const clientSecret = given.client?.secret || (client && client === was?.client ? before.clientSecret : undefined);
    return {
      kept: { name, at, values: Object.keys(values), ask: given.ask, on: was?.on ?? true, ...(client && isUrl(at) ? { client } : {}), ...(given.private ? { private: true } : {}) },
      sealed: { values, ...(clientSecret ? { clientSecret } : {}) },
    };
  };
  const seal = async (name: string, sealed: Sealed | undefined) => {
    await o.secrets.set(`mcp/${name}`, sealed && (Object.keys(sealed.values).length || sealed.clientSecret) ? sealed : undefined);
    if (sealed) opened.set(name, sealed);
    else opened.delete(name);
  };
  /** Its sign-in goes with it, unless another of the agent's servers is at the same place. */
  const forgetLogin = async (s: Kept) => {
    signIns.drop(partOf(s.name));
    if (isUrl(s.at) && !servers.some((x) => x.name !== s.name && isUrl(x.at) && canonical(x.at) === canonical(s.at))) await credentials.delete(canonical(s.at));
  };

  const tryIt = (name: string, first?: string) => void attempt(name, first).catch((e) => o.log(`mcp ${name}: ${text(e)}`));

  /** How each stands. One that hangs on nothing the agent can work in has no part. */
  const parts = () => {
    const mine = new Set(servers.map((s) => pluginOf(s.name)));
    return (kit?.plugins() ?? []).flatMap((p) => (mine.has(p.plugin) ? p.parts : []));
  };

  /** The one with what it has everywhere; where every project gives it its own, one of those, that is ready if any is. */
  const mainOf = (all: readonly PartStatus[], name: string) => {
    const its = all.filter((p) => p.name === name);
    return its.find((p) => p.id === partOf(name).id) ?? its.find((p) => p.state === "ready") ?? its[0];
  };
  const howIs = (s: Kept, p: PartStatus) => {
    const state: PluginState = p.state === "needs_approval" || p.state === "unsupported" ? "failed" : p.state;
    const detail = state === "failed" ? detailOf(s.name, p.message) : p.message;
    return { state, ...(detail ? { detail } : {}) };
  };

  const view = (agent: string, live: boolean): PluginView[] => {
    const all = parts();
    return servers.map((s): PluginView => {
      const p = mainOf(all, s.name);
      const lost = missing(s);
      const { mounts: on, used } = o.hangsOn(s.name);
      const stands = live && s.on && s.known && !lost.length && !trying.has(s.name);
      const mounts = on.map((m) => {
        const its = stands && m.own && !m.own.lost ? all.find((p) => p.name === s.name && p.mounts?.includes(m.project)) : undefined;
        return m.own && its ? { ...m, own: { ...m.own, ...howIs(s, its) } } : m;
      });
      const base = { agent, name: s.name, kind: isUrl(s.at) ? ("url" as const) : ("command" as const), at: s.at, values: s.values, ask: s.ask, on: s.on, mounts, ...(s.private ? { private: s.private } : {}), ...(s.client ? { client: s.client } : {}) };
      const login = p?.loginable || loggedIn(s) ? { login: loggedIn(s) ? ("done" as const) : ("none" as const) } : {};
      const is = (state: PluginState, more: Partial<PluginView> = {}): PluginView => ({ ...base, ...login, ...signIns.view(partOf(s.name)), state, ...more });
      if (!s.on) return is("off");
      if (lost.length) return is("needs_setup", { missing: lost });
      if (s.out) {
        const detail = detailOf(s.name, s.out.why);
        return is("failed", { since: s.out.at, ...(s.out.why === undefined ? { late: true } : {}), ...(detail ? { detail } : {}) });
      }
      if (trying.has(s.name)) return is("starting");
      if (!live) return is("stopped");
      // Not in this run of the agent yet: it is being started with it. Or it is not connected to, as it hangs nowhere.
      if (!p) return is(used ? "starting" : "idle");
      const { state, detail } = howIs(s, p);
      return is(state, { since: p.since, ...(detail ? { detail } : {}), ...(p.tools === undefined ? {} : { tools: p.tools }), ...(p.retryAt ? { retryAt: p.retryAt } : {}), ...unusableOf(p) });
    });
  };

  return {
    view,
    parts(agent, live) {
      const can = new Map(parts().map((p) => [p.id, p]));
      return view(agent, live).map(({ name, state, since, detail, late, missing, tools, unusable, retryAt, login, signIn }): PartView => {
        const { fetchable } = can.get(partOf(name).id) ?? {};
        return { agent, plugin: PLUGIN, id: partOf(name).id, kind: "mcp", name, state, ...(since ? { since } : {}), ...(detail ? { detail } : {}), ...(late ? { late } : {}), ...(missing ? { missing } : {}), ...(tools === undefined ? {} : { tools }), ...(unusable ? { unusable } : {}), ...(retryAt ? { retryAt } : {}), ...(login ? { login } : {}), ...(signIn ? { signIn } : {}), ...(fetchable && live ? { fetchable } : {}) };
      });
    },
    ref: (part) => partOf(part.slice(SERVER.length)),
    plugins() {
      const use = servers.filter((s) => s.on && s.known && !missing(s).length);
      assembled = new Set(use.map((s) => s.name));
      return use.map((s) => ({
        name: s.name,
        plugin: named(s, mcpPlugin(pluginOf(s.name), [kitSpec(s)], {
          cache,
          pool,
          credentials,
          login: { clientName: "pa-home" },
          onStderr: heard,
          mountSpec(_, project) {
            const own = o.own(s.name, project);
            return own ? kitSpec(s, own) : undefined;
          },
          // Found by domain, however few there are: no session carries them.
          policy: { allServers: { ask: s.ask, exposure: "discover" } },
        })),
      }));
    },
    attach(k) {
      kit = k;
      // Cut off while it was being tried: again.
      for (const s of servers) if (s.on && !s.known && !s.out && !missing(s).length) tryIt(s.name);
    },
    async add(given) {
      const { kept, sealed } = clean(given, undefined);
      if (servers.some((s) => s.name === kept.name)) throw new Refused("taken", `there is a server ${kept.name}`, "name");
      if (o.clash(kept.name)) throw new Refused("taken", `there is a plugin whose tools begin as ${kept.name}'s`, "name");
      await seal(kept.name, sealed);
      o.unhang(kept.name);
      o.declare(kept.name, !!kept.private);
      await keep([...servers, kept]);
      tryIt(kept.name);
    },
    async update(given) {
      const was = find(String(given?.name ?? "").trim());
      const { kept, sealed } = clean(given, was);
      if (was.at !== kept.at) await forgetLogin(was);
      if (elsewhere(was.at, kept.at)) o.loseOwn(kept.name);
      await seal(kept.name, sealed);
      await keep(servers.map((s) => (s.name === kept.name ? kept : s)));
      o.declare(kept.name, !!kept.private);
      await readSignIns();
      tryIt(kept.name);
    },
    async set(name, to) {
      const s = find(name);
      if (to.ask !== undefined && !["never", "writes", "always"].includes(to.ask)) throw new Refused("invalid", "ask");
      await patch(name, { ...(to.ask ? { ask: to.ask } : {}), ...(to.on === undefined ? {} : { on: to.on === true }) });
      if (to.on && !s.known) return tryIt(name);
      o.reload();
      o.onChange();
    },
    async remove(name) {
      const s = find(name);
      trying.delete(name);
      await forgetLogin(s);
      await keep(servers.filter((x) => x.name !== name));
      await seal(name, undefined);
      o.declare(name, false);
      o.unhang(name);
      said.delete(name);
      o.reload();
      o.onChange();
    },
    async retry(name) {
      const s = find(name);
      if (s.out) await patch(name, { out: undefined });
      if (!s.known || !assembled.has(name)) return tryIt(name);
      said.delete(name);
      // How it went is its state's to say. One that hangs nowhere is not connected to.
      for (const p of parts()) if (p.name === name) void kit?.reconnect({ plugin: pluginOf(name), id: p.id }).then(o.onChange, o.onChange);
    },
    checkOwn(name, values) {
      if (isUrl(find(name).at)) for (const v of values) if (v.value !== undefined) oneLine(v.name, v.value);
    },
    ownChanged(name, project) {
      const s = servers.find((x) => x.name === name);
      if (s?.on && s.out && !missing(s).length) tryIt(name, project);
    },
    async login(name, redirectUrl) {
      find(name);
      // Any of them: who is signed in is so for the address.
      const p = parts().find((p) => p.name === name && p.loginable);
      if (!kit || !p) throw new Refused("not_running", `${name} cannot be signed in to now`);
      return signIns.begin(kit, partOf(name), redirectUrl, { plugin: pluginOf(name), id: p.id });
    },
    finish: (name, given) => signIns.finish(kit, partOf(name), given),
    async logout(name) {
      const s = find(name);
      signIns.drop(partOf(name));
      const p = parts().find((p) => p.name === name && p.loginable);
      if (kit && p) await kit.logout({ plugin: pluginOf(name), id: p.id });
      else await credentials.delete(canonical(s.at));
      o.onChange();
    },
    shapes: () => servers.map(({ name, at, values, ask, on, client, private: hidden }) => ({ name, at, values, ask, on, ...(client ? { client } : {}), ...(hidden ? { private: hidden } : {}) })),
    async begin(all) {
      for (const s of all) o.declare(s.name, !!s.private);
      await keep(all.map((s) => ({ ...s })));
    },
    close() {
      closed = true;
      trying.clear();
    },
  };
}
