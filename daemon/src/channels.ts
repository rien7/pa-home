// The ways to reach one agent from outside the app: its Telegram bot, a bot in
// the owner's WeChat, the bot of a Feishu or Lark app, and the people and
// agents it knows there.
//
// - The owner has one conversation with an agent, wherever they write. Their
//   chat in a messenger is bound to the app's chat, and what the agent says
//   goes to the messenger they wrote in last.
// - Who is the owner in Telegram is settled by a code only the app shows: the
//   link that carries it opens the bot, and pressing Start there sends it back.
//   In Lark the owner sends the code to the bot themselves. In WeChat it is
//   whoever scanned the code.
// - Anyone can find a bot. Who is not a contact is noted down for the owner,
//   and never reaches the agent.
// - Tokens are sealed in the agent's own database (`secrets`), with a key that
//   is not in it, so an export of the agent does not carry them.

import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type Attachment, type Binding, type Deliver, defaultAwaits, type Entry, findAttachment, type Identify, type Inbox, type InboxFiles, type IngestInput, type Member, type Route, type Stream } from "@rien7/agent/inbox";
import type { Bridge } from "@rien7/agent/inbox/bridges";
import { type Fetch, fetchPublicFile, type InboundFile, MessengerError, type MessengerErrorCode, type MessengerFiles, type SessionState } from "@rien7/agent/bridges/messenger";
import { type LarkAccount, type LarkBridge, larkBot, larkBridge, larkSetupUrl } from "@rien7/agent/bridges/lark";
import { type TelegramBridge, telegramBot, telegramBridge, telegramPeer } from "@rien7/agent/bridges/telegram";
import { type WechatAccount, type WechatBridge, wechatBridge, type WechatLogin, wechatLogin } from "@rien7/agent/bridges/wechat";
import type { Agent, KeyValue, SecretStore } from "@rien7/agent/kit";
import { type Contact, type Contacts, contacts } from "@rien7/agent/kit/contacts";
import { ffmpegPcm, type Pcm } from "./lark-cli.ts";
import { type BridgeConnection, type BridgeKind, type BridgeView, type ContactSpec, type ContactView, FILE_MAX, FILE_PIECE, FILES_MAX, type GroupMode, type GroupView, type LarkRegion, type StrangerView } from "../../protocol/src/index.ts";
import { messengerWords } from "./approval-text.ts";
import { contactNote } from "./contact-notes.ts";
import { type Audience, audienceIn, runOfContact, runOfGroup } from "./sessions.ts";
import { Refused } from "./refused.ts";

export const BRIDGES = ["telegram", "wechat", "lark"] as const satisfies readonly BridgeKind[];

/** How many people who wrote without being known are kept, and how much of what they said. */
const STRANGERS = 20;
const STRANGER_TEXT = 200;
/** Sending is tried soon after something is said, and again this often for what waits for its next try. */
const SYNC_MS = 10_000;
/** The owner who wrote in the app this long ago is still there: what answers them is read there, not sent to a messenger too. */
const AT_APP_MS = 30 * 60_000;

/** Stand-ins for the platforms' servers, for tests. */
export interface MessengerServers {
  telegram?: { baseUrl?: string; fetch?: Fetch; pollSeconds?: number };
  wechat?: { baseUrl?: string; cdnUrl?: string; fetch?: Fetch; gapMs?: number };
  /** `transcribe`: instead of ffmpeg's, where there is one. */
  lark?: { baseUrl?: string; fetch?: Fetch; transcribe?: Pcm | null };
  reconnectMs?: readonly number[];
  emptyPollGapMs?: number;
}

export interface ChannelsOptions {
  agent: string;
  owner: string;
  /** The stream of the owner's conversation with it. */
  chat: string;
  /** Where it keeps what is no secret. */
  kv: KeyValue;
  secrets: SecretStore;
  /** Where files that came in are kept. */
  files: string;
  /** Where the agent works: it may send files from here. */
  cwd: string;
  /** Where else what it sends to anyone may be from, as it is now: the directories of its projects. */
  places?: () => string[];
  servers?: MessengerServers;
  onChange: () => void;
  /** Who is a contact changed, or a group's conversation is otherwise now; `gone`: the conversation of one that was removed. */
  onContacts?: (gone?: string) => void;
  /** The owner called the agent in a group: that is for their own conversation, which answers there. */
  onOwnerCall?: (group: GroupInfo, entry: Entry) => void;
  log: (line: string) => void;
  now?: () => number;
}

interface TelegramAccount {
  token: string;
  bot: { id: string; username: string | null; name: string | null };
}

interface LarkKept {
  app: LarkAccount;
  bot: { id: string; name: string | null };
}

/** The owner's own chat on a bridge. */
interface OwnerChat {
  id: string;
  chat: string;
}

type Stranger = Omit<StrangerView, "agent">;

/** One of the groups it is in, as a conversation of its own. */
export interface GroupInfo {
  stream: string;
  bridge: BridgeKind;
  chat: string;
  /** A topic in it. */
  thread?: string;
  /** What it is called there; absent: not known. */
  name?: string;
  mode: GroupMode;
  /** Who wrote there, but for the owner and the agent: by name. */
  people: string[];
  /** When something was last said there. */
  at?: number;
}

/** A group that is no longer read: where it was. */
interface Stopped {
  stream: string;
  bindings: Binding[];
}

