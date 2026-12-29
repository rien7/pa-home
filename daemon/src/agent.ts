// One personal agent, built on the kit as examples/personal-agent is, but
// keeping hold of what a desktop needs to show: the kit agent (activity,
// events), the crew plugin (a worker's plan and calls), the journal, the
// reminder store, the notes and the approvals.

import { join } from "node:path";
import type { AvailableInstallation, Runtime, SessionOptions } from "@botiverse/oar";
import type { HostTool, ServedMcpTools } from "@botiverse/oar/mcp";
import { createInbox, createMemoryStore, createSqliteStore, type Inbox } from "@rien7/agent/inbox";
import type { SqlDatabase } from "@rien7/agent/index";
import { type Agent, type AgentPlugin, askActions, createAgent, type InboxApprover, inboxApprove, memoryKv, prefixKv, sealedSecrets, sqliteKv, type TurnScope } from "@rien7/agent/kit";
import type { ToolPolicy } from "@rien7/agent/tools";
import { agentPeers } from "@rien7/agent/kit/agent-peers";
import { asks } from "@rien7/agent/kit/asks";
import { type CrewPlugin, crew } from "@rien7/agent/kit/crew";
import { type JournalPlugin, journal } from "@rien7/agent/kit/journal";
import { type MemoryPlugin, memory } from "@rien7/agent/kit/memory";
import { createSqliteStore as sqliteNotes } from "@rien7/agent/memory";
import { kvReminderStore, type ReminderStore, reminders } from "@rien7/agent/kit/reminders";
import { oarAdapter } from "@rien7/agent/oar";
import type { ApprovalMode } from "../../protocol/src/index.ts";
import { approvalText, peersText } from "./approval-text.ts";
import { type Channels, createChannels, type MessengerServers } from "./channels.ts";
import { createPlugins, type Plugins } from "./plugins.ts";
import { countUsage, type Usage } from "./usage.ts";
import { byMode, passOwn, SERVER, serveOwn } from "./own-tools.ts";

export const CHAT = "chat";

export interface HostedAgentOptions {
  id: string;
  name: string;
  owner: { id: string; name?: string };
  runtime: Runtime;
  installation: AvailableInstallation;
  sessionOptions(conversation: string): SessionOptions;
  /** One database for what outlives the process; absent: memory. */
  db?: SqlDatabase;
  serve?: (o: { name: string; tools: HostTool[] }) => Promise<ServedMcpTools>;
  maxWorkers?: number;
  /** What every session is told of the owner; read again at each turn. */
  about?: () => string;
  /** What becomes of the runtime's own requests now. Absent: the owner is asked. */
  mode?: () => ApprovalMode;
  /** Seals its secrets. Absent: one of this run's own, so nothing secret outlives it. */
  key?: Uint8Array;
  /** Where files that came in are kept, and where it works. */
  files?: string;
  cwd?: string;
  servers?: MessengerServers;
  log?: (line: string) => void;
  /** Start it again, for its MCP servers as they are now. Absent: it is only opened, and connects to none. */
  reload?: () => void;
  /** How long a new MCP server is waited for. */
  tryMs?: number;
  /** More plugins (tools of the host's own), and policies over every kit call. */
  plugins?: AgentPlugin[];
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
  memory: MemoryPlugin;
  approvals: InboxApprover;
  /** The messengers and people it can be reached by. */
  channels: Channels;
  /** Its MCP servers. */
  servers: Plugins;
  usage: Usage;
  /** Hears what the messengers and the servers have to tell: an account, someone new, a message not sent, one that failed. */
  onChannels(listener: () => void): () => void;
  /** The runtime's requests nobody was asked about: they were for the agent's own tools. */
  passed(): Promise<ReadonlySet<string>>;
  start(): Promise<void>;
  /** The owner goes by another name now. */
  setOwnerName(name: string): Promise<void>;
  /** The owner says something in the chat. */
  text(text: string, stream?: string): Promise<void>;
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
    ...(o.servers ? { servers: o.servers } : {}),
    onChange: () => {
      for (const l of heard) l();
    },
    log: (line) => o.log?.(`[${o.id}] ${line}`),
  });
  const inbox = createInbox({
    store: o.db ? createSqliteStore({ db: o.db }) : createMemoryStore(),
    actions: askActions,
    identify: (who) => channels.identify(who),
    route: (input) => channels.route(input),
    deliver: (out) => channels.deliver(out),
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

  const approvals = inboxApprove({ inbox, store: prefixKv(store, "approvals/"), text: approvalText(o.name) });
  await approvals.ready;
  const own = passOwn(byMode(approvals.approve, o.mode ?? (() => "ask")), prefixKv(store, "desk/"));

  const servers = await createPlugins({
    kv: prefixKv(store, "desk/plugins/"),
    secrets,
    onChange: () => {
      for (const l of heard) l();
    },
    reload: o.reload ?? (() => {}),
    log: (line) => o.log?.(`[${o.id}] ${line}`),
    ...(o.tryMs ? { tryMs: o.tryMs } : {}),
  });
  const mcp = o.reload ? await servers.plugin() : null;

  const team = crew({ ...(o.maxWorkers ? { max: o.maxWorkers } : {}), ...(mcp ? { worker: { plugins: [mcp] } } : {}) });
  const turns = journal();
  const notes = memory(o.db ? { store: sqliteNotes({ db: o.db, space: o.id }) } : {});
  const due = kvReminderStore(prefixKv(store, "desk/"), "reminders");
  const kit = await createAgent({
    id: o.id,
    conversation: "lead",
    inbox,
    store,
    approve: own.approve,
    chat: CHAT,
    ...(o.about ? { instructions: o.about } : {}),
    runtime: oarAdapter({
      runtime: o.runtime,
      installation: o.installation,
      declaration: o.runtime.sessionCapabilities?.(o.installation) ?? {},
      sessionOptions: o.sessionOptions,
      serverName: SERVER,
      ...(o.serve ? { serve: serveOwn(o.serve) } : {}),
    }),
    secrets,
    bridges: channels.bridges,
    bridging: { onError: channels.failed, ...(o.servers?.reconnectMs ? { reconnectMs: o.servers.reconnectMs } : {}) },
    // The owner is no contact of its own: their chat is always one it may write in.
    writesTo: ({ stream, to, known }) => stream.id === CHAT || to.every(known),
    files: channels.files,
    plugins: [notes, reminders({ store: due }), team, asks(), turns, channels.contacts, agentPeers({ text: peersText }), ...(mcp ? [mcp] : []), ...(o.plugins ?? [])],
    ...(o.policies?.length ? { calls: { policies: o.policies } } : {}),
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

  return {
    id: o.id,
    name: o.name,
    owner: o.owner.id,
    inbox,
    kit,
    crew: team,
    journal: turns,
    reminders: due,
    memory: notes,
    approvals,
    passed: own.passed,
    channels,
    servers,
    usage,
    onChannels(l) {
      heard.add(l);
      return () => heard.delete(l);
    },
    async start() {
      await kit.start();
      channels.start();
    },
    setOwnerName: async (name) => void (await nameChat(name)),
    async text(text, stream = CHAT) {
      await inbox.append(stream, { author: o.owner.id, body: { text } }, { basis: null });
    },
    async close() {
      channels.close();
      servers.close();
      await kit.close();
      await usage.close();
      approvals.close();
    },
  };
}
