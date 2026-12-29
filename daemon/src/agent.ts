// One personal agent, built on the kit as examples/personal-agent is, but
// keeping hold of what a desktop needs to show: the kit agent (activity,
// events), the crew plugin (a worker's plan and calls), the journal, the
// reminder store, the notes and the approvals.

import type { AvailableInstallation, Runtime, SessionOptions } from "@botiverse/oar";
import type { HostTool, ServedMcpTools } from "@botiverse/oar/mcp";
import { createInbox, createMemoryStore, createSqliteStore, type Inbox } from "@rien7/agent/inbox";
import type { SqlDatabase } from "@rien7/agent/index";
import { type Agent, type AgentPlugin, askActions, createAgent, type InboxApprover, inboxApprove, memoryKv, prefixKv, sqliteKv, type TurnScope } from "@rien7/agent/kit";
import type { ToolPolicy } from "@rien7/agent/tools";
import { asks } from "@rien7/agent/kit/asks";
import { type CrewPlugin, crew } from "@rien7/agent/kit/crew";
import { type JournalPlugin, journal } from "@rien7/agent/kit/journal";
import { type MemoryPlugin, memory } from "@rien7/agent/kit/memory";
import { createSqliteStore as sqliteNotes } from "@rien7/agent/memory";
import { kvReminderStore, type ReminderStore, reminders } from "@rien7/agent/kit/reminders";
import { oarAdapter } from "@rien7/agent/oar";
import { approvalText } from "./approval-text.ts";
import { passOwn, SERVER, serveOwn } from "./own-tools.ts";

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
  const inbox = createInbox({
    store: o.db ? createSqliteStore({ db: o.db }) : createMemoryStore(),
    actions: askActions,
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
  const own = passOwn(approvals.approve, prefixKv(store, "desk/"));

  const team = crew(o.maxWorkers ? { max: o.maxWorkers } : {});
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
    runtime: oarAdapter({
      runtime: o.runtime,
      installation: o.installation,
      declaration: o.runtime.sessionCapabilities?.(o.installation) ?? {},
      sessionOptions: o.sessionOptions,
      serverName: SERVER,
      ...(o.serve ? { serve: serveOwn(o.serve) } : {}),
    }),
    plugins: [notes, reminders({ store: due }), team, asks(), turns, ...(o.plugins ?? [])],
    ...(o.policies?.length ? { calls: { policies: o.policies } } : {}),
  });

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
    start: () => kit.start(),
    setOwnerName: async (name) => void (await nameChat(name)),
    async text(text, stream = CHAT) {
      await inbox.append(stream, { author: o.owner.id, body: { text } }, { basis: null });
    },
    async close() {
      await kit.close();
      approvals.close();
    },
  };
}
