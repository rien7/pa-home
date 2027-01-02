// One personal agent, built on the kit as examples/personal-agent is, but
// keeping hold of what a desktop needs to show: the kit agent (activity,
// events), the crew plugin (a worker's plan and calls), the journal, the
// reminder store, the notes and the approvals.

import { join } from "node:path";
import type { AvailableInstallation, Runtime, SessionOptions } from "@botiverse/oar";
import type { HostTool, ServedMcpTools } from "@botiverse/oar/mcp";
import { createInbox, createMemoryStore, createSqliteStore, defaultAwaits, type Inbox, type Member } from "@rien7/agent/inbox";
import type { SqlDatabase } from "@rien7/agent/index";
import { type Agent, type AgentPlugin, askActions, createAgent, type InboxApprover, inboxApprove, memoryKv, type MountPoint, memoryTrust, postAs, prefixKv, sealedSecrets, sqliteKv, type TurnScope } from "@rien7/agent/kit";
import type { ToolPolicy } from "@rien7/agent/tools";
import { agentPeers } from "@rien7/agent/kit/agent-peers";
import { asks } from "@rien7/agent/kit/asks";
import { type CrewPlugin, crew } from "@rien7/agent/kit/crew";
import { type JournalPlugin, journal } from "@rien7/agent/kit/journal";
import { type MemoryPlugin, memory } from "@rien7/agent/kit/memory";
import { mcpPool } from "@rien7/agent/kit/external";
import { createMemoryStore as createNoteStore, createSqliteStore as sqliteNotes, type NamedSpace, narrowSpace, openMemory } from "@rien7/agent/memory";
import { kvReminderStore, type ReminderStore, reminders } from "@rien7/agent/kit/reminders";
import { oarAdapter } from "@rien7/agent/oar";
import { type ApprovalMode, type GivenPlugin, PROJECT_FIELD } from "../../protocol/src/index.ts";
import { approvalText, groupCallText, peersText, reminderText } from "./approval-text.ts";
import { groupsPlugin } from "./groups-plugin.ts";
import { type Attention, type AttentionDid, type AttentionSetup, createAttention } from "./attention.ts";
import type { Judge } from "@rien7/agent/judge";
import { larkEnv, larkNote } from "./lark-cli.ts";
import { type Channels, createChannels, type MessengerServers } from "./channels.ts";
import { type AgentPackages, createAgentPackages, wouldClash } from "./agent-packages.ts";
import { createPlugins, pluginOf, type Plugins } from "./plugins.ts";
import { pluginOfMember } from "./plugin-code.ts";
import type { Packages } from "./packages.ts";
import { type ToolOwners, toolOwners } from "./tool-owners.ts";
import type { Projects } from "./projects.ts";
import { createSignIns } from "./sign-ins.ts";
import { countUsage, type Usage } from "./usage.ts";
import { byMode, passOwn, SERVER, serveOwn } from "./own-tools.ts";
import { keptResults } from "./results.ts";
import { noteOfRun, sessions } from "./sessions.ts";
import { TODO } from "./todo-plugin.ts";
import { createRules, RULE_MEMBER, RULES, type Rules } from "./rules.ts";
import { homeHealth, selfPlugin } from "./self-plugin.ts";
import { machineZone } from "./settings.ts";

export const CHAT = "chat";

/** Who writes into the chat that the owner did something the agent is to know of (`HostedAgent.happened`). */
export const APP: Member = { id: "app", kind: "system", name: "app" };

/** The kit's plugins that file what they begin under a project, wherever that is. */
const LABELLED = ["reminders", "crew", RULES];
/** What the field that names a project says of itself; read by the model. */
const ABOUT_FIELD = "The project it is for, by name: `owner` (what is about the owner), `home` (your own), or one you have open.";

