// The daemons this app follows: the one on this machine, and others the owner
// added, each reached at an address on this machine (an SSH tunnel's end) or
// through a relay, with a token of its own, given once for a code. Screens read one `Desk` of all of
// them: what is another host's carries its key before the id (`h1~work`), and
// a command goes to the host its id names. What is the owner's own they all keep the same (`mine.ts`).
import { computed, effect, signal, Storage, type StorageModule } from "nsh";

import type { ActionView, Command, CommandResult, HungOn, MemoryNote, MountView, Pair, Paired, RuntimeView, Snapshot } from "../../protocol/src/index.ts";
import { type KeptKey, newKey, readLine } from "../../sealed/src/index";
import { keptBefore } from "./before";
import { type Desk, liveDesk, noDesk } from "./desk";
import { type Away, type Elsewhere, hostOf, mark } from "./ids";
import { copiesOf, ofOwn } from "./mine";
import { type Answer, type Dialed, relayWire, type Wire } from "./wire";

/** A host the owner added, as it is kept. `token`: the app's own there. `peer`: its daemon's public key; `url` is then the relay's. */
export type Kept = { key: string; name: string; url: string; token: string; peer?: string };
/** `key` is empty for this machine. `relay`: the host of the relay it is reached through. */
export type HostState = { key: string; name: string; desk: Desk; relay?: string };

/** `far`: an address that is not on this machine. `known`: one that is followed already. `old`: a daemon that knows no codes. `line`: not what a daemon gives for its relay; `relay`, `away`: what is not there. */
export type NotAdded = "far" | "known" | "unreachable" | "old" | "invalid" | "expired" | "line" | "relay" | "away";
type Added = { ok: true; key: string } | { ok: false; why: NotAdded };

export interface Hosts {
  /** This machine first. */
  all: () => HostState[];
  add(o: { name: string; at: string; code: string; device: string }): Promise<Added>;
  /** Through a relay: `line` is all the other daemon gives. */
  addByLine(o: { name: string; line: string; device: string }): Promise<Added>;
  rename(key: string, name: string): void;
  remove(key: string): void;
}

/** `4320`, `127.0.0.1:4320` or a URL, as one; null: it is not on this machine. */
export function addressOf(said: string): string | null {
  const m = /^\s*(?:http:\/\/)?(?:(?:127\.0\.0\.1|localhost):)?(\d{2,5})\/?\s*$/i.exec(said);
  return m && Number(m[1]) < 65_536 ? `http://127.0.0.1:${Number(m[1])}` : null;
}

const KEPT = "hosts";
/** This app's own key pair at relays: made once, when the first is used. */
const KEY = "relay-key";

