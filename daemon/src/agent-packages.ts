// The installed plugins one agent has (`packages.ts`), each on its own terms:
// its values, when it is asked about, the directory it may keep things in. The
// kit loads them when the agent is assembled, so a change starts the agent
// again. Its workers have them too.
//
// A plugin's server is given the values the owner entered for this agent and
// nothing else of the daemon's; those are sealed, as the hand-given servers'.
// On a project a plugin may have some of its own (`mounts.ts`): there its
// servers are started with those over the others, each a part apart.
// Its code (`plugin-code.ts`), once approved, the lead has, and its
// workers not. What is no secret of the values is shown to the owner.

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { type Agent, type AgentPlugin, type KeyValue, type PartRef, type PartStatus, prefixKv, type SecretStore, TrustError } from "@rien7/agent/kit";
import { type LoadedPlugin, loadPlugin, type McpPool } from "@rien7/agent/kit/external";
import type { AskMode, Command, PackageUse, PartView, SettingOptions, TrustView, HungOn } from "../../protocol/src/index.ts";
import type { Packages } from "./packages.ts";
import { type LoadedCode, withCode } from "./plugin-code.ts";
import { unusableOf } from "./plugins.ts";
import { Refused } from "./refused.ts";
import { scrubText } from "./scrub.ts";
import { canonical, type SignIns } from "./sign-ins.ts";

/** How long the agent's start waits for a plugin's servers that were never reached before. */
const START_MS = 10_000;
/** How much of what a server said last is kept, to tell why it failed. */
const SAID = 600;

interface Kept {
  name: string;
  on: boolean;
  ask: AskMode;
  /** Names of the values, sealed apart. */
  values: string[];
}
/** A plugin as another agent may have it: `values` are only names. */
export type PackageShape = Kept;

export interface AgentPackagesOptions {
  kv: KeyValue;
  secrets: SecretStore;
  signIns: SignIns;
  pool: McpPool;
  installed: Pick<Packages, "dir" | "trust" | "code" | "list">;
  /** The owner's conversation with it: what a plugin's code tells of no other one goes there. */
  chat: string;
  /** What a plugin's code tells of, for the agent's rules. */
  emit?(plugin: string, event: unknown): Promise<void>;
  /** Where each may keep what is its own. */
  dir: string;
  /** Whether the tools of something else the agent has would get the names of this one's. */
  clash(name: string): boolean;
  /** Addresses of the agent's other servers: a sign-in to one stays. */
  others(): string[];
  /** The projects one hangs on, by id. */
  hangsOn(name: string): HungOn[];
  /** It has it newly, or no more: it hangs where it does by default. */
  unhang(name: string): void;
  /** Its values of its own on a project; null: they are lost. */
  own(name: string, project: string): Record<string, string> | null | undefined;
  onChange(): void;
  /** Start the agent again, to have the plugins as they are now. */
  reload(): void;
  log(line: string): void;
  startMs?: number;
}

/** A server of a plugin; `project`: the one that is for that project alone, with its values. */
export interface ServerAt {
  name: string;
  project?: string;
}

export interface AgentPackages {
  /** The kit's plugins as they are now, for one assembly: of the agent, and of its workers. */
  plugins(): Promise<{ own: AgentPlugin[]; workers: AgentPlugin[] }>;
  attach(kit: Agent): void;
  uses(agent: string): PackageUse[];
  parts(agent: string, live: boolean): PartView[];
  has(name: string): boolean;
  set(name: string, to: Pick<Extract<Command, { kind: "package_set" }>, "on" | "ask" | "values">): Promise<void>;
  /** It is no longer installed: its values and sign-ins go. */
  drop(name: string): Promise<void>;
  /** What its code lists for a setting, as it runs in the agent now. */
  /** `over`: what the owner picked and has not saved yet, of the settings that are not secrets. */
  options(name: string, setting: string, signal: AbortSignal, over?: Readonly<Record<string, string>>): Promise<SettingOptions>;
  /** How things stand, as the code of each plugin running now says (`PluginCode.situation`), of those `which` picks; one that fails says nothing. */
  situation(which: (name: string) => boolean, signal: AbortSignal): Promise<{ plugin: string; text: string }[]>;
  retry(name: string, server: ServerAt): Promise<void>;
  login(name: string, server: ServerAt, redirectUrl: string): Promise<{ url: string; state: string }>;
  finish(name: string, server: ServerAt, given: string): Promise<void>;
  logout(name: string, server: ServerAt): Promise<void>;
  subject(name: string, server: ServerAt): Promise<TrustView>;
  trust(name: string, server: ServerAt, approval: { hash: string; by: string }): Promise<void>;
  untrust(name: string, server: ServerAt): Promise<void>;
  shapes(): PackageShape[];
  begin(all: readonly PackageShape[]): Promise<void>;
  close(): void;
}

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** As the kit names a server, and the one that is for a project alone. */
const idOf = (s: ServerAt) => `server:${s.name}${s.project ? `@${s.project}` : ""}`;
const partOf = (name: string, server: ServerAt): PartRef => ({ plugin: name, id: idOf(server) });
const MODES: AskMode[] = ["never", "writes", "always"];