export interface HostedAgentOptions {
  id: string;
  name: string;
  owner: { id: string; name?: string };
  runtime: Runtime;
  installation: AvailableInstallation;
  /** `project`: the one it is a worker's task for. */
  sessionOptions(conversation: string, project?: string): SessionOptions;
  /** One database for what outlives the process; absent: memory. */
  db?: SqlDatabase;
  serve?: (o: { name: string; tools: HostTool[] }) => Promise<ServedMcpTools>;
  /** How to start this program as the served tools' stdio bridge, for a runtime that takes no MCP server with a credential (`mcp-bridge`). */
  bridge?: { command: string; args?: string[] };
  maxWorkers?: number;
  /** What every session is told of the owner; read again at each turn. */
  about?: () => string;
  /** What becomes of the runtime's own requests now. Absent: the owner is asked. */
  mode?: () => ApprovalMode;
  /** Seals its secrets. Absent: one of this run's own, so nothing secret outlives it. */
  key?: Uint8Array;
  /** Where files that came in are kept, and where it works. */
  files?: string;
  /** Where a tool's result too long to read at once is kept whole for it to read (`results.ts`). Absent: it reads the start alone. */
  results?: string;
  cwd?: string;
  /** The directories of its projects: the owner's conversation sends files from there too. */
  places?: () => string[];
  /** Under it each of its conversations with others than the owner has a directory to work in. Absent: there are none apart, it has the owner's alone. */
  apart?: string;
  servers?: MessengerServers;
  log?: (line: string) => void;
  /** Start it again, for its MCP servers as they are now. Absent: it is only opened, and connects to none. */
  reload?: () => void;
  /** How long a new MCP server is waited for. */
  tryMs?: number;
  /** The plugins of this machine. Absent: there are none. */
  installed?: Pick<Packages, "dir" | "trust" | "code" | "list">;
  /** Where the agent's plugins may keep things. */
  kept?: string;
  /** Nothing new is begun now, by it or its workers: what comes in is kept for later. */
  resting?: () => boolean;
  /** The notes it has beside its own, as they are now. */
  spaces?: () => readonly NamedSpace[];
  /** The owner's time zone, now. Absent: this machine's. */
  zone?: () => string;
  /** What judges what comes in, set now (`judge.ts`). Absent: nothing does. */
  judge?: () => { judge: Judge; id: string } | null;
  /** Within the owner's quiet hours: when they end. */
  quietUntil?: (now: number) => number | undefined;
  /** Out of the owner's quiet hours: when they next begin. */
  quietFrom?: (now: number) => number | undefined;
  /** It changed what it pays attention to itself: what that was before. */
  onAttention?: (was: AttentionSetup, did: AttentionDid) => void;
  /** What it works in, and what of its plugins hangs on each. */
  projects: Pick<Projects, "reach" | "all" | "called" | "mounted" | "hangsOn" | "unhang" | "own" | "ownOf" | "loseOwn" | "declare" | "shown" | "shownSpaces" | "shownList">;
  /** More plugins (tools of the host's own), given the agent's notes, which are there once it is set up, what it was given that can hang on projects, and whose of these a tool is; and policies over every kit call. */
  plugins?: (memory: MemoryPlugin, given: () => GivenPlugin[], whose: ToolOwners["whose"]) => AgentPlugin[];
  policies?: ToolPolicy<TurnScope>[];
}

export interface HostedAgent {
  id: string;
  name: string;
  owner: string;
  inbox: Inbox;
  kit: Agent;
  crew: CrewPlugin;
  journal: JournalPlugin;
  reminders: ReminderStore;
  /** What it does of itself when a time comes or something happens. */
  rules: Rules;
  /** What it is woken for, and from where. */
  attention: Attention;
  memory: MemoryPlugin;
  approvals: InboxApprover;
  /** The messengers and people it can be reached by. */
  channels: Channels;
  /** Its MCP servers. */
  servers: Plugins;
  /** The installed plugins it has. */
  packages: AgentPackages;
  usage: Usage;
  /** Hears what the messengers and the servers have to tell: an account, someone new, a message not sent, one that failed. */
  onChannels(listener: () => void): () => void;
  /** The runtime's requests nobody was asked about: they were for the agent's own tools. */
  passed(): Promise<ReadonlySet<string>>;
  start(): Promise<void>;
  /** The owner goes by another name now. */
  setOwnerName(name: string): Promise<void>;
  /** Writes into the chat what the owner did: that wakes it, or is there when it runs again. Several soon after one another are one turn. */
  happened(text: string, data: Record<string, unknown>): Promise<void>;
  /** What it works in may have changed, or what hangs there: the kit is told when it did. */
  projectsChanged(): void;
  /** What it was given that can hang on projects. */
  given(): GivenPlugin[];
  /** `resting` says otherwise now. */
  wake(): void;
  /** The owner says something in the chat; `files`: given first (`Channels.takeFile`), they go with it. */
  text(text: string, stream?: string, files?: readonly string[]): Promise<void>;
  close(): Promise<void>;
}

