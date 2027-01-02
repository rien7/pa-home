// The app's one source: the daemon's latest Snapshot, the state of the link to
// it, and the commands it takes. Screens read a `Desk`; the live one follows
// the daemon over a WebSocket and reconnects when it drops, a fixed one
// (design frames, tests) holds a snapshot and records commands.
import { signal } from "nsh";

import { type ActionView, type ArchiveTaken, type BackupView, type Command, type CommandResult, type DiagnosticsView, type FetchAsk, type FileTaken, type FetchRefused, type Hello, HISTORY_BEFORE_SINCE, type InstallPlanView, OPEN_SINCE, type MemoryView, type Message, type ModelsView, OLDEST_DAEMON, type PackageRefused, PROTOCOL, type ServerEvent, type SettingOptions, type Snapshot, type SourceView, type TrustView } from "../../protocol/src/index.ts";
import { logHere, type Where } from "./home";
import type { NotStarted, Started } from "./launch";
import { localWire, type Request, type Missing, type Wire } from "./wire";

/**
 * The link to the daemon. Besides reached or not: `refused`, it does not take
 * our token; `daemon_old` / `app_old`, it speaks another protocol, and that
 * side is the one to upgrade.
 */
export type Link = "connecting" | "live" | "down" | "refused" | "daemon_old" | "app_old";

export interface Desk {
  snapshot: () => Snapshot | null;
  link: () => Link;
  /** Where the daemon is, to say so when it cannot be reached. */
  url: () => string;
  /** The daemon's protocol, once it said it. */
  protocol: () => number | null;
  /** Through a relay, while it is `down`: what is not there. */
  trouble?: () => Missing | null;
  /** Starting the daemon: under way, or why the last try did not work. */
  starting: () => "now" | NotStarted | null;
  /** Starts the daemon here; absent when it is not the app's to start. */
  start: () => (() => void) | null;
  /** Puts the app's own daemon in the place of the one that runs; absent as above. */
  replace: () => (() => void) | null;
  /** That is under way, or why the last try did not work. One older than the app is replaced by itself, once. */
  replacing: () => "now" | NotStarted | null;
  command(c: Command): Promise<CommandResult>;
  /** The newest `limit` messages, or those before seq `before` (none from a daemon that cannot say). */
  history(agent: string, stream: string, limit?: number, before?: number): Promise<Message[]>;
  /** A conversation's messages with these words, newest first; null when the daemon cannot say. */
  search(agent: string, stream: string, q: string): Promise<Message[] | null>;
  /** A piece of the `index`th file message `seq` came with, and how long all of it is; null when it cannot be read. */
  attachment(agent: string, stream: string, seq: number, index: number, from: number): Promise<{ bytes: ArrayBuffer; size: number } | null>;
  /** One project's notes in full (an agent's own among them); null when they cannot be read. */
  memory(project: string): Promise<MemoryView | null>;
  /** What installing a runtime would run; null when the daemon cannot be asked. */
  installPlan(runtime: string, line?: string): Promise<InstallPlanView | null>;
  /** The models a runtime takes; null when the daemon cannot be asked. */
  models(runtime: string, cwd?: string): Promise<ModelsView | null>;
  /** The daemon's log and a report to hand on. With no daemon to ask, the log as it is on this machine, without a report; else null. */
  diagnostics(): Promise<DiagnosticsView | null>;
  /** The archives on the daemon's machine, newest first; null when they cannot be read. */
  backups(): Promise<BackupView[] | null>;
  /** One anywhere there; null: it is none, or the daemon cannot be asked. */
  backup(path: string): Promise<BackupView | null>;
  /** What the owner did, newest first; null when it cannot be read. */
  actions(): Promise<ActionView[] | null>;
  /** What a server of an agent's installed plugin would run; null when it cannot be read. */
  /** `project`: of the one that is for that project alone (`PartView.project`). */
  trust(agent: string, plugin: string, name: string, project?: string): Promise<TrustView | null>;
  /** The options a plugin's code lists for one of its settings, with what was picked and not saved (`over`, no secrets); null when the daemon cannot be asked. */
  options(agent: string, plugin: string, setting: string, over?: Record<string, string>): Promise<SettingOptions | null>;
  /** What the server of a part answers, asked through the daemon, which adds what lets it in. */
  fetch(to: { agent: string; plugin: string; part: string }, ask: FetchAsk): Promise<Fetched | NotFetched>;
  /** A piece of one of the daemon's archives, and how long all of it is; null when it cannot be read. */
  piece(path: string, from: number): Promise<{ bytes: ArrayBuffer; size: number } | null>;
  /** Hands the daemon a piece of an archive from another machine; `path` comes with the last. */
  give(piece: { id?: string; from: number; size: number; bytes: ArrayBuffer }): Promise<ArchiveTaken>;
  /** Hands the daemon a piece of a file for the owner's next message to an agent; the first names it, those after carry its `id`. */
  file(agent: string, piece: { id?: string; name?: string; type?: string; from: number; size: number; bytes: ArrayBuffer }): Promise<FileTaken>;
  /** What the sources of extensions have; null when the daemon cannot be asked. */
  extensions(): Promise<SourceView[] | null>;
  /** The package of one of them. */
  /** `host`: the app it is to run in (this one's id); absent: pa-home. */
  extension(source: string, id: string, host?: string): Promise<ArrayBuffer | NoPackage>;
  /** With several hosts: the desk of the one an agent or a runtime is on. */
  of?(id: string): Desk;
  close(): void;
}