/** Whether tools named `<a>-…` and `<b>-…` could be the same. */
export const wouldClash = (a: string, b: string): boolean => {
  const [x, y] = [a, b].map((n) => `${n.replaceAll(".", "-")}-`) as [string, string];
  return x.startsWith(y) || y.startsWith(x);
};

export async function createAgentPackages(o: AgentPackagesOptions): Promise<AgentPackages> {
  const cache = prefixKv(o.kv, "tools/");
  let list: Kept[] = ((await o.kv.get("used")) as Kept[] | undefined) ?? [];
  let kit: Agent | null = null;
  let closed = false;
  /** The sealed values, opened. */
  const opened = new Map<string, Record<string, string>>();
  for (const u of list) opened.set(u.name, u.values.length ? (((await o.secrets.get(`package/${u.name}`).catch(() => undefined)) as Record<string, string> | undefined) ?? {}) : {});
  /** The plugins of this assembly, by name; why one is not among them. */
  const loaded = new Map<string, LoadedPlugin>();
  const broken = new Map<string, string>();
  const said = new Map<string, string>();
  /** Its code, set up in the agent; why it is not, when it failed. */
  const codes = new Map<string, LoadedCode>();
  const codeBroken = new Map<string, string>();

  const keep = async (next: Kept[]) => {
    list = next;
    await o.kv.put("used", next);
  };
  const seal = async (name: string, values: Record<string, string> | undefined) => {
    await o.secrets.set(`package/${name}`, values && Object.keys(values).length ? values : undefined);
    if (values) opened.set(name, values);
    else opened.delete(name);
  };
  const find = (name: string): Kept => {
    const u = list.find((x) => x.name === name);
    if (!u) throw new Refused("not_found", `it has no plugin ${name}`);
    return u;
  };
  const masked = (name: string, t: string) => {
    let out = t;
    const owns = o.hangsOn(name).map((m) => (m.own && o.own(name, m.project)) ?? {});
    for (const v of [opened.get(name) ?? {}, ...owns].flatMap((x) => Object.values(x))) if (v.length >= 4) out = out.replaceAll(v, "•••");
    return out;
  };
  const load = (dir: string, u: Kept) =>
    loadPlugin(dir, {
      // Never the daemon's own environment: a plugin asks for a value by name, and the owner gives it.
      env: opened.get(u.name) ?? {},
      mountEnv: (project) => o.own(u.name, project) ?? undefined,
      dataDir: join(o.dir, u.name),
      cache,
      pool: o.pool,
      credentials: o.signIns.credentials,
      login: { clientName: "pa-home" },
      // Found by domain: the plugin's, or each server's where it has several.
      policy: { allServers: { ask: u.ask, exposure: "discover" } },
      trust: o.installed.trust,
      onStderr: (server, t) => void said.set(`${u.name}/${server}`, ((said.get(`${u.name}/${server}`) ?? "") + t).slice(-SAID * 2)),
    });
  const urlOf = (name: string, server: string | undefined) => {
    const s = loaded.get(name)?.servers.find((x) => x.name === server);
    return s && "url" in s ? s.url : undefined;
  };
  const partsOf = (name: string): PartStatus[] => kit?.plugins().find((p) => p.plugin === name)?.parts ?? [];
  const partAt = (name: string, server: ServerAt) => partsOf(name).find((p) => p.id === idOf(server));

  /** How many servers of a plugin were reached in this run, when it was last too slow. */
  const reached = new Map<string, number>();
  /**
   * The plugin, but for this: one server that does not answer does not hold the
   * agent up, and one that cannot be set up does not keep it from starting. It
   * then goes without; what the servers were found to have is known the next time.
   */
  const guarded = (p: AgentPlugin, own: boolean): AgentPlugin => ({
    name: p.name,
    ...(p.about ? { about: p.about } : {}),
    ...(p.runs ? { runs: p.runs } : {}),
    async setup(ctx) {
      const making = Promise.resolve(p.setup(ctx));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), o.startMs ?? START_MS)));
      try {
        const made = await Promise.race([making, late]);
        if (made) return made;
      } catch (e) {
        o.log(`plugin ${p.name}: ${masked(p.name, text(e))}`);
        if (own) broken.set(p.name, text(e));
        return {};
      } finally {
        clearTimeout(timer);
      }
      o.log(`plugin ${p.name}: its servers did not answer in time; the agent goes on without it`);
      void making.then(
        async (made) => {
          const n = partsOf(p.name).filter((x) => x.state === "ready" || x.state === "idle" || x.state === "needs_login").length;
          await made.close?.();
          if (!own || closed || n <= (reached.get(p.name) ?? 0)) return;
          reached.set(p.name, n);
          o.reload();
        },
        () => undefined,
      );
      return {};
    },
  });

  const view = (agent: string, name: string, p: PartStatus): PartView => {
    const url = urlOf(name, p.name);
    const inIt = url !== undefined && o.signIns.has(url);
    const alone = `server:${p.name}@`;
    const last = p.state === "failed" && p.name ? said.get(`${name}/${p.name}`)?.trim().split("\n").slice(-6).join("\n") : undefined;
    const detail = masked(name, [p.message, last].filter(Boolean).join("\n")).slice(0, SAID);
    return {
      agent,
      plugin: name,
      id: p.id,
      kind: p.kind,
      ...(p.name ? { name: p.name } : {}),
      ...(p.kind === "mcp" && p.id.startsWith(alone) ? { project: p.id.slice(alone.length) } : {}),
      state: p.state,
      ...(p.reason ? { reason: p.reason } : {}),
      since: p.since,
      ...(detail ? { detail } : {}),
      ...(p.missing ? { missing: [...p.missing] } : {}),
      ...(p.tools === undefined ? {} : { tools: p.tools }),
      ...unusableOf(p),
      ...(p.retryAt ? { retryAt: p.retryAt } : {}),
      ...(p.loginable || inIt ? { login: inIt ? ("done" as const) : ("none" as const) } : {}),
      ...o.signIns.view({ plugin: name, id: p.id }),
      ...(p.trustable ? { trustable: true as const } : {}),
      ...(p.fetchable ? { fetchable: true as const } : {}),
    };
  };

  /** What a person approves, and what may be said to them of it. */
  const trusting = async <T>(name: string, server: ServerAt, f: (k: Agent, part: PartRef) => Promise<T>): Promise<T> => {
    find(name);
    if (!kit || !partAt(name, server)?.trustable) throw new Refused("not_found", `${server.name} runs nothing to approve now`);
    try {
      return await f(kit, partOf(name, server));
    } catch (e) {
      if (e instanceof TrustError && (e.reason === "changed" || e.reason === "not_found")) throw new Refused(e.reason, e.message);
      throw e;
    }
  };

  return {
    async plugins() {
      loaded.clear();
      broken.clear();
      codes.clear();
      codeBroken.clear();
      const own: AgentPlugin[] = [];
      const workers: AgentPlugin[] = [];
      for (const u of list) {
        const dir = u.on ? o.installed.dir(u.name) : null;
        if (!dir) continue;
        try {
          await mkdir(join(o.dir, u.name), { recursive: true, mode: 0o700 });
          const p = await load(dir, u);
          loaded.set(u.name, p);
          const code = await o.installed.code(u.name);
          if (code && "problem" in code && code.problem !== "untrusted") codeBroken.set(u.name, code.detail ?? code.problem);
          const name = u.name;
          const lead =
            code && "module" in code
              ? withCode(p, { name, module: code.module, values: opened.get(name) ?? {}, dir: join(o.dir, name), ask: u.ask, chat: o.chat, ...(o.emit ? { emit: (e: unknown) => o.emit!(name, e) } : {}), log: o.log }, {
                  loaded: (c) => void (c ? codes.set(name, c) : codes.delete(name)),
                  failed: (why) => {
                    codeBroken.set(name, why);
                    o.log(`plugin ${name}: its code did not start: ${masked(name, why)}`);
                    o.onChange();
                  },
                })
              : p;
          own.push(guarded(lead, true));
          workers.push(guarded(p, false));
        } catch (e) {
          broken.set(u.name, text(e));
          o.log(`plugin ${u.name}: ${masked(u.name, text(e))}`);
        }
      }
      await o.signIns.know([...loaded.values()].flatMap((p) => p.servers.flatMap((s) => ("url" in s && URL.canParse(s.url) ? [s.url] : []))));
      return { own, workers };
    },
    attach(k) {
      kit = k;
    },
    uses: (agent) =>
      list.map((u): PackageUse => {
        const why = broken.get(u.name) ?? codeBroken.get(u.name);
        const problem = !o.installed.dir(u.name) ? "gone" : u.on && why !== undefined ? "failed" : undefined;
        const values = u.values.filter((n) => opened.get(u.name)?.[n] !== undefined);
        const settings = o.installed.list().find((p) => p.name === u.name)?.settings ?? [];
        const plain = values.filter((n) => settings.some((x) => x.name === n && x.kind !== "secret"));
        const shown = Object.fromEntries(plain.map((n) => [n, opened.get(u.name)![n]!]));
        return { agent, package: u.name, on: u.on, ask: u.ask, mounts: o.hangsOn(u.name), values, ...(plain.length ? { shown } : {}), ...(problem ? { problem } : {}), ...(problem === "failed" ? { detail: masked(u.name, why!).slice(0, SAID) } : {}) };
      }),
    parts: (agent, live) => (live ? list.filter((u) => u.on).flatMap((u) => partsOf(u.name).map((p) => view(agent, u.name, p))) : []),
    has: (name) => list.some((u) => u.name === name && u.on),
    async set(name, to) {
      const was = list.find((u) => u.name === name);
      if (!was && !o.installed.dir(name)) throw new Refused("not_found", `no plugin ${name}`);
      if (to.ask !== undefined && !MODES.includes(to.ask)) throw new Refused("invalid", "ask");
      if (!was && (o.clash(name) || list.some((u) => wouldClash(u.name, name)))) throw new Refused("taken", `its tools would be called as those of another ${name}`, "name");
      const before = opened.get(name) ?? {};
      let values = before;
      if (to.values) {
        values = {};
        for (const v of to.values) {
          const value = v.value || before[v.name];
          if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(v.name)) || v.name in values || (value !== undefined && typeof value !== "string")) throw new Refused("invalid", `values: ${v.name}`, "values");
          if (value !== undefined) values[v.name] = value;
        }
        await seal(name, values);
      }
      const now: Kept = { name, on: to.on ?? was?.on ?? true, ask: to.ask ?? was?.ask ?? "writes", values: Object.keys(values) };
      if (!was) o.unhang(name);
      await keep(was ? list.map((u) => (u.name === name ? now : u)) : [...list, now].sort((a, b) => (a.name < b.name ? -1 : 1)));
      if (was?.on || now.on) o.reload();
      o.onChange();
    },
    async drop(name) {
      const u = list.find((x) => x.name === name);
      if (!u) return;
      const dir = o.installed.dir(name);
      const p = loaded.get(name) ?? (dir ? await load(dir, u).catch(() => undefined) : undefined);
      const mine = (p?.servers ?? []).flatMap((s) => ("url" in s ? [s] : []));
      const elsewhere = new Set([...o.others(), ...[...loaded].flatMap(([n, p]) => (n === name ? [] : p.servers.flatMap((s) => ("url" in s ? [s.url] : []))))].map(canonical));
      for (const s of mine) {
        o.signIns.drop(partOf(name, { name: s.name }));
        for (const m of o.hangsOn(name)) o.signIns.drop(partOf(name, { name: s.name, project: m.project }));
        if (!elsewhere.has(canonical(s.url))) await o.signIns.credentials.delete(canonical(s.url));
      }
      await keep(list.filter((x) => x.name !== name));
      await seal(name, undefined);
      o.unhang(name);
      if (u.on) o.reload();
      o.onChange();
    },
    async options(name, setting, signal, over = {}) {
      if (!list.some((u) => u.name === name)) return { problem: "not_found", detail: `it has no plugin ${name}` };
      const p = o.installed.list().find((x) => x.name === name);
      if (!p?.settings.some((x) => x.name === setting && x.options === "code")) return { problem: "not_found", detail: `no setting ${setting} whose options its code lists` };
      if (!p.code?.trusted) return { problem: "untrusted" };
      const code = codes.get(name);
      if (!code) return codeBroken.has(name) ? { problem: "failed", detail: masked(name, codeBroken.get(name)!).slice(0, SAID) } : { problem: "not_running" };
      // A secret is only ever what was saved.
      const open = new Set(p.settings.filter((x) => x.kind !== "secret").map((x) => x.name));
      const picked = Object.fromEntries(Object.entries(over).filter(([k, v]) => open.has(k) && typeof v === "string"));
      const r = await code.options(setting, { ...(opened.get(name) ?? {}), ...picked }, signal);
      return "detail" in r && r.detail ? { ...r, detail: masked(name, r.detail) } : r;
    },
    async situation(which, signal) {
      const said = await Promise.all(
        [...codes.entries()]
          .filter(([name]) => which(name))
          .map(async ([plugin, code]) => {
            try {
              const text = await code.situation(signal);
              return text === null ? [] : [{ plugin, text: masked(plugin, text) }];
            } catch (e) {
              o.log(`plugin ${plugin}: how things stand: ${masked(plugin, e instanceof Error ? e.message : String(e)).slice(0, SAID)}`);
              return [];
            }
          }),
      );
      return said.flat();
    },
    async retry(name, server) {
      find(name);
      const p = partAt(name, server);
      // One the agent goes without now is had by starting again.
      if (broken.has(name) || !p?.reconnectable || p.state === "starting" || p.state === "needs_setup") return o.reload();
      said.delete(`${name}/${server.name}`);
      // How it went is its state's to say.
      void kit?.reconnect(partOf(name, server)).then(o.onChange, o.onChange);
    },
    async login(name, server, redirectUrl) {
      find(name);
      if (!kit || !partAt(name, server)?.loginable) throw new Refused("not_running", `${server.name} cannot be signed in to now`);
      return o.signIns.begin(kit, partOf(name, server), redirectUrl);
    },
    finish: (name, server, given) => o.signIns.finish(kit, partOf(name, server), given),
    async logout(name, server) {
      find(name);
      const url = urlOf(name, server.name);
      o.signIns.drop(partOf(name, server));
      if (kit && partAt(name, server)?.loginable) await kit.logout(partOf(name, server));
      else if (url) await o.signIns.credentials.delete(canonical(url));
      else throw new Refused("not_found", `no server ${server.name}`);
      o.onChange();
    },
    subject: (name, server) =>
      trusting(name, server, async (k, part) => {
        const s = await k.trustSubject(part);
        // What the owner entered may be among the words of the command.
        return { hash: s.hash, command: s.command, args: s.args.map((a) => scrubText(masked(name, a))), cwd: s.cwd, env: [...s.env], files: s.files.map((f) => f.path) };
      }),
    trust: (name, server, approval) => trusting(name, server, (k, part) => k.trust(part, approval)),
    untrust: (name, server) => trusting(name, server, (k, part) => k.untrust(part)),
    shapes: () => list.map((u) => ({ ...u })),
    begin: (all) => keep(all.map((u) => ({ ...u }))),
    close() {
      closed = true;
    },
  };
}