/** `here`: the daemon on this machine; null on a phone, which runs none and follows only those it was given. */
export function hostsOf(here: Desk | null, o: { storage?: StorageModule; before?: (key: string) => Promise<string | null>; open?: (h: Kept) => Desk; connect?: (url: string) => Promise<Dialed> } = {}): Hosts {
  const storage = o.storage ?? Storage;
  let own: Promise<KeptKey> | null = null;
  const self = () =>
    (own ??= (async () => {
      const kept = await storage.getItem(KEY);
      if (kept) return JSON.parse(kept) as KeptKey;
      const made = await newKey();
      await storage.setItem(KEY, JSON.stringify(made));
      return made;
    })().catch((e) => {
      own = null;
      throw e;
    }));
  const through = (relay: string, peer: string): Wire => relayWire({ relay, peer, self, ...(o.connect ? { connect: o.connect } : {}) });
  const open =
    o.open ??
    ((h: Kept) => {
      const wire = h.peer ? through(h.url, h.peer) : undefined;
      return liveDesk(async () => ({ url: h.url, token: h.token, named: true, ...(wire ? { wire } : {}) }));
    });
  const kept = signal<(Kept & { desk: Desk })[]>([]);
  const keep = (list: (Kept & { desk: Desk })[]) => {
    kept.set(list);
    void storage.setItem(KEPT, JSON.stringify(list.map(({ desk: _, ...h }) => h))).catch(() => {});
  };
  void (async () => {
    const own = await storage.getItem(KEPT);
    const list = JSON.parse(own ?? (await (o.before ?? keptBefore)(KEPT)) ?? "[]") as Kept[];
    const all = [...list.map((h) => ({ ...h, desk: open(h) })), ...kept()];
    // Taken over from before the app's id: its own from here on.
    if (own === null && list.length) keep(all);
    else kept.set(all);
  })().catch(() => {});
  /** Gives the code there; what came of it. */
  const pair = async (ask: (body: string) => Promise<Answer>, code: string, device: string): Promise<{ token: string } | { why: NotAdded }> => {
    try {
      const res = await ask(JSON.stringify({ code, name: device } satisfies Pair));
      // One from before the codes takes nothing without its token.
      if (res.status === 401 || res.status === 404) return { why: "old" };
      const r = (await res.json()) as Paired;
      if (typeof r.ok !== "boolean") return { why: "unreachable" };
      return r.ok ? { token: r.token } : { why: r.code };
    } catch {
      return { why: "unreachable" };
    }
  };
  /** Shut out before and let in again (`before`): it is the same one. */
  const take = (before: (Kept & { desk: Desk }) | undefined, name: string, to: Pick<Kept, "url" | "token" | "peer">): Added => {
    const key = before?.key ?? `h${Math.max(0, ...kept().map((h) => Number(h.key.slice(1)) || 0)) + 1}`;
    before?.desk.close();
    const h: Kept = { key, name: name.trim().slice(0, 40) || before?.name || "另一台电脑", ...to };
    keep([...kept().filter((x) => x.key !== key), { ...h, desk: open(h) }]);
    return { ok: true, key };
  };
  const JSON_BODY = { "content-type": "application/json" };
  return {
    all: () => [...(here ? [{ key: "", name: "这台电脑", desk: here }] : []), ...kept().map((h): HostState => (h.peer ? { ...h, relay: h.url.replace(/^wss?:\/\//, "") } : h))],
    async add({ name, at, code, device }) {
      const url = addressOf(at);
      if (!url) return { ok: false, why: "far" };
      const before = kept().find((h) => h.url === url && !h.peer);
      if (here?.url() === url || (before && before.desk.link() !== "refused")) return { ok: false, why: "known" };
      const r = await pair((body) => fetch(`${url}/pair`, { method: "POST", headers: JSON_BODY, body }) as Promise<Answer>, code, device);
      return "why" in r ? { ok: false, why: r.why } : take(before, name, { url, token: r.token });
    },
    async addByLine({ name, line, device }) {
      const to = readLine(line);
      if (!to) return { ok: false, why: "line" };
      const before = kept().find((h) => h.peer === to.key);
      if (here?.snapshot()?.relay?.key === to.key || (before && before.desk.link() !== "refused")) return { ok: false, why: "known" };
      const wire = through(to.relay, to.key);
      const r = await pair((body) => wire.fetch("/pair", { method: "POST", headers: JSON_BODY, body }), to.code, device);
      wire.close();
      // Not let in at all: no code is good there now.
      if ("why" in r) return { ok: false, why: r.why === "old" ? "expired" : r.why === "unreachable" ? (wire.trouble?.() ?? "unreachable") : r.why };
      return take(before, name, { url: to.relay, token: r.token, peer: to.key });
    },
    rename: (key, name) => name.trim() && keep(kept().map((h) => (h.key === key ? { ...h, name: name.trim().slice(0, 40) } : h))),
    remove(key) {
      kept().find((h) => h.key === key)?.desk.close();
      keep(kept().filter((h) => h.key !== key));
    },
  };
}

/** A note of another host's, with the agents who wrote in it by the ids they have here. */
const noteOf = (n: MemoryNote, key: string): MemoryNote => {
  const own = <T extends { agent?: string }>(x: T): T => (x.agent === undefined ? x : { ...x, agent: mark(key, x.agent) });
  return { ...n, revisions: n.revisions.map(own), lines: n.lines.map((l) => ({ ...l, ...(l.via ? { via: own(l.via) } : {}), was: l.was.map(own) })) };
};

/** What the daemon calls the servers the owner gave an agent by hand, as one plugin. */
const BY_HAND = "mcp";

/** One host's share of the whole. */
function shareOf(h: HostState, s: Snapshot): Snapshot {
  if (!h.key) return s;
  const id = (x: string) => mark(h.key, x);
  const of = <T extends { agent: string }>(all: T[]): T[] => all.map((x) => ({ ...x, agent: id(x.agent) }));
  const at = (project: string | undefined) => (project === undefined ? {} : { project: id(project) });
  const hung = (m: HungOn): HungOn => ({ ...m, project: id(m.project) });
  const raw = new Set(s.agents.map((a) => a.id));
  const live = h.desk.link() === "live";
  const mounted = (m: MountView): MountView =>
    m.plugin === "todo" ? { ...m, items: m.items.map((t) => ({ ...t, ...(t.from === undefined ? {} : { from: id(t.from) }), ...(t.agent === undefined ? {} : { agent: id(t.agent) }) })) }
    : m.plugin === "server" ? { ...m, agent: id(m.agent) }
    : m.plugin === "package" ? { ...m, agent: id(m.agent), name: id(m.name) }
    : m;
  return {
    ...s,
    agents: s.agents.map((a): Away => ({
      ...a,
      id: id(a.id),
      runtime: id(a.runtime),
      projects: live ? a.projects.map(id) : [],
      ...(live ? {} : { away: h.name, state: "error" as const, problem: undefined, up: false, turn: null, calls: [], next: null, background: null, workers: 0 }),
    })),
    projects: s.projects.map((p): Elsewhere => ({ ...p, id: id(p.id), agents: p.agents.map(id), mounts: p.mounts.map(mounted), on: h.name, ...(live ? {} : { open: false }) })),
    removed: s.removed.map((r) => ({ ...r, id: id(r.id) })),
    templates: s.templates.map((t) => ({ ...t, id: id(t.id), spec: { ...t.spec, runtime: id(t.spec.runtime) } })),
    runtimes: s.runtimes.map((r): RuntimeView => ({ ...r, id: id(r.id) })),
    asks: of(s.asks),
    // Who said a line is an agent as well as who it is about.
    tasks: of(s.tasks).map((t) => ({ ...t, ...at(t.project), ...(live ? {} : { actions: t.actions.map(({ running: _, ...x }) => x) }), lines: t.lines.map((l) => (raw.has(l.by) ? { ...l, by: id(l.by) } : l)) })),
    turns: of(s.turns),
    reminders: of(s.reminders).map((r) => ({ ...r, ...at(r.project) })),
    streams: of(s.streams),
    memory: of(s.memory),
    grants: of(s.grants).map((g) => ({ ...g, ...at(g.project) })),
    bridges: of(s.bridges),
    contacts: of(s.contacts),
    strangers: of(s.strangers),
    plugins: of(s.plugins).map((p) => ({ ...p, mounts: p.mounts.map(hung) })),
    packages: s.packages.map((p) => ({ ...p, id: id(p.id) })),
    uses: of(s.uses).map((u) => ({ ...u, package: id(u.package), mounts: u.mounts.map(hung) })),
    // The servers given by hand are no plugin of a host's.
    parts: of(s.parts).map((p) => (p.plugin === BY_HAND ? p : { ...p, plugin: id(p.plugin), ...at(p.project) })),
    usage: of(s.usage),
  };
}

/** The desk of all hosts. What is no agent's (the owner, settings, backups) is this machine's, or the first one's that answered; with none at all (a phone that follows nothing yet), nobody's. */
export function mergedDesk(hosts: Pick<Hosts, "all">): Desk {
  const all = () => hosts.all();
  const none = noDesk();
  const base = () => (all().find((h) => h.desk.snapshot()) ?? all()[0])?.desk ?? none;
  const deskOf = (key: string) => all().find((h) => h.key === key)?.desk;
  const at = (id: string): [Desk | undefined, string, string] => {
    const [key, there] = hostOf(id);
    return [deskOf(key), there, key];
  };
  const snapshot = computed((): Snapshot | null => {
    const parts = all().flatMap((h) => {
      const s = h.desk.snapshot();
      return s ? [shareOf(h, s)] : [];
    });
    const first = base().snapshot();
    if (!first || (parts.length === 1 && parts[0] === first)) return first;
    const of = <K extends keyof Snapshot>(k: K) => parts.flatMap((p) => p[k] as unknown[]) as unknown as Snapshot[K];
    const by = <T,>(list: T[], f: (x: T) => number) => list.sort((a, b) => f(a) - f(b));
    return {
      ...first,
      agents: of("agents"),
      projects: of("projects"),
      removed: of("removed"),
      runtimes: of("runtimes"),
      templates: of("templates"),
      asks: of("asks"),
      tasks: of("tasks"),
      turns: by(of("turns"), (t) => -t.startedAt),
      reminders: by(of("reminders"), (r) => r.at),
      streams: of("streams"),
      memory: of("memory"),
      grants: by(of("grants"), (g) => -(g.at ?? 0)),
      bridges: of("bridges"),
      contacts: of("contacts"),
      strangers: by(of("strangers"), (x) => -x.at),
      plugins: of("plugins"),
      packages: of("packages"),
      uses: of("uses"),
      parts: of("parts"),
      usage: of("usage"),
      actions: parts.reduce((n, p) => n + p.actions, 0),
    };
  });

  /** Every host numbers its own log: another's lines get numbers of their own here. */
  const numbers = new Map<string, number>();
  const lines = new Map<number, [key: string, id: number]>();
  const numbered = (key: string, id: number) => {
    if (!key) return id;
    const k = `${key}/${id}`;
    let n = numbers.get(k);
    if (n === undefined) {
      n = 1_000_000_000 + numbers.size;
      numbers.set(k, n);
      lines.set(n, [key, id]);
    }
    return n;
  };

  /** What is the owner's own is changed where it is kept with its time, this machine's first; the others are brought up to it (`mine.ts`). */
  const mine = () => all().find((h) => h.desk.link() === "live" && h.desk.snapshot()?.setAt)?.desk;
  /** Each copy is sent once: what comes of it shows in the next snapshot. */
  const sent = new Set<string>();
  effect(() => {
    const seen = all().flatMap((h) => {
      const s = h.desk.link() === "live" ? h.desk.snapshot() : null;
      return s ? [{ key: h.key, s }] : [];
    });
    if (seen.length < 2) return;
    for (const { key, command } of copiesOf(seen)) {
      const id = `${key} ${JSON.stringify(command)}`;
      if (sent.has(id)) continue;
      sent.add(id);
      void deskOf(key)?.command(command).catch(() => undefined);
    }
  });

  const gone: CommandResult = { ok: false, error: "no such host", code: "not_found" };
  const command = async (c: Command): Promise<CommandResult> => {
    if (ofOwn(c) && !("at" in c && c.at !== undefined)) return (mine() ?? base()).command(c);
    if (c.kind === "action_undo") {
      const [key, id] = lines.get(c.id) ?? ["", c.id];
      return deskOf(key)?.command({ ...c, id }) ?? gone;
    }
    if (c.kind === "quota_check" || (c.kind === "runtime_check" && !c.runtime)) {
      const [first] = await Promise.all(all().map((h) => h.desk.command(c)));
      return first ?? gone;
    }
    // Who does an item is on the host its project is on.
    const todo = c.kind === "todo_add" || c.kind === "todo_change";
    const named = todo ? c.project : "agent" in c ? c.agent : "project" in c && c.project ? c.project : c.kind === "project_save" ? c.agents[0] : c.kind === "agent_create" ? c.spec.runtime : c.kind === "template_remove" ? c.template : c.kind === "package_remove" ? c.package : "runtime" in c ? c.runtime : undefined;
    if (named === undefined) return base().command(c);
    const [desk, there, key] = at(named);
    if (!desk) return gone;
    if (!key) return desk.command(c);
    const sent: Command =
      c.kind === "agent_update" ? { ...c, agent: there, spec: { ...c.spec, runtime: hostOf(c.spec.runtime)[1] } }
      : c.kind === "agent_create" ? { ...c, spec: { ...c.spec, runtime: there }, ...(c.from ? { from: { ...c.from, ...(c.from.agent ? { agent: hostOf(c.from.agent)[1] } : {}), ...(c.from.template ? { template: hostOf(c.from.template)[1] } : {}) } } : {}) }
      : c.kind === "project_save" ? { ...c, ...(c.project ? { project: there } : {}), agents: c.agents.map((a) => hostOf(a)[1]) }
      : todo ? { ...c, project: there, ...(c.agent === undefined ? {} : { agent: hostOf(c.agent)[1] }) }
      : (c.kind === "plugin_mount" || c.kind === "mount_set" || c.kind === "mount_values") && (c.plugin === "server" || c.plugin === "package") ? { ...c, project: hostOf(c.project)[1], agent: there, ...(c.plugin === "package" ? { name: hostOf(c.name)[1] } : {}) }
      : "agent" in c && "package" in c && c.package ? ({ ...c, agent: there, package: hostOf(c.package)[1], ...("project" in c && c.project ? { project: hostOf(c.project)[1] } : {}) } as Command)
      : "project" in c ? ({ ...c, project: there } as Command)
      : c.kind === "template_remove" ? { ...c, template: there }
      : c.kind === "package_remove" ? { ...c, package: there }
      : "agent" in c ? ({ ...c, agent: there } as Command)
      : ({ ...c, runtime: there } as Command);
    const r = await desk.command(sent);
    return r.ok ? { ...r, ...(r.agent ? { agent: mark(key, r.agent) } : {}), ...(r.project ? { project: mark(key, r.project) } : {}) } : r;
  };

  return {
    snapshot,
    link: () => base().link(),
    url: () => base().url(),
    protocol: () => base().protocol(),
    starting: () => base().starting(),
    start: () => base().start(),
    // This machine's, also while it is another that is read.
    replace: () => base().replace() ?? (all()[0]?.desk.replacing() ? all()[0]!.desk.replace() : null),
    replacing: () => all()[0]?.desk.replacing() ?? null,
    command,
    history: async (agent, stream, limit, before) => {
      const [desk, there, key] = at(agent);
      const got = (await desk?.history(there, stream, limit, before)) ?? [];
      if (!key) return got;
      // The owner is one person, whatever id each host knows them by.
      const [theirs, ours] = [desk?.snapshot()?.owner.id, base().snapshot()?.owner.id];
      return got.map((m) => (m.author === there ? { ...m, author: agent } : m.author === theirs && ours ? { ...m, author: ours } : m));
    },
    search: async (agent, stream, q) => {
      const [desk, there, key] = at(agent);
      const got = (await desk?.search(there, stream, q)) ?? null;
      if (!got || !key) return got;
      const [theirs, ours] = [desk?.snapshot()?.owner.id, base().snapshot()?.owner.id];
      return got.map((m) => (m.author === there ? { ...m, author: agent } : m.author === theirs && ours ? { ...m, author: ours } : m));
    },
    attachment: async (agent, stream, seq, index, from) => {
      const [desk, there] = at(agent);
      return (await desk?.attachment(there, stream, seq, index, from)) ?? null;
    },
    memory: async (project) => {
      const [desk, there] = at(project);
      const got = (await desk?.memory(there)) ?? null;
      return got && { ...got, project, notes: got.notes.map((n) => noteOf(n, hostOf(project)[0])) };
    },
    installPlan: async (runtime, line) => {
      const [desk, there] = at(runtime);
      return desk?.installPlan(there, line) ?? null;
    },
    models: async (runtime, cwd) => {
      const [desk, there] = at(runtime);
      return desk?.models(there, cwd) ?? null;
    },
    trust: async (agent, plugin, name, project) => {
      const [desk, there] = at(agent);
      return desk?.trust(there, hostOf(plugin)[1], name, project && hostOf(project)[1]) ?? null;
    },
    options: async (agent, plugin, setting, over) => {
      const [desk, there] = at(agent);
      return desk?.options(there, hostOf(plugin)[1], setting, over) ?? null;
    },
    fetch: async ({ agent, plugin, part }, ask) => {
      const [desk, there] = at(agent);
      return desk?.fetch({ agent: there, plugin: hostOf(plugin)[1], part }, ask) ?? { error: "no such host", reason: "not_found" };
    },
    // Between two of them, each is asked by itself (`move.ts`).
    piece: (path, from) => base().piece(path, from),
    give: (piece) => base().give(piece),
    // To the host the agent is on, by its name there.
    file: (agent, piece) => {
      const [desk, there] = at(agent);
      return desk ? desk.file(there, piece) : Promise.resolve({ ok: false as const, error: "no such host", code: "not_found" as const });
    },
    extensions: () => base().extensions(),
    extension: (source, id, host) => base().extension(source, id, host),
    diagnostics: () => base().diagnostics(),
    backups: () => base().backups(),
    backup: (path) => base().backup(path),
    async actions() {
      const got = await Promise.all(all().map(async (h) => (await h.desk.actions())?.map((a): ActionView => ({ ...a, id: numbered(h.key, a.id), ...(!h.key ? {} : { agent: a.agent ? { ...a.agent, id: mark(h.key, a.agent.id) } : { id: mark(h.key, ""), name: h.name } }) })) ?? null));
      const read = got.filter((g) => g !== null);
      return read.length ? read.flat().sort((a, b) => b.at - a.at) : null;
    },
    of: (id) => at(id)[0] ?? base(),
    close() {
      for (const h of all()) h.desk.close();
    },
  };
}