/** What a plugin's server answered, whatever its status. */
export type Fetched = { status: number; headers: Record<string, string>; body: ArrayBuffer };
/** `no_daemon`: it could not be asked. */
export type NotFetched = { error: string; reason: FetchRefused["reason"] | "no_daemon" };

/** `no_daemon`: as above. */
export type NoPackage = { error: string; reason: PackageRefused["reason"] | "no_daemon" };

/** Which side is behind; null: they work together. `oldest`: the oldest app the daemon serves; one from before it serves its own alone. */
export const behind = (theirs: number, oldest = theirs, mine = PROTOCOL): "daemon_old" | "app_old" | null => (theirs < OLDEST_DAEMON ? "daemon_old" : mine < oldest ? "app_old" : null);

/** `1.9.0` before `1.10.0`; what is no version is neither. */
export function older(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => /^(\d+)\.(\d+)\.(\d+)/.exec(v)?.slice(1).map(Number));
  const i = x && y ? x.findIndex((n, k) => n !== y[k]) : -1;
  return i >= 0 && x![i]! < y![i]!;
}

const RETRY_MS = 1500;

/**
 * `where` is asked again before every try: a daemon started later may listen
 * elsewhere, or have made a new token. `launch` starts one on this machine: by
 * itself once, when none was ever reached, and then when the owner asks. `mine`
 * is the app's version: a daemon here that is older (the app was updated) is
 * replaced by itself once. A newer one is not: its data may be past this one.
 */