export async function hostAgent(o: HostedAgentOptions): Promise<HostedAgent> {
  const store = o.db ? sqliteKv({ db: o.db }) : memoryKv();
  const heard = new Set<() => void>();
  const secrets = sealedSecrets({ kv: prefixKv(store, "secrets/"), keys: [o.key ?? crypto.getRandomValues(new Uint8Array(32))] });
  const work = o.cwd ?? process.cwd();
  const channels = createChannels({
    agent: o.id,
    owner: o.owner.id,
    chat: CHAT,
    kv: prefixKv(store, "desk/channels/"),
    secrets,
    files: o.files ?? join(work, "files"),
    cwd: work,
    ...(o.places ? { places: o.places } : {}),
    ...(o.servers ? { servers: o.servers } : {}),
    onChange: () => {
      for (const l of heard) l();
    },
    // The owner's own conversation answers them there; what they said in the group is in their words.
    onOwnerCall(group, entry) {
      void postAs(inbox, CHAT, APP, { text: groupCallText(group.name, group.stream, entry.body.text), data: { group: group.stream, seq: entry.seq } }, undefined, { kind: "event" }).catch((e) => o.log?.(`[${o.id}] was not told of a call in ${group.stream}: ${e instanceof Error ? e.message : String(e)}`));
    },
    onContacts(gone) {
      const failed = (e: unknown) => o.log?.(`[${o.id}] its conversations were not taken as they are now: ${e instanceof Error ? e.message : String(e)}`);
      void kit.runsChanged().catch(failed);
      if (gone === undefined || !apart) return;
      void kit.forgetRun(gone).then(() => apart.forget(gone)).catch(failed);
    },
    log: (line) => o.log?.(`[${o.id}] ${line}`),
  });
  const inbox = createInbox({
    store: o.db ? createSqliteStore({ db: o.db }) : createMemoryStore(),
    actions: askActions,
    identify: (who) => channels.identify(who),
    route: (input) => channels.route(input),
    deliver: (out) => channels.deliver(out),
    // What the owner did in the app is no message: it is not shown as said by anyone, nor sent to a messenger. It waits for the agent like one. So does what a plugin's code tells it, and what a rule of its says.
    awaits: (e, stream, reader, replied) =>
      (e.kind === "event" && (e.author.id === APP.id || e.author.id === RULE_MEMBER.id || pluginOfMember(e.author) !== null) && e.author.kind === "system" && reader === o.id) ||
      (channels.awaits(e, stream, reader, replied) ?? defaultAwaits(e, stream, reader, replied)),
  });
  // The chat's members carry the names people go by now.
  const nameChat = async (owner: string | undefined) => {
    const was = await inbox.stream(CHAT);
    const members = [
      { id: o.owner.id, kind: "person" as const, ...(owner ? { name: owner } : {}) },
      { id: o.id, kind: "agent" as const, name: o.name },
    ];
    if (!was) return inbox.saveStream({ id: CHAT, kind: "chat", members, bindings: [] });
    const named = (id: string) => was.members.find((m) => m.id === id)?.name;
    if (members.every((m) => named(m.id) === m.name)) return;
    const others = was.members.filter((m) => !members.some((x) => x.id === m.id));
    await inbox.saveStream({ ...was, members: [...members, ...others] });
  };
  await nameChat(o.owner.name);

  const approvals = inboxApprove({ inbox, store: prefixKv(store, "approvals/"), text: approvalText(o.name, o.projects.called, (run) => apart?.known(run)) });
  await approvals.ready;
  const own = passOwn(byMode(approvals.approve, o.mode ?? (() => "ask")), prefixKv(store, "desk/"));

  const shared = {
    secrets,
    pool: mcpPool(),
    onChange: () => {
      for (const l of heard) l();
    },
    reload: o.reload ?? (() => {}),
    log: (line: string) => o.log?.(`[${o.id}] ${line}`),
  };
  const signIns = createSignIns(shared);
  const hangs = (plugin: GivenPlugin["plugin"]) => {
    const of = (name: string): GivenPlugin => ({ plugin, agent: o.id, name });
    return {
      on: (name: string) => o.projects.hangsOn(of(name)),
      unhang: (name: string) => o.projects.unhang(of(name)),
      own(name: string, project: string) {
        const own = o.projects.own(project, of(name));
        return own && own.values;
      },
      loseOwn: (name: string) => o.projects.loseOwn(of(name)),
      declare: (name: string, hidden: boolean) => o.projects.declare(of(name), hidden),
    };
  };
  const ofServers = hangs("server");
  const ofPackages = hangs("package");
  const servers = await createPlugins({
    ...shared,
    ...ofServers,
    signIns,
    kv: prefixKv(store, "desk/plugins/"),
    // Its tools are listed under its name, as the todos' are under theirs.
    clash: (name) => name === TODO || packages.uses(o.id).some((u) => wouldClash(u.package, name)),
    hangsOn(name) {
      const mounts = ofServers.on(name);
      return { mounts, used: o.projects.reach(o.id).some((p) => mounts.some((m) => m.project === p.id && !m.own?.lost)) };
    },
    ...(o.tryMs ? { tryMs: o.tryMs } : {}),
  });
  // Those it has on, by what their code says it tells of.
  const kinds = () =>
    packages.uses(o.id).flatMap((u) => {
      const events = u.on && u.problem !== "gone" ? o.installed?.list().find((p) => p.name === u.package)?.events : undefined;
      return events?.length ? [{ plugin: u.package, events }] : [];
    });
  const rules: Rules = createRules({
    inbox,
    kv: prefixKv(store, "desk/rules/"),
    chat: CHAT,
    zone: o.zone ?? machineZone,
    kinds,
    called: o.projects.called,
    onChange: shared.onChange,
    log: shared.log,
  });
  const attention = createAttention({
    name: o.name,
    owner: { id: o.owner.id, name: () => o.owner.name },
    agent: o.id,
    inbox,
    kv: prefixKv(store, "desk/attention/"),
    chat: CHAT,
    judge: o.judge ?? (() => null),
    quietUntil: o.quietUntil ?? (() => undefined),
    ...(o.quietFrom ? { quietFrom: o.quietFrom } : {}),
    zone: o.zone ?? machineZone,
    told: rules,
    timing: (plugin, kind) => kinds().find((k) => k.plugin === plugin)?.events.find((e) => e.kind === kind)?.at,
    situation: (which, signal) => packages.situation(which, signal),
    groups: () => channels.groups(),
    contactOf: (stream) => channels.contactOf(stream),
    contacts: () => channels.view(false).contacts.map((c) => c.name),
    kinds: () => kinds().map((k) => ({ plugin: k.plugin, events: k.events.map((e) => e.kind) })),
    onChange: shared.onChange,
    onSelf: (was, did) => o.onAttention?.(was, did),
    log: shared.log,
  });
  const packages: AgentPackages = await createAgentPackages({
    ...shared,
    signIns,
    // What no rule took is for its judge, when the plugin is on its list.
    // What says when it begins or is due is looked at then, whatever a rule did.
    emit: async (plugin, event) => {
      const told = await rules.emit(plugin, event);
      if (!told) return;
      if (!told.fired && !told.standing) await attention.heard(plugin, told.e);
      await attention.timed(told.e);
    },
    kv: prefixKv(store, "desk/packages/"),
    installed: o.installed ?? { dir: () => null, trust: memoryTrust(), code: async () => null, list: () => [] },
    chat: CHAT,
    dir: o.kept ?? join(work, "packages"),
    clash: (name) => servers.shapes().some((s) => wouldClash(s.name, name)),
    hangsOn: ofPackages.on,
    unhang: ofPackages.unhang,
    own: ofPackages.own,
    others: () => servers.shapes().flatMap((s) => (URL.canParse(s.at) ? [s.at] : [])),
    ...(o.tryMs ? { startMs: o.tryMs } : {}),
  });
  // Only an agent that runs has them.
  const mcp = o.reload ? servers.plugins() : [];
  const more = o.reload ? await packages.plugins() : { own: [], workers: [] };
  // Before every other, for the agent and each worker: while it says so, no entry wakes them or is told in a turn.
  const pokes = new Set<() => void>();
  const rest: AgentPlugin = {
    name: "rest",
    setup(ctx) {
      pokes.add(ctx.poke);
      ctx.signal.addEventListener("abort", () => pokes.delete(ctx.poke));
      return { classify: () => (o.resting?.() ? "parked" : undefined) };
    },
  };
  const given = [rest, ...mcp.map((s) => s.plugin), ...more.workers];
  /** What of these hangs on projects, by the kit's names for them. The workers' do not: a worker's call is for none. */
  const calls = toolOwners();
  const hanging = [
    ...mcp.map((s) => ({ kit: pluginOf(s.name), m: { plugin: "server" as const, agent: o.id, name: s.name }, plugin: s.plugin })),
    ...more.own.map((p) => ({ kit: p.name, m: { plugin: "package" as const, agent: o.id, name: p.name }, plugin: p })),
  ].map((x) => ({ ...x, plugin: calls.of(x.m, x.plugin) }));
  /** What it is to be given there cannot be read: it is not used there with what it has elsewhere. */
  const lost = (project: string, m: GivenPlugin) => o.projects.own(project, m)?.values === null;
  /** Every project there is: what the agent set or began for one keeps its name, whether or not it can still work there. */
  const points = (): MountPoint[] => {
    const mine = o.projects.reach(o.id);
    return [
      ...mine.map((p) => ({ ...p, plugins: [...LABELLED, ...hanging.filter((x) => o.projects.mounted(p.id, x.m) && !lost(p.id, x.m)).map((x) => x.kit)] })),
      ...o.projects.all().flatMap((p) => (mine.some((x) => x.id === p.id) ? [] : [{ id: p.id, name: o.projects.called(p.id)!, open: false, plugins: [] }])),
    ];
  };
  /** In a conversation with others: what is not private there, wherever that is. What it sets or begins is for no project. */
  const pointsApart = (): MountPoint[] => {
    const all = new Map<string, MountPoint & { plugins: string[] }>();
    for (const x of hanging)
      for (const p of o.projects.shown(o.id, x.m)) {
        if (lost(p.id, x.m)) continue;
        const at = all.get(p.id) ?? { ...p, plugins: [] };
        all.set(p.id, { ...at, plugins: [...at.plugins, x.kit] });
      }
    return [...all.values()];
  };
  const allPoints = () => JSON.stringify([points(), pointsApart(), o.projects.ownOf(o.id)]);
  let told = allPoints();

  const team = crew({ ...(o.maxWorkers ? { max: o.maxWorkers } : {}), worker: { plugins: given } });
  const turns = journal();
  // The host tells of the spaces itself, with what they are (`project-plugin.ts`).
  // Who it is never goes stale (`self-plugin.ts`).
  const notes: MemoryPlugin = memory({ space: openMemory({ store: o.db ? sqliteNotes({ db: o.db, space: o.id }) : createNoteStore(), policy: { health: homeHealth } }), ...(o.spaces ? { spaces: o.spaces, listSpaces: false } : {}),
    // In a conversation with others: the note about them, and what is not private to read. A note is private or not as it is now.
    forRun: (run) => {
      const mine = noteOfRun(run);
      const only = (key: string) => key === mine;
      return { space: narrowSpace(notes.space(), { read: only, write: only, entry: mine }), spaces: () => o.projects.shownSpaces(o.id) };
    },
  });
  const all = (): GivenPlugin[] => [
    ...servers.shapes().map(({ name }) => ({ plugin: "server" as const, agent: o.id, name })),
    ...packages.shapes().map(({ name }) => ({ plugin: "package" as const, agent: o.id, name })),
  ];
  /** What the owner goes by now: they may go by another name while it runs. */
  let ownerName = o.owner.name;
  const self = selfPlugin({ name: o.name, owner: () => ownerName, home: () => notes.space() });
  const due = kvReminderStore(prefixKv(store, "desk/"), "reminders");
  const hosts = o.plugins?.(notes, all, calls.whose) ?? [];
  const peers = agentPeers({ text: peersText });
  const remind = reminders({ store: due, text: (r, name) => reminderText(r.text, r.mount, name) });
  const choices = asks();
  const groups = groupsPlugin({ channels });
  const apart =
    o.apart === undefined
      ? null
      : sessions({
          runOf: channels.runOf,
          audience: channels.audience,
          // `host`: what it is told of the owner's time zone. No workers, and nobody else to write to.
          plugins: ["host", ...[notes, self, remind, choices, turns, peers, groups, attention.plugin, attention.watches, ...hosts, ...hanging.map((x) => x.plugin)].filter((p) => p.runs).map((p) => p.name)],
          chat: CHAT,
          dir: o.apart,
          ready: () => o.projects.shownList(o.id),
        });
  const kit: Agent = await createAgent({
    id: o.id,
    conversation: "lead",
    inbox,
    store,
    approve: own.approve,
    chat: CHAT,
    instructions: () => {
      const app = channels.larkApp();
      return [o.about?.(), app && larkNote(app)].filter(Boolean).join("\n\n");
    },
    runtime: oarAdapter({
      runtime: o.runtime,
      installation: o.installation,
      sessionOptions: (conversation, meta) => {
        const given = o.sessionOptions(conversation, (meta?.task as { mount?: string } | undefined)?.mount);
        // The app as it is when the session begins: `lark-cli` is that app.
        const app = channels.larkApp();
        return app ? { ...given, env: { ...given.env, ...larkEnv(app) } } : given;
      },
      serverName: SERVER,
      ...(o.serve ? { serve: serveOwn(o.serve) } : {}),
      ...(o.bridge ? { bridge: o.bridge } : {}),
    }),
    secrets,
    bridges: channels.bridges,
    bridging: { onError: channels.failed, ...(o.servers?.reconnectMs ? { reconnectMs: o.servers.reconnectMs } : {}) },
    // The owner is no contact of its own: their chat is always one it may write in, and so is a group it reads.
    writesTo: ({ stream, to, known }) => stream.id === CHAT || to.every((chat) => known(chat) || channels.ours(stream, chat)),
    files: channels.files,
    // The host's before the servers': what it asks about a call comes first, and the answer to that is the answer to the servers' own ask.
    plugins: [rest, notes, self, remind, rules.plugin, team, choices, turns, channels.contacts, peers, groups, attention.plugin, attention.watches, ...hosts, ...hanging.map((x) => x.plugin)],
    ...(apart ? { runs: apart.runs } : {}),
    mounts: { param: PROJECT_FIELD, about: ABOUT_FIELD, plugins: [...LABELLED, ...hanging.map((x) => x.kit)], points: (run) => (run === null ? points() : pointsApart()) },
    calls: { ...(o.policies?.length ? { policies: o.policies } : {}), ...(o.results ? { spill: keptResults({ dir: o.results }) } : {}) },
  });

  const usage = await countUsage({
    kv: prefixKv(store, "desk/usage/"),
    onChange: () => {
      for (const l of heard) l();
    },
  });
  kit.on(usage.hear);

  await channels.attach({ inbox, kit });
  servers.attach(kit);
  packages.attach(kit);
  const projectsChanged = () => {
    const now = allPoints();
    if (now === told) return;
    told = now;
    void kit.mountsChanged().catch((e) => o.log?.(`[${o.id}] what hangs on its projects was not taken: ${e instanceof Error ? e.message : String(e)}`));
  };
  // While it was put together.
  projectsChanged();

  return {
    id: o.id,
    name: o.name,
    owner: o.owner.id,
    inbox,
    kit,
    crew: team,
    journal: turns,
    reminders: due,
    rules,
    attention,
    memory: notes,
    approvals,
    passed: own.passed,
    channels,
    servers,
    packages,
    usage,
    onChannels(l) {
      heard.add(l);
      return () => heard.delete(l);
    },
    async start() {
      await kit.start();
      channels.start();
    },
    projectsChanged,
    given: all,
    wake: () => {
      for (const poke of pokes) poke();
    },
    setOwnerName: async (name) => {
      ownerName = name || undefined;
      await nameChat(name);
    },
    async text(text, stream = CHAT, files = []) {
      const attachments = files.length ? channels.keepGiven(files) : [];
      await inbox.append(stream, { author: o.owner.id, body: { text, ...(attachments.length ? { attachments } : {}) } }, { basis: null });
    },
    async happened(text, data) {
      await postAs(inbox, CHAT, APP, { text, data }, undefined, { kind: "event" });
    },
    async close() {
      channels.close();
      servers.close();
      packages.close();
      await kit.close();
      await usage.close();
      approvals.close();
    },
  };
}