export interface Channels {
  /** For `createAgent`: always there, idle without an account, so connecting needs no restart. */
  bridges: readonly Bridge[];
  contacts: Contacts;
  /** For `createInbox`. */
  identify: Identify;
  route: Route;
  deliver: Deliver;
  /** Files the agent sends and opens. */
  files: InboxFiles;
  /** A piece of a file the owner gives in the app. Whole, it waits apart (where the agent cannot send it) for the message it goes with. */
  takeFile(piece: { id?: string; from: number; size: number; name?: string; type?: string; bytes: Uint8Array }): { id: string };
  /** Files given whole, kept as those that came in are: the attachments of the owner's message. Refuses one not given or not whole. */
  keepGiven(ids: readonly string[]): Attachment[];
  /** Takes the accounts up. `kit` and `inbox` are what it was built into. */
  attach(o: { inbox: Inbox; kit: Agent }): Promise<void>;
  /** The agent runs: what is due is sent. */
  start(): void;
  close(): void;
  /** A bridge could not go on (`RunBridgesOptions.onError`). */
  failed(bridge: string, error: unknown): void;
  view(live: boolean): { bridges: BridgeView[]; contacts: ContactView[]; strangers: StrangerView[]; groups: GroupView[] };
  /** Whose bot (Telegram) or app (Lark) it is here, to tell two agents with one apart. */
  bot(bridge: "telegram" | "lark"): string | null;
  /** The Feishu or Lark app it has, while it has one. */
  larkApp(): LarkAccount | null;
  /** Whose conversation a stream is, when it is a contact's. */
  contactOf(stream: string): string | null;
  /** Which of the agent's conversations a stream is of (`sessions.ts`); null: the owner's. */
  runOf(stream: Stream): string | null;
  /** Whether a group is the stream's own: what is said in it is said there. */
  ours(stream: Stream, chat: Binding): boolean;
  /** Whom one beside the owner's is with; null: with nobody it may answer. */
  audience(run: string): Promise<Audience | null>;
  /** Whether a message in a group waits on the agent; undefined: elsewhere, as any entry (`defaultAwaits`). */
  awaits(entry: Entry, stream: Stream, reader: string, replied?: Entry): boolean | undefined;
  /** The groups it reads, newest first. */
  groups(): GroupInfo[];
  /** `off`: it is no longer read, until the owner calls the agent there again. */
  setGroup(stream: string, mode: GroupMode | "off"): Promise<void>;
  /** Whose token it is; refuses one that Telegram does. */
  checkTelegram(token: string): Promise<TelegramAccount>;
  useTelegram(account: TelegramAccount): Promise<void>;
  /** Whose app it is; refuses one that the platform does. */
  checkLark(given: { appId: string; appSecret: string; region: LarkRegion }): Promise<LarkKept>;
  useLark(kept: LarkKept): Promise<void>;
  loginWechat(): Promise<void>;
  enterCode(code: string): void;
  cancelLogin(): void;
  retry(bridge: BridgeKind): void;
  disconnect(bridge: BridgeKind): Promise<void>;
  saveContact(spec: ContactSpec): Promise<void>;
  removeContact(name: string): Promise<void>;
  forgetStranger(bridge: BridgeKind, id: string): Promise<void>;
  /** The owner looked at what two agents say to each other: they may go on. */
  letGoOn(name: string): Promise<void>;
}

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
const codeOf = (reason: string | undefined): MessengerErrorCode => {
  const c = (reason ?? "").split(":")[0];
  return c === "disconnected" || c === "window_closed" || c === "refused" ? c : "unavailable";
};
/** Whether a bridge is one of the messengers here. */
export const isKind = (id: string): id is BridgeKind => (BRIDGES as readonly string[]).includes(id);

/** Of a kept file's own name, after what tells it from others. */
const NAME_BYTES = 200;