export function liveDesk(where: () => Promise<Where & { wire?: Wire }>, launch?: (how: "start" | "restart") => Promise<Started>, mine?: string): Desk {
  const snapshot = signal<Snapshot | null>(null);
  const link = signal<Link>("connecting");
  const url = signal("");
  const protocol = signal<number | null>(null);
  const starting = signal<"now" | NotStarted | null>(null);
  let tried = false;
  const replacing = signal<"now" | NotStarted | null>(null);
  /** The other one is there, by who started it: what is reached next is to be it. */
  let replaced = false;
  let renewed = false;
  const own = signal(false);
  let at: Where = { url: "", token: null };
  const trouble = signal<Missing | null>(null);
  let wire: Wire = localWire("");
  let ws: { close(): void } | null = null;
  /** Tries since it was last there. */
  let tries = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const headers = (): Record<string, string> => (at.token ? { authorization: `Bearer ${at.token}` } : {});
  const send = (path: string, init: Request = {}) => wire.fetch(path, { ...init, headers: { ...init.headers, ...headers() } });
  const get = (path: string) => send(path);

  /** One connection, from the first question to its end; what it returns is why it is over. */
  const follow = async (): Promise<Link> => {
    const found = await where();
    at = found;
    wire = found.wire ?? localWire(at.url);
    url.set(at.url);
    own.set(!at.named);
    // No daemon ever ran here: what answers on that port is something else.
    if (!at.token && !at.named) return "down";
    const res = await get("/hello");
    if (res.status === 401) return "refused";
    // From before `/hello`: protocol 1.
    const hello: Hello = res.ok ? ((await res.json()) as Hello) : { protocol: 1 };
    const theirs = hello.protocol;
    protocol.set(theirs);
    const old = behind(theirs, hello.oldest);
    if (old) {
      if (old === "daemon_old") tooOld();
      return old;
    }
    const socket = await wire.events(headers());
    if (closed) {
      socket.close();
      return "down";
    }
    ws = socket;
    for (;;) {
      const text = await socket.read();
      if (text === null) return "down";
      const ev = JSON.parse(text) as ServerEvent;
      if (ev.kind !== "snapshot") continue;
      snapshot.set(ev.snapshot);
      starting.set(null);
      const { daemon } = ev.snapshot.host.versions;
      if (mine && older(daemon, mine)) tooOld();
      else if (replaced || (replacing() !== "now" && (!mine || daemon === mine))) replacing.set(null);
      tries = 0;
      trouble.set(null);
      link.set("live");
    }
  };

  /** It is there now: no need to wait out the pause. */
  const hurry = async () => {
    if (closed || !retry) return;
    clearTimeout(retry);
    await open();
  };
  const start = () => {
    if (!launch || starting() === "now" || replacing() === "now") return;
    tried = true;
    starting.set("now");
    void launch("start").then(async (r) => {
      if (r.ok) await hurry();
      starting.set(r.ok ? null : r);
    });
  };
  const replace = () => {
    if (!launch || starting() === "now" || replacing() === "now") return;
    renewed = true;
    replaced = false;
    replacing.set("now");
    void launch("restart").then((r) => {
      if (!r.ok) return replacing.set(r);
      replaced = true;
      void hurry();
    });
  };
  const tooOld = () => {
    if (!launch || !own()) return;
    if (replacing() === "now" && replaced) replacing.set({ ok: false, why: "same" });
    else if (!renewed) replace();
  };

  const open = async () => {
    retry = undefined;
    const over = await follow().catch((): Link => "down");
    ws = null;
    if (closed) return;
    trouble.set(over === "down" ? (wire.trouble?.() ?? null) : null);
    link.set(over);
    if (over === "down" && !snapshot() && !tried && own()) start();
    retry = setTimeout(() => void open(), wire.pauseMs ? Math.min(wire.pauseMs, RETRY_MS * 2 ** Math.min(tries++, 8)) : RETRY_MS);
  };
  void open();

  return {
    snapshot,
    link,
    url,
    protocol,
    trouble,
    starting,
    start: () => (launch && own() ? start : null),
    replace: () => (launch && own() ? replace : null),
    replacing,
    async command(c) {
      try {
        const res = await send("/command", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(c) });
        return (await res.json()) as CommandResult;
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },
    async history(agent, stream, limit = 50, before) {
      // An older daemon would give the newest again.
      if (before !== undefined && (protocol() ?? 0) < HISTORY_BEFORE_SINCE) return [];
      const res = await get(`/history?agent=${encodeURIComponent(agent)}&stream=${encodeURIComponent(stream)}&limit=${limit}${before !== undefined ? `&before=${before}` : ""}`);
      if (!res.ok) return [];
      return (await res.json()) as Message[];
    },
    async memory(project) {
      try {
        const res = await get(`/memory?project=${encodeURIComponent(project)}`);
        return res.ok ? ((await res.json()) as MemoryView) : null;
      } catch {
        return null;
      }
    },
    async diagnostics() {
      try {
        const res = await get("/diagnostics");
        if (res.ok) return (await res.json()) as DiagnosticsView;
      } catch {
        // No daemon to ask: its file says why, when it ran on this machine.
      }
      return own() ? logHere() : null;
    },
    async backups() {
      try {
        const res = await get("/backups");
        return res.ok ? ((await res.json()) as BackupView[]) : null;
      } catch {
        return null;
      }
    },
    async backup(path) {
      try {
        const res = await get(`/backup?path=${encodeURIComponent(path)}`);
        return res.ok ? ((await res.json()) as BackupView) : null;
      } catch {
        return null;
      }
    },
    async actions() {
      try {
        const res = await get("/actions");
        return res.ok ? ((await res.json()) as ActionView[]) : null;
      } catch {
        return null;
      }
    },
    async trust(agent, plugin, name, project) {
      try {
        const res = await get(`/trust?agent=${encodeURIComponent(agent)}&package=${encodeURIComponent(plugin)}&name=${encodeURIComponent(name)}${project ? `&project=${encodeURIComponent(project)}` : ""}`);
        return res.ok ? ((await res.json()) as TrustView) : null;
      } catch {
        return null;
      }
    },
    async options(agent, plugin, setting, over) {
      try {
        const res = await get(`/options?agent=${encodeURIComponent(agent)}&package=${encodeURIComponent(plugin)}&setting=${encodeURIComponent(setting)}${over ? `&values=${encodeURIComponent(JSON.stringify(over))}` : ""}`);
        return res.ok ? ((await res.json()) as SettingOptions) : null;
      } catch {
        return null;
      }
    },
    async fetch({ agent, plugin, part }, ask) {
      try {
        const res = await send(`/plugins/${[agent, plugin, part].map(encodeURIComponent).join("/")}/fetch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(ask) });
        if (!res.ok) {
          const no = (await res.json().catch(() => null)) as FetchRefused | null;
          return no?.reason ? no : { error: `the daemon said ${res.status}`, reason: "no_daemon" };
        }
        return { status: Number(res.headers.get("x-plugin-status")), headers: JSON.parse(decodeURIComponent(res.headers.get("x-plugin-headers") ?? "%7B%7D")) as Record<string, string>, body: await res.arrayBuffer() };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e), reason: "no_daemon" };
      }
    },
    async search(agent, stream, q) {
      if ((protocol() ?? 0) < OPEN_SINCE) return null;
      try {
        const res = await get(`/search?agent=${encodeURIComponent(agent)}&stream=${encodeURIComponent(stream)}&q=${encodeURIComponent(q)}`);
        return res.ok ? ((await res.json()) as Message[]) : null;
      } catch {
        return null;
      }
    },
    async attachment(agent, stream, seq, index, from) {
      if ((protocol() ?? 0) < OPEN_SINCE) return null;
      try {
        const res = await get(`/attachment?agent=${encodeURIComponent(agent)}&stream=${encodeURIComponent(stream)}&seq=${seq}&index=${index}&from=${from}`);
        return res.ok ? { bytes: await res.arrayBuffer(), size: Number(res.headers.get("x-size")) } : null;
      } catch {
        return null;
      }
    },
    async piece(path, from) {
      try {
        const res = await get(`/archive?path=${encodeURIComponent(path)}&from=${from}`);
        return res.ok ? { bytes: await res.arrayBuffer(), size: Number(res.headers.get("x-size")) } : null;
      } catch {
        return null;
      }
    },
    async extensions() {
      try {
        const res = await get("/extensions");
        return res.ok ? ((await res.json()) as SourceView[]) : null;
      } catch {
        return null;
      }
    },
    async extension(source, id, host) {
      try {
        const res = await get(`/extension?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}${host ? `&host=${encodeURIComponent(host)}` : ""}`);
        if (res.ok) return await res.arrayBuffer();
        const no = (await res.json().catch(() => null)) as PackageRefused | null;
        return no?.reason ? no : { error: `the daemon said ${res.status}`, reason: "no_daemon" };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e), reason: "no_daemon" };
      }
    },
    async file(agent, { id, name, type, from, size, bytes }) {
      try {
        const q = Object.entries({ agent, size: String(size), from: String(from), id, name, type })
          .flatMap(([k, v]) => (v ? [`${k}=${encodeURIComponent(v)}`] : []))
          .join("&");
        const res = await send(`/file?${q}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes });
        return (await res.json()) as FileTaken;
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },
    async give({ id, from, size, bytes }) {
      try {
        const res = await send(`/archive?size=${size}&from=${from}${id ? `&id=${id}` : ""}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes });
        return (await res.json()) as ArchiveTaken;
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },
    async installPlan(runtime, line) {
      try {
        const res = await get(`/install-plan?runtime=${encodeURIComponent(runtime)}${line ? `&line=${encodeURIComponent(line)}` : ""}`);
        return res.ok ? ((await res.json()) as InstallPlanView) : null;
      } catch {
        return null;
      }
    },
    async models(runtime, cwd) {
      try {
        const res = await get(`/models?runtime=${encodeURIComponent(runtime)}${cwd ? `&cwd=${encodeURIComponent(cwd)}` : ""}`);
        return res.ok ? ((await res.json()) as ModelsView) : null;
      } catch {
        return null;
      }
    },
    close() {
      closed = true;
      if (retry) clearTimeout(retry);
      ws?.close();
      wire.close();
    },
  };
}

/** A desk that holds one snapshot: for design frames and tests. Commands are recorded and succeed. */
export function fixedDesk(s: Snapshot, messages: Record<string, Message[]> = {}, memory: Record<string, MemoryView> = {}, models: Record<string, ModelsView> = {}, diagnostics: DiagnosticsView | null = null, actions: ActionView[] | null = [], backups: BackupView[] | null = []): Desk & { sent: Command[] } {
  const sent: Command[] = [];
  let files = 0;
  return {
    snapshot: () => s,
    link: () => "live",
    url: () => "fixture",
    protocol: () => PROTOCOL,
    starting: () => null,
    start: () => null,
    replace: () => null,
    replacing: () => null,
    sent,
    async command(c) {
      sent.push(c);
      return { ok: true };
    },
    async history(agent, stream, limit = 50, before) {
      const all = (messages[`${agent}/${stream}`] ?? []).filter((m) => before === undefined || m.seq < before);
      return all.slice(Math.max(0, all.length - limit));
    },
    async search(agent, stream, q) {
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      return (messages[`${agent}/${stream}`] ?? []).filter((m) => words.length && words.every((w) => `${m.text}\n${(m.files ?? []).join("\n")}`.toLowerCase().includes(w))).reverse();
    },
    // A file is its own name, as bytes.
    async attachment(agent, stream, seq, index, from) {
      const name = (messages[`${agent}/${stream}`] ?? []).find((m) => m.seq === seq)?.files?.[index];
      if (!name) return null;
      const all = new TextEncoder().encode(name);
      return { bytes: all.slice(from).buffer, size: all.length };
    },
    async memory(project) {
      return memory[project] ?? null;
    },
    async diagnostics() {
      return diagnostics;
    },
    async backups() {
      return backups;
    },
    async backup(path) {
      return backups?.find((b) => b.path === path) ?? null;
    },
    async actions() {
      return actions;
    },
    async trust(_, plugin, name) {
      const command = s.packages.find((p) => p.id === plugin)?.servers.find((x) => x.name === name);
      return command ? { hash: "synthetic", command: "/usr/bin/node", args: ["/home/owner/.pa-home/plugins/field-notes/server.js", "--store", "/home/owner/.pa-home/agents/work/packages/field-notes"], cwd: "/home/owner/.pa-home/plugins/field-notes", env: ["LEDGER_KEY"], files: ["server.js"] } : null;
    },
    async options(agent, plugin, setting, over) {
      const p = s.packages.find((x) => x.id === plugin);
      if (!p?.settings.some((x) => x.name === setting && x.options === "code")) return { problem: "not_found" };
      if (!p.code?.trusted) return { problem: "untrusted" };
      if (s.agents.find((a) => a.id === agent)?.state !== "running") return { problem: "not_running" };
      const picked = { ...s.uses.find((u) => u.agent === agent && u.package === plugin)?.shown, ...over };
      return fixedOptions[setting]?.(picked) ?? { problem: "failed", detail: `no options for ${setting}` };
    },
    async fetch() {
      return { error: "nothing answers here", reason: "unreachable" };
    },
    async piece() {
      return null;
    },
    async give() {
      return { ok: false, error: "nothing is kept here" };
    },
    // Taken whole at once, as a daemon would after the last piece.
    async file(_agent, p) {
      return { ok: true, id: p.id ?? `file-${++files}` };
    },
    async extensions() {
      return (s.settings.sources ?? []).map((source) => ({ source, offers: [], plugins: fixedPlugins(source) }));
    },
    async extension() {
      return { error: "nothing is kept here", reason: "not_found" };
    },
    async installPlan(runtime, line) {
      return line || !s.runtimes.find((r) => r.id === runtime)?.lines ? { ok: true, steps: [`curl -fsSL https://example.com/${runtime}/install.sh | sh`], source: "https://example.com/docs" } : { ok: false, reason: "line_required" };
    },
    async models(runtime) {
      return models[runtime] ?? { ok: false, reason: "unavailable" };
    },
    close() {},
  };
}

/** What a made-up plugin's code lists (`fixture.ts`): workspaces, and the computers of the one picked. */
const fixedOptions: Record<string, (picked: Record<string, string>) => SettingOptions> = {
  LODY_WORKSPACE: () => ({ options: [{ value: "ws-team", label: "团队" }, { value: "ws-own", label: "自己的", default: true }] }),
  LODY_MACHINE: (picked) =>
    !picked.LODY_WORKSPACE ? { problem: "failed", detail: "Choose LODY_WORKSPACE first." } : picked.LODY_WORKSPACE === "ws-team" ? { options: [{ value: "m-studio", label: "studio" }, { value: "m-build", label: "build (offline)" }] } : { options: [{ value: "m-laptop", label: "laptop" }] },
};

/** What a made-up source lists of plugins. */
const fixedPlugins = (source: string) => [
  { name: "lody", version: "0.2.0", description: "Hand work to Lody sessions on your computers and go on: the agent is told when a session is done, with its reply.", url: new URL("lody/", source).href },
  { name: "weather", version: "1.0.0", description: "天气：今天和接下来几天", url: new URL("weather/", source).href },
];

/** No daemon at all: what a phone that follows no computer yet reads. Nothing is there, and nothing can be asked. */
export function noDesk(): Desk {
  const none = async () => null;
  const refused = { ok: false as const, error: "no daemon", code: "not_found" as const };
  return {
    snapshot: () => null,
    link: () => "down",
    url: () => "",
    protocol: () => null,
    starting: () => null,
    start: () => null,
    replace: () => null,
    replacing: () => null,
    command: async () => refused,
    history: async () => [],
    search: none,
    attachment: none,
    memory: none,
    installPlan: none,
    models: none,
    diagnostics: none,
    backups: none,
    backup: none,
    actions: none,
    trust: none,
    options: none,
    fetch: async () => ({ error: "no daemon", reason: "no_daemon" }),
    piece: none,
    give: async () => refused,
    file: async () => refused,
    extensions: none,
    extension: async () => ({ error: "no daemon", reason: "no_daemon" }),
    close() {},
  };
}