export function createChannels(o: ChannelsOptions): Channels {
  const now = o.now ?? Date.now;
  const { servers = {} } = o;
  // A contact begins a group's conversation as the owner does: by calling the agent there, where it is still read.
  const book = contacts({ starts: (i) => !isGroup(i) || (toAgent(i.mentions) && !isStopped(i)) });
  let inbox: Inbox | null = null;
  let kit: Agent | null = null;
  let telegram: TelegramAccount | null = null;
  let wechat: WechatAccount | null = null;
  let owners: Partial<Record<BridgeKind, OwnerChat>> = {};
  let strangers: Stranger[] = [];
  /** Groups that decide themselves whether to answer, by stream; the rest answer when called. */
  let modes: Record<string, GroupMode> = {};
  let stopped: Stopped[] = [];
  /** The groups' streams as they were last seen, and when something was said there. */
  const seen = new Map<string, { stream: Stream; at?: number }>();
  let lark: LarkKept | null = null;
  /** What the link to the bot carries, until the owner pressed Start. */
  let code: string | null = null;
  /** What the owner sends the Lark bot, until they did. */
  let larkCode: string | null = null;
  let login: WechatLogin | null = null;
  const unsent = new Map<BridgeKind, { at: number; why: MessengerErrorCode; said?: string }>();
  let closed = false;

  const known = (bridge: string, id: string) => (isKind(bridge) && owners[bridge]?.id === id) || book.list().some((c) => c.identities.some((i) => i.bridge === bridge && i.id === id));

  /**
   * The file as it is on disk, when the agent may send it: one of its own, not
   * hidden. It names the file, and what it read may have told it which.
   */
  const sendable = (named: string, places: string[] = []): string | null => {
    try {
      const path = realpathSync(named.startsWith("file://") ? fileURLToPath(named) : resolve(o.cwd, named));
      const own = [o.files, o.cwd, ...places].some((dir) => {
        if (!existsSync(dir)) return false;
        const inside = relative(realpathSync(dir), path);
        return !!inside && !inside.split(sep).some((part) => part.startsWith("."));
      });
      return own && statSync(path).isFile() ? path : null;
    } catch {
      return null;
    }
  };

  /** One of those that are kept, by where it was put, which may be a link to where it is; null: it is elsewhere. */
  const inFiles = (path: string): string | null => {
    if (!existsSync(o.files)) return null;
    const inside = relative(realpathSync(o.files), path);
    return inside.split(sep)[0] === ".." ? null : join(o.files, inside);
  };
  /** Its end, where it says what kind of file it is: a disk takes 255 bytes for a name, and a Chinese character is three. */
  const plainName = (name: string, or: string) => {
    const chars = [...name.replace(/[^\p{L}\p{N}._ -]+/gu, "_").replace(/^\.+/, "")];
    let from = chars.length;
    for (let left = NAME_BYTES; from > 0 && (left -= Buffer.byteLength(chars[from - 1]!)) >= 0; ) from--;
    return chars.slice(from).join("") || or;
  };
  /** By what tells it from others, so that what is there already is the same. */
  const pathFor = (key: string | Uint8Array, name: string) => join(o.files, `${createHash("sha256").update(key).digest("hex").slice(0, 16)}-${name}`);
  const putFile = (path: string, bytes: Uint8Array) => {
    mkdirSync(o.files, { recursive: true, mode: 0o700 });
    writeFileSync(path, bytes, { mode: 0o600 });
  };
  const keepFile = (bytes: Uint8Array, name: string): string => {
    const path = pathFor(bytes, plainName(name, "file"));
    if (!existsSync(path)) putFile(path, bytes);
    return path;
  };

  // What the owner gives in the app waits here, in a hidden folder (so not one the agent may send), until its message: gone when the daemon starts again.
  const coming = join(o.files, ".coming");
  rmSync(coming, { recursive: true, force: true });
  const given = new Map<string, { name: string; type?: string; size: number; at: number }>();
  const comingPath = (id: string) => join(coming, id);
  const takeFile: Channels["takeFile"] = ({ id, from, size, name, type, bytes }) => {
    const wrong = (what: string) => new Refused("invalid", what);
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(size) || from < 0 || !bytes.length || bytes.length > FILE_PIECE || from + bytes.length > size) throw wrong("not a piece");
    if (size > FILE_MAX) throw new Refused("too_much", `more than ${FILE_MAX >> 20} MB`);
    if (!from) {
      if (id) throw wrong("a first piece has no id");
      if (!name?.trim()) throw wrong("a file has a name");
      // Those never sent with a message are forgotten after a day.
      for (const [k, f] of given) if (now() - f.at > 86_400_000) forgetGiven(k);
      const fresh = crypto.randomUUID();
      mkdirSync(coming, { recursive: true, mode: 0o700 });
      writeFileSync(comingPath(fresh), bytes, { mode: 0o600 });
      given.set(fresh, { name: name.trim().slice(0, 255), ...(type ? { type: type.slice(0, 100) } : {}), size, at: now() });
      return { id: fresh };
    }
    const f = id && /^[0-9a-f-]{36}$/.test(id) ? given.get(id) : undefined;
    if (!f || f.size !== size || !existsSync(comingPath(id!)) || statSync(comingPath(id!)).size !== from) throw wrong("not the next piece");
    appendFileSync(comingPath(id!), bytes);
    return { id: id! };
  };
  const forgetGiven = (id: string) => {
    given.delete(id);
    rmSync(comingPath(id), { force: true });
  };
  const keepGiven: Channels["keepGiven"] = (ids) => {
    if (ids.length > FILES_MAX) throw new Refused("too_much", `more than ${FILES_MAX} files`);
    const whole = ids.map((id) => {
      const f = given.get(id);
      if (!f || !existsSync(comingPath(id)) || statSync(comingPath(id)).size !== f.size) throw new Refused("not_found", "a file was not given whole");
      return { id, ...f };
    });
    return whole.map((f) => {
      const path = keepFile(readFileSync(comingPath(f.id)), f.name);
      forgetGiven(f.id);
      return { name: f.name, uri: pathToFileURL(path).href, size: f.size, ...(f.type ? { mediaType: f.type } : {}) };
    });
  };

  const files = (bridge: BridgeKind): MessengerFiles => ({
    async save(file: InboundFile): Promise<Attachment | null> {
      // Files are offered before anyone asked who sent them.
      if (!known(bridge, file.from)) return null;
      const name = plainName(file.name ?? file.kind, file.kind);
      const path = pathFor(file.key, name);
      if (!existsSync(path)) putFile(path, await file.bytes());
      return { name: file.name ?? name, uri: pathToFileURL(path).href, ...(file.mediaType ? { mediaType: file.mediaType } : {}), ...(file.size ? { size: file.size } : {}) };
    },
    async open(a: Attachment) {
      if (a.uri.startsWith("https://")) return fetchPublicFile(a.uri);
      const path = sendable(a.uri);
      if (!path) throw new Error(`${a.name} is not a file the agent may send`);
      return { bytes: new Uint8Array(await readFile(path)), ...(a.mediaType ? { mediaType: a.mediaType } : {}) };
    },
  });

  const shared = (bridge: BridgeKind) => ({
    files: files(bridge),
    text: messengerWords,
    ...(servers.emptyPollGapMs ? { emptyPollGapMs: servers.emptyPollGapMs } : {}),
    onSession: (state: SessionState, problem: string | null) => {
      if (state === "expired") o.log(`${bridge}: the account was refused${problem ? ` (${problem})` : ""}`);
      o.onChange();
    },
    onError: (e: unknown) => o.log(`${bridge}: ${text(e)}`),
  });
  const tg: TelegramBridge = telegramBridge({
    ...shared("telegram"),
    token: null,
    // Who may write is decided by `identify` and `route`.
    from: "anyone",
    ...servers.telegram,
  });
  const wx: WechatBridge = wechatBridge({
    ...shared("wechat"),
    account: null,
    ...(servers.wechat?.cdnUrl ? { cdnUrl: servers.wechat.cdnUrl } : {}),
    ...(servers.wechat?.fetch ? { fetch: servers.wechat.fetch } : {}),
  });
  const { transcribe = ffmpegPcm(), ...larkServers } = servers.lark ?? {};
  const lk: LarkBridge = larkBridge({
    ...shared("lark"),
    account: null,
    // Who may write is decided by `identify` and `route`.
    from: "anyone",
    ...(transcribe ? { transcribe } : {}),
    ...larkServers,
  });

  const keepStrangers = () => o.kv.put("strangers", strangers);
  /** Someone the agent does not know wrote to it: the owner sees who, and may make them a contact. */
  const noteStranger = (bridge: BridgeKind, who: Member, said: string) => {
    const was = strangers.find((s) => s.bridge === bridge && s.id === who.id);
    strangers = [
      { bridge, id: who.id, ...(who.name ? { name: who.name } : {}), text: said.slice(0, STRANGER_TEXT), at: now(), times: (was?.times ?? 0) + 1 },
      ...strangers.filter((s) => s !== was),
    ].slice(0, STRANGERS);
    void keepStrangers().catch((e) => o.log(`noting who wrote: ${text(e)}`));
    o.onChange();
  };

  /** The owner's chat there becomes the one the app shows. */
  const bind = async (bridge: BridgeKind, who: OwnerChat) => {
    owners = { ...owners, [bridge]: who };
    await o.kv.put("owners", owners);
    const st = await inbox?.stream(o.chat);
    if (st) await inbox!.saveStream({ ...st, bindings: [...st.bindings.filter((b) => b.bridge !== bridge), { bridge, chat: who.chat }] });
    strangers = strangers.filter((s) => s.bridge !== bridge || s.id !== who.id);
    await keepStrangers();
    o.onChange();
  };
  const unbind = async (bridge: BridgeKind) => {
    const { [bridge]: _, ...rest } = owners;
    owners = rest;
    await o.kv.put("owners", owners);
    const st = await inbox?.stream(o.chat);
    if (st) await inbox!.saveStream({ ...st, bindings: st.bindings.filter((b) => b.bridge !== bridge) });
  };

  const newCode = async () => {
    code = randomBytes(18).toString("base64url");
    await o.kv.put("code", code);
  };
  /** Typed or pasted into a chat: letters and digits only, and short. */
  const newLarkCode = async () => {
    larkCode = `pa-${randomBytes(9).toString("base64url").replace(/[-_]/g, "x")}`;
    await o.kv.put("lark_code", larkCode);
  };

  let due: ReturnType<typeof setTimeout> | null = null;
  let tick: ReturnType<typeof setInterval> | null = null;
  let running = false;
  const sync = async () => {
    if (!running || closed || (!telegram && !wechat && !lark)) return;
    await kit?.sync().catch((e) => o.log(`sending: ${text(e)}`));
  };
  const soon = () => {
    due ??= setTimeout(() => {
      due = null;
      void sync();
    }, 50);
  };
  let off = () => {};

  const setWechat = async (account: WechatAccount) => {
    await o.secrets.set("wechat", account);
    wechat = account;
    unsent.delete("wechat");
    wx.use(account);
    await bind("wechat", { id: `wechat:${account.ownerUserId}`, chat: account.ownerUserId });
  };

  /** Telegram gives a group an id below zero, Lark one of its own (`oc_…`); WeChat has private chats alone. */
  const isGroup = (b: { bridge: string; chat: string }) => (b.bridge === "telegram" && b.chat.startsWith("-")) || (b.bridge === "lark" && b.chat.startsWith("oc_"));
  /** By their name, or as the stranger they were when they first wrote there. */
  /** Another bot's id, by its @username, asked of Telegram with the agent's own bot. */
  async function botId(username: string): Promise<string> {
    if (!telegram) throw new Refused("unsupported", "connect a Telegram bot first", "bot");
    try {
      const { id } = await telegramPeer(telegram.token, username, servers.telegram);
      if (id === telegram.bot.id) throw new Refused("invalid", "that is this agent's own bot", "bot");
      return id;
    } catch (e) {
      if (!(e instanceof MessengerError)) throw e;
      if (e.code === "window_closed") throw new Refused("not_found", `Telegram knows no ${username}`, "bot");
      if (e.code === "refused") throw new Refused("invalid", text(e), "bot");
      throw new Refused("unreachable", text(e), "bot");
    }
  }
  const isContact = (m: { id: string }) => book.list().some((c) => c.name === m.id || c.identities.some((i) => i.id === m.id));
  /** The owner, or what is no person there. */
  const isOurs = (m: Stream["members"][number]) => m.id === o.owner || m.id === o.agent || m.kind === "system";
  const hasContact = (members: Stream["members"]) => members.some(isContact);
  const inGroup = (stream: Stream) => stream.bindings.length > 0 && stream.bindings.every(isGroup);
  const sameChat = (a: { bridge: string; chat: string; thread?: string }, b: { bridge: string; chat: string; thread?: string }) => a.bridge === b.bridge && a.chat === b.chat && a.thread === b.thread;
  const isStopped = (at: { bridge: string; chat: string; thread?: string }) => stopped.some((x) => x.bindings.some((b) => sameChat(b, at)));
  const keepGroups = () => o.kv.put("groups", { modes, stopped });
  const infoOf = ({ stream, at }: { stream: Stream; at?: number }): GroupInfo | null => {
    const b = stream.bindings[0];
    if (!b || !isKind(b.bridge)) return null;
    return {
      stream: stream.id,
      bridge: b.bridge,
      chat: b.chat,
      ...(b.thread === undefined ? {} : { thread: b.thread }),
      ...(stream.title ? { name: stream.title } : {}),
      mode: modes[stream.id] ?? "called",
      people: stream.members.filter((m) => !isOurs(m)).map((m) => m.name ?? m.id),
      ...(at === undefined ? {} : { at }),
    };
  };
  const groupsNow = () => [...seen.values()].flatMap((x) => (inGroup(x.stream) ? [infoOf(x)!].filter(Boolean) : [])).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  /** What names the bot: the bridge says it mentions the agent. */
  const toAgent = (mentions: readonly string[] | undefined) => mentions?.includes(o.agent) ?? false;
  /** Whose each stream was when something was last said in it. */
  const ran = new Map<string, string | null>();
  // Whose a conversation is goes by where it is, never by who has spoken there: everyone in a group reads what is said in it.
  const runOf = (stream: Stream): string | null => {
    if (stream.id === o.chat) return null;
    // One that is not read any more stays the group's, and wakes nobody.
    if (stopped.some((x) => x.stream === stream.id)) return runOfGroup(stream.id);
    if (!stream.bindings.length) return null;
    if (inGroup(stream)) return runOfGroup(stream.id);
    // A private chat has the id of who is in it.
    const c = book.list().find((c) => stream.bindings.some((b) => c.identities.some((i) => i.bridge === b.bridge && i.id === `${b.bridge}:${b.chat}`)));
    if (c) return runOfContact(c.name);
    // With someone who is no contact any more: nobody's, so they do not wake the owner's.
    return runOfGroup(stream.id);
  };

  const groupId = (input: IngestInput) => ["group", input.bridge, input.chat, ...(input.thread === undefined ? [] : [input.thread])].join(":");
  /** The owner begins reading a group, or a topic in one, again if it was stopped. */
  const startGroup = (input: IngestInput): Stream => {
    const id = groupId(input);
    if (stopped.some((x) => x.stream === id || x.bindings.some((b) => sameChat(b, input)))) {
      stopped = stopped.filter((x) => x.stream !== id && !x.bindings.some((b) => sameChat(b, input)));
      void keepGroups().catch((e) => o.log(`keeping the groups: ${text(e)}`));
    }
    return { id, kind: "chat", ...(input.chatName ? { title: input.chatName } : {}), members: [{ id: o.agent, kind: "agent" }, { id: o.owner, kind: "person" }], bindings: [] };
  };
  /** A topic begun in a group that is read as a whole: read too, and answered as the group is. Else nothing. */
  const topicOf = (input: IngestInput): Stream | null => {
    const whole = [...seen.values()].find((x) => x.stream.bindings.some((b) => b.bridge === input.bridge && b.chat === input.chat && b.thread === undefined));
    const id = groupId(input);
    if (!whole || stopped.some((x) => x.stream === id)) return null;
    if (modes[whole.stream.id] === "self" && modes[id] !== "self") {
      modes = { ...modes, [id]: "self" };
      void keepGroups().catch((e) => o.log(`keeping the groups: ${text(e)}`));
    }
    return { id, kind: "chat", ...(input.chatName ? { title: input.chatName } : {}), members: [{ id: o.agent, kind: "agent" }], bindings: [] };
  };

  /** Someone called the agent in a group: the owner is answered by their own conversation, a stranger only noted. */
  const calledThere = async (st: Stream, en: Entry) => {
    const replied = en.replyTo === undefined ? undefined : (await inbox?.history(st.id, { after: en.replyTo - 1, before: en.replyTo + 1, limit: 1 }))?.[0];
    if (!toAgent(en.mentions) && replied?.author.id !== o.agent) return;
    const group = infoOf({ stream: st });
    if (en.author.id === o.owner) return group && o.onOwnerCall?.(group, en);
    if (!isOurs(en.author) && !isContact(en.author)) noteStranger(en.via as BridgeKind, en.author, en.body.text.trim());
  };

  return {
    takeFile,
    keepGiven,
    bridges: [tg, wx, lk],
    contacts: book,

    identify: (who) => (isKind(who.bridge) && owners[who.bridge]?.id === who.id ? { id: o.owner, kind: "person" } : null),

    route: (input: IngestInput) => {
      const { bridge } = input;
      if (!isKind(bridge) || input.author.kind !== "person") return null;
      const group = isGroup({ bridge, chat: input.chat });
      // The owner added the bot to a group: it is read from now on, as if they had called it there.
      if (input.added) return group && input.author.id === o.owner && input.thread === undefined ? startGroup(input) : null;
      if ((input.kind ?? "message") !== "message") return null;
      const said = input.body.text.trim();
      // A private chat has the id of who is in it. A code sent in a group is anyone's to read.
      const alone = input.author.id === `${bridge}:${input.chat}`;
      if (alone && bridge === "telegram" && code && said === `/start ${code}`) {
        code = null;
        // After this message is done with: the stream it changes is the inbox's.
        setTimeout(() => void Promise.all([o.kv.put("code", undefined), bind("telegram", { id: input.author.id, chat: input.chat })]).catch((e) => o.log(`linking: ${text(e)}`)));
        return null;
      }
      if (alone && bridge === "lark" && larkCode && said === larkCode) {
        larkCode = null;
        setTimeout(() => void Promise.all([o.kv.put("lark_code", undefined), bind("lark", { id: input.author.id, chat: input.chat })]).catch((e) => o.log(`linking: ${text(e)}`)));
        return null;
      }
      // A group (or a topic in one) is read once the owner calls the agent there, even after it was stopped: from then on all that is said in it. What came before is not kept.
      // In a group that is read as a whole, a topic begun there is read too, as a conversation of its own that is as the group is.
      if (group && !toAgent(input.mentions)) return input.thread === undefined ? null : topicOf(input);
      if (group && input.author.id === o.owner) return startGroup(input);
      // A contact's chats are the contacts' own to begin (`starts`). Anyone else who calls it is noted, in a group as in a private chat.
      if (!isContact(input.author) && (alone || group)) noteStranger(bridge, input.author, said);
      return null;
    },

    async deliver({ entry, stream, from, recent }) {
      if (entry.kind === "event") return [];
      const others = stream.bindings.filter((b) => !from || b.bridge !== from.bridge || b.chat !== from.chat || b.thread !== from.thread);
      if (stream.id !== o.chat || others.length === 0) return others;
      // What the owner says is not said again to them by the bot.
      if (entry.author.id === o.owner) return [];
      // It goes where the owner last wrote: in the app a while ago, only there; else to the messenger they wrote in last.
      const said = (await recent(100)).filter((e) => e.author.id === o.owner && e.kind === "message");
      if (said[0] && !said[0].via && Date.parse(entry.at) - Date.parse(said[0].at) < AT_APP_MS) return [];
      const last = said.find((e) => e.via)?.via;
      return [others.find((b) => b.bridge === last) ?? others[0]!];
    },

    files: {
      async attach(named, reader, { inbox, run }) {
        const path = sendable(named, run === undefined ? o.places?.() : []);
        if (!path) return null;
        // What was sent stays as it was then: a file it works on is kept as a copy, whatever is made of it later.
        if (run === undefined) return { name: basename(path), uri: pathToFileURL(inFiles(path) ?? keepFile(await readFile(path), basename(path))).href, size: statSync(path).size };
        // In a conversation with others, what is in it already, and nothing else of this machine.
        const kept = inFiles(path);
        const uri = kept && pathToFileURL(kept).href;
        return uri ? findAttachment(inbox, reader, (a) => a.uri === uri) : null;
      },
      open: async (a) => sendable(a.uri),
    },

    async attach(into) {
      inbox = into.inbox;
      kit = into.kit;
      const read = <T>(key: string) => o.secrets.get(key).catch((e) => void o.log(`${key}: what is kept does not open (${text(e)}); connect it again`)) as Promise<T | undefined>;
      telegram = (await read<TelegramAccount>("telegram")) ?? null;
      wechat = (await read<WechatAccount>("wechat")) ?? null;
      lark = (await read<LarkKept>("lark")) ?? null;
      owners = ((await o.kv.get("owners")) as typeof owners | undefined) ?? {};
      strangers = ((await o.kv.get("strangers")) as Stranger[] | undefined) ?? [];
      const kept = (await o.kv.get("groups")) as { modes?: Record<string, GroupMode>; stopped?: Stopped[] } | undefined;
      modes = kept?.modes ?? {};
      stopped = kept?.stopped ?? [];
      for (const st of await into.inbox.streams(o.agent)) if (inGroup(st)) seen.set(st.id, { stream: st, ...(st.lastAt ? { at: Date.parse(st.lastAt) } : {}) });
      code = ((await o.kv.get("code")) as string | undefined) ?? null;
      larkCode = ((await o.kv.get("lark_code")) as string | undefined) ?? null;
      tg.use(telegram?.token ?? null);
      wx.use(wechat);
      lk.use(lark?.app ?? null);
      off = into.inbox.on((e) => {
        if (e.kind === "appended") {
          soon();
          const { entry: en, stream: st } = e;
          if (inGroup(st)) {
            seen.set(st.id, { stream: st, at: Date.parse(en.at) });
            if (en.via && isKind(en.via) && en.kind === "message") void calledThere(st, en).catch((x) => o.log(`a group: ${text(x)}`));
          }
          // Whoever writes in a group for the first time is a member from then on: with a contact in it, it is another conversation's.
          const run = runOf(e.stream);
          if (e.stream.bindings.length && ran.get(e.stream.id) !== run) {
            if (ran.has(e.stream.id)) o.onContacts?.();
            ran.set(e.stream.id, run);
          }
        }
        else if (e.kind === "synced" && isKind(e.delivery.bridge)) {
          if (unsent.delete(e.delivery.bridge)) o.onChange();
        } else if (e.kind === "sync_failed" && isKind(e.delivery.bridge)) {
          // What the platform said is for the log: the app tells only what kind of failure it was.
          o.log(`${e.delivery.bridge}: a message was not sent (${e.delivery.reason ?? "no reason given"})`);
          unsent.set(e.delivery.bridge, { at: now(), why: codeOf(e.delivery.reason), ...(e.delivery.reason ? { said: e.delivery.reason.replace(/^\w+: /, "") } : {}) });
          o.onChange();
        }
      });
    },
    start() {
      running = true;
      tick = setInterval(() => void sync(), SYNC_MS);
      soon();
    },
    close() {
      closed = true;
      off();
      if (due) clearTimeout(due);
      if (tick) clearInterval(tick);
      login?.cancel();
    },
    failed(bridge, error) {
      // Said once: until it is reached again, each try fails the same. An account that was refused says so by its session.
      if (closed || (error as MessengerError)?.code === "disconnected") return;
      const l = kit?.links().find((x) => x.bridge === bridge);
      if (!l?.failures) o.log(`${bridge}: cannot be reached (${text(error)}); trying again`);
    },

    view(live) {
      const connectionOf = (bridge: BridgeKind): { connection?: BridgeConnection } => {
        const l = kit?.links().find((x) => x.bridge === bridge);
        if (!l || l.state === "idle") return {};
        const { bridge: _, state, ...rest } = l;
        return { connection: { state, ...rest } };
      };
      const state = (account: unknown, session: SessionState): BridgeView["state"] => (!account ? "none" : !live ? "stopped" : session === "none" ? "trying" : session);
      const more = (bridge: BridgeKind) => ({
        linked: !!owners[bridge],
        ...(live ? connectionOf(bridge) : {}),
        ...(unsent.has(bridge) ? { unsent: unsent.get(bridge)! } : {}),
      });
      const status = login?.status;
      return {
        bridges: [
          {
            agent: o.agent,
            bridge: "telegram",
            state: state(telegram, tg.session),
            ...(telegram ? { account: { ...(telegram.bot.name ? { name: telegram.bot.name } : {}), ...(telegram.bot.username ? { username: telegram.bot.username } : {}) } } : {}),
            ...more("telegram"),
            ...(telegram?.bot.username && code && !owners.telegram ? { link: `https://t.me/${telegram.bot.username}?start=${code}` } : {}),
          },
          {
            agent: o.agent,
            bridge: "wechat",
            state: state(wechat, wx.session),
            ...more("wechat"),
            ...(status ? { login: { state: status.state, qr: status.qr, code: status.code, problem: status.problem } } : {}),
          },
          {
            agent: o.agent,
            bridge: "lark",
            state: state(lark, lk.session),
            ...(lark ? { account: { ...(lark.bot.name ? { name: lark.bot.name } : {}), region: lark.app.region ?? "feishu" }, setup: larkSetupUrl(lark.app) } : {}),
            ...more("lark"),
            ...(lark && larkCode && !owners.lark ? { link: `https://applink.${lark.app.region === "lark" ? "larksuite.com" : "feishu.cn"}/client/bot/open?appId=${encodeURIComponent(lark.app.appId)}`, code: larkCode } : {}),
          },
        ],
        contacts: book.list().map((c) => {
          const usage = c.kind === "agent" ? kit?.peers?.usage(c.name) : null;
          return {
            agent: o.agent,
            name: c.name,
            description: c.description,
            kind: c.kind,
            identities: c.identities.flatMap((i) => (isKind(i.bridge) ? [{ bridge: i.bridge, id: i.id }] : [])),
            note: contactNote(c.name),
            ...(usage ? { budget: { turns: usage.turns, notice: usage.notice, limit: usage.limit, parked: usage.parked } } : {}),
          };
        }),
        strangers: strangers.map((s) => ({ agent: o.agent, ...s })),
        groups: groupsNow().map(({ chat: _, thread, ...g }) => ({ agent: o.agent, ...g, ...(thread === undefined ? {} : { topic: true }) })),
      };
    },
    bot: (bridge) => (bridge === "telegram" ? (telegram?.bot.id ?? null) : (lark?.app.appId ?? null)),
    larkApp: () => lark?.app ?? null,
    contactOf: (stream) => book.of(stream)?.name ?? null,
    runOf,
    // Everyone there reads it already: who they are decides which conversation it is (`runOf`), not whether it may be said.
    ours: (stream, chat) => isGroup(chat) && stream.bindings.some((b) => b.bridge === chat.bridge && b.chat === chat.chat && b.thread === chat.thread),
    awaits(entry, stream, reader, replied) {
      if (reader !== o.agent || entry.kind !== "message" || !inGroup(stream)) return undefined;
      // What the owner says there is for their own conversation (`onOwnerCall`); a stranger is read, not answered.
      if (!isContact(entry.author)) return false;
      // Everything said in a group comes in: a contact calls the agent by name, or by an answer to what it said (or to an ask for it).
      const called = toAgent(entry.mentions) || replied?.author.id === reader || replied?.author.kind === "system";
      return called && defaultAwaits(entry, stream, reader, replied);
    },
    groups: groupsNow,
    async setGroup(stream, mode) {
      const st = await inbox?.stream(stream);
      if (!st || !inGroup(st)) throw new Refused("not_found", `no group ${stream}`);
      if (mode === "off") {
        stopped = [...stopped.filter((x) => x.stream !== stream), { stream, bindings: st.bindings }];
        delete modes[stream];
        seen.delete(stream);
        // What is said there now goes nowhere: it is no stream's.
        await inbox!.saveStream({ ...st, bindings: [] });
      } else if (mode === "self") modes = { ...modes, [stream]: "self" };
      else delete modes[stream];
      await keepGroups();
      o.onContacts?.();
      o.onChange();
    },
    async audience(run) {
      const of = audienceIn(run);
      if ("contact" in of) {
        const c = book.list().find((c) => c.name === of.contact);
        return c ? { kind: "contact", name: c.name, description: c.description, agent: c.kind === "agent" } : null;
      }
      const st = await inbox?.stream(of.group);
      if (!st || stopped.some((x) => x.stream === st.id)) return null;
      const members = st.members.filter((m) => m.id !== o.agent && m.kind !== "system");
      const name = st.title ?? members.map((m) => m.name ?? m.id).join("、");
      // A group, whoever is in it: what is said there they all read. A private chat, with a contact only.
      if (inGroup(st)) return { kind: "group", stream: of.group, name, decides: modes[st.id] === "self" };
      return hasContact(members) ? { kind: "group", stream: of.group, name, decides: false } : null;
    },

    async checkTelegram(given) {
      const token = given.trim();
      if (!/^\d+:[\w-]+$/.test(token)) throw new Refused("invalid", "not a bot token", "token");
      try {
        return { token, bot: await telegramBot(token, servers.telegram) };
      } catch (e) {
        if (e instanceof MessengerError && e.code === "disconnected") throw new Refused("invalid", "Telegram refused the token", "token");
        throw new Refused("unreachable", text(e));
      }
    },
    async useTelegram(account) {
      // Another bot is another chat: the owner has to press Start there first.
      if (telegram && telegram.bot.id !== account.bot.id) await unbind("telegram");
      await o.secrets.set("telegram", account);
      telegram = account;
      unsent.delete("telegram");
      if (!owners.telegram) await newCode();
      tg.use(account.token);
      o.onChange();
    },
    async checkLark(given) {
      const app: LarkAccount = { appId: String(given.appId ?? "").trim(), appSecret: String(given.appSecret ?? "").trim(), region: given.region === "lark" ? "lark" : "feishu" };
      if (!/^cli_\w+$/.test(app.appId)) throw new Refused("invalid", "not an app id", "app");
      if (!/^\w{8,}$/.test(app.appSecret)) throw new Refused("invalid", "not an app secret", "secret");
      try {
        return { app, bot: await larkBot(app, servers.lark) };
      } catch (e) {
        if (e instanceof MessengerError && e.code === "disconnected") throw new Refused("invalid", "the platform refused the app", "secret");
        if (e instanceof MessengerError && e.code === "refused") throw new Refused("invalid", text(e), "bot");
        throw new Refused("unreachable", text(e));
      }
    },
    async useLark(kept) {
      // Another app is another bot: the owner has to say who they are there first.
      if (lark && lark.app.appId !== kept.app.appId) await unbind("lark");
      await o.secrets.set("lark", kept);
      lark = kept;
      unsent.delete("lark");
      if (!owners.lark) await newLarkCode();
      lk.use(kept.app);
      o.onChange();
    },
    async loginWechat() {
      login?.cancel();
      login = null;
      let mine: WechatLogin;
      try {
        mine = await wechatLogin({ ...servers.wechat, onStatus: () => o.onChange() });
      } catch (e) {
        throw new Refused("unreachable", text(e));
      }
      if (closed) return mine.cancel();
      login = mine;
      o.onChange();
      void mine.done.then(async (account) => {
        if (closed || login !== mine) return;
        if (account) {
          await setWechat(account).catch((e) => o.log(`wechat: ${text(e)}`));
          login = null;
        }
        // One that came to nothing stays to say why, until it is closed or begun again.
        o.onChange();
      });
    },
    enterCode(given) {
      if (!login?.status.code) throw new Refused("not_found", "no number is asked for");
      login.enter(given.trim());
    },
    cancelLogin() {
      login?.cancel();
      login = null;
      o.onChange();
    },
    retry(bridge) {
      if (bridge === "telegram") tg.use(telegram?.token ?? null);
      else if (bridge === "lark") lk.use(lark?.app ?? null);
      else wx.use(wechat);
      kit?.retryBridge(bridge);
      soon();
    },
    async disconnect(bridge) {
      await o.secrets.set(bridge, undefined);
      if (bridge === "telegram") {
        telegram = null;
        tg.use(null);
        code = null;
        await o.kv.put("code", undefined);
      } else if (bridge === "lark") {
        lark = null;
        lk.use(null);
        larkCode = null;
        await o.kv.put("lark_code", undefined);
      } else {
        wechat = null;
        wx.use(null);
      }
      unsent.delete(bridge);
      await unbind(bridge);
      o.onChange();
    },

    async saveContact(spec) {
      const name = String(spec.name ?? "").replace(/\s+/g, " ").trim();
      const refuse = (why: string): never => {
        throw new Refused("invalid", `contact: ${why}`, "contact");
      };
      if (!name || name.length > 40) refuse("a name of 1 to 40 characters");
      if (name === o.owner || name === o.agent) refuse("that name is taken");
      if (spec.kind !== "person" && spec.kind !== "agent") refuse("kind");
      const given = await Promise.all(
        (spec.identities ?? []).map(async ({ bridge, id }) => {
          const bare = String(id ?? "").trim().replace(new RegExp(`^${bridge}:`), "");
          // Another bot is found by its @username: who it is, is its id (Bot-to-Bot Communication Mode, Bot API 10.0).
          return { bridge, bare: spec.kind === "agent" && bridge === "telegram" && /^@?[A-Za-z]\w{3,31}$/.test(bare) ? await botId(bare) : bare };
        }),
      );
      const identities = given.map(({ bridge, bare }) => {
        if (!isKind(bridge) || !bare || /\s/.test(bare) || (bridge === "telegram" && !/^\d+$/.test(bare)) || (bridge === "lark" && !/^ou_\w+$/.test(bare))) refuse(`${bridge} id`);
        if (owners[bridge]?.id === `${bridge}:${bare}`) refuse("that is the owner");
        return { bridge, id: `${bridge}:${bare}`, bare };
      });
      const [first] = identities;
      const contact: Contact = {
        name,
        description: String(spec.description ?? "").replace(/\s+/g, " ").trim().slice(0, 400),
        kind: spec.kind,
        identities: identities.map(({ bridge, id }) => ({ bridge, id })),
        // A private chat has the id of who is in it.
        ...(first ? { reach: { bridge: first.bridge, target: { chat: first.bare } } } : {}),
      };
      await book.save(contact).catch((e) => refuse(text(e)));
      strangers = strangers.filter((s) => !identities.some((i) => i.bridge === s.bridge && i.id === s.id));
      await keepStrangers();
      o.onContacts?.();
      o.onChange();
    },
    async removeContact(name) {
      if (!book.list().some((c) => c.name === name)) throw new Refused("not_found", `no contact ${name}`);
      await book.remove(name);
      o.onContacts?.(runOfContact(name));
      o.onChange();
    },
    async forgetStranger(bridge, id) {
      strangers = strangers.filter((s) => s.bridge !== bridge || s.id !== id);
      await keepStrangers();
      o.onChange();
    },
    async letGoOn(name) {
      if (!kit?.peers?.usage(name)) throw new Refused("not_found", `no peer ${name}`);
      await kit.peers.attention(name);
      o.onChange();
    },
  };
}
