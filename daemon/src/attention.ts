// What an agent pays attention to, and where: what comes in from the sources
// on its list is put to a judge (`judge.ts`, the kit's `judgeScreen`) before
// the agent is woken for it.
//
// - What a plugin's code tells of, that no rule took, is written into the
//   owner's chat as something that happened, to be judged (`heard`). A
//   plugin not on the list tells only its rules, as before.
// - A group it reads along in is judged; one not on the list wakes it
//   whenever someone other than the owner and the agent writes there.
// - A contact's own conversation is judged; else it always wakes it.
//
// The judge is asked whether to wake it, which of its concerns this is about,
// and how soon. Below what its level asks, the entries are marked read, and
// the agent is told so at its next turn; within the owner's quiet hours, what
// is not for now waits for them to end; else it wakes, and is told why.
//
// The owner sets all of it (`desk.ts`), and can undo it. The agent may add
// concerns and remove its own, put sources on the list and take them off,
// and make itself quieter, a few times a day; each is in the owner's log, to
// undo. Raising the level, and turning it on or off, is the owner's.
// What the tools say and the judge is told is read by models only, so it is
// in English.

import { createHash } from "node:crypto";
import type { Inbox, InboxItem, Member } from "@rien7/agent/inbox";
import { type Judge, type Judgment, type Question, yes } from "@rien7/agent/judge";
import { type AgentPlugin, type KeyValue, postAs, prefixKv, type TurnScope } from "@rien7/agent/kit";
import { judgeScreen, screenEvidence } from "@rien7/agent/kit/screen";
import type { Screen, ScreenItem, ScreenVerdict } from "@rien7/agent/run";
import { defineTool, fail, ok, s } from "@rien7/agent/tools";
import { ATTENTION_MAX, type AttentionChange, type AttentionConcern, type AttentionJudged, type AttentionLevel, type AttentionSource, type AttentionUrgency, type AttentionView } from "../../protocol/src/index.ts";
import { heardText } from "./approval-text.ts";
import type { GroupInfo } from "./channels.ts";
import { memberOf, pluginOfMember } from "./plugin-code.ts";
import { Refused } from "./refused.ts";

/** The domain the tools are listed under, and the kit plugin's name. */
export const ATTENTION = "attention";
export const ATTENTION_TOOLS = { get: "attention_get", update: "attention_update" } as const;

/** The probability of yes each level wakes at. */
export const THRESHOLD: Record<AttentionLevel, number> = { quiet: 0.8, normal: 0.6, eager: 0.4 };
const LEVELS: AttentionLevel[] = ["quiet", "normal", "eager"];
/** How many changes of its own the agent may make in a day. */
export const SELF_PER_DAY = 20;
/** How many judgings are shown. */
const RECENT = 20;
const DAY = 24 * 3_600_000;
const MAX_LABEL = 80;
const MAX_ABOUT = 500;

export type Sourced = AttentionSource & { by: "owner" | "agent" };

/** What an agent pays attention to, as it is kept. */
export interface AttentionSetup {
  on: boolean;
  level: AttentionLevel;
  concerns: AttentionConcern[];
  sources: Sourced[];
}

export const FRESH: AttentionSetup = { on: true, level: "normal", concerns: [], sources: [] };

/** What changed, for the owner's log (`Did` `attention_set`). */
export interface AttentionDid {
  on?: boolean;
  level?: AttentionLevel;
  added?: AttentionChange[];
  removed?: AttentionChange[];
}

export interface AttentionOptions {
  /** The agent's, and what the owner is called. */
  name: string;
  owner: { id: string; name(): string | undefined };
  agent: string;
  inbox: Inbox;
  kv: KeyValue;
  /** The owner's conversation: what plugins tell of is written there. */
  chat: string;
  /** The one set now; null: none. */
  judge(): { judge: Judge; id: string } | null;
  /** Within the owner's quiet hours: when they end. */
  quietUntil(now: number): number | undefined;
  groups(): GroupInfo[];
  /** Whose conversation a stream is, when it is a contact's. */
  contactOf(stream: string): string | null;
  contacts(): string[];
  /** The plugins it has whose code tells of something, and the kinds of it. */
  kinds(): { plugin: string; events: string[] }[];
  onChange(): void;
  /** The agent changed it itself: what it was before. */
  onSelf(was: AttentionSetup, did: AttentionDid): void;
  log(line: string): void;
  now?: () => number;
  id?: () => string;
}

export interface Attention {
  /** Its tools, and the screen of every conversation of the agent's. */
  plugin: AgentPlugin;
  /** What a plugin's code told of that no rule took: put to the judge, when the plugin is on the list. */
  heard(plugin: string, e: { kind: string; key: string; text: string; at?: number; record?: Record<string, unknown> }): Promise<void>;
  view(agent: string): Promise<AttentionView>;
  /** The owner's change: what it was, to put back, and what changed; null: nothing did. Refused (`invalid`) for what is not right. */
  set(c: { on?: boolean; level?: AttentionLevel; concerns?: { id?: string; label: string; about?: string }[]; sources?: AttentionSource[] }): Promise<{ was: AttentionSetup; did: AttentionDid } | null>;
  putBack(setup: AttentionSetup): Promise<void>;
}

export const sourceKey = (x: AttentionSource) => (x.kind === "plugin" ? `plugin ${x.plugin}${x.event === undefined ? "" : ` ${x.event}`}` : x.kind === "group" ? `group ${x.stream}` : `contact ${x.contact}`);
const sourceOnly = (x: AttentionSource): AttentionSource => (x.kind === "plugin" ? { kind: "plugin", plugin: x.plugin, ...(x.event === undefined ? {} : { event: x.event }) } : x.kind === "group" ? { kind: "group", stream: x.stream } : { kind: "contact", contact: x.contact });
const isLevel = (v: unknown): v is AttentionLevel => LEVELS.includes(v as AttentionLevel);
const isSource = (v: unknown): v is AttentionSource => {
  const x = v as Record<string, unknown> | null;
  return !!x && ((x.kind === "plugin" && typeof x.plugin === "string" && (x.event === undefined || typeof x.event === "string")) || (x.kind === "group" && typeof x.stream === "string") || (x.kind === "contact" && typeof x.contact === "string"));
};
const isSetup = (v: unknown): v is AttentionSetup => {
  const x = v as AttentionSetup | null;
  return !!x && typeof x.on === "boolean" && isLevel(x.level) && Array.isArray(x.concerns) && x.concerns.every((c) => typeof c?.id === "string" && typeof c.label === "string") && Array.isArray(x.sources) && x.sources.every(isSource);
};

/** What changed from one to the other. */
export function diff(was: AttentionSetup, now: AttentionSetup): AttentionDid {
  const d: AttentionDid = {};
  if (was.on !== now.on) d.on = now.on;
  if (was.level !== now.level) d.level = now.level;
  // One said otherwise is the one it was taken away, and another put there.
  const same = (a: AttentionConcern, b: AttentionConcern | undefined) => b !== undefined && a.label === b.label && a.about === b.about;
  const keys = (x: AttentionSetup) => new Set(x.sources.map(sourceKey));
  const concern = (c: AttentionConcern) => ({ kind: "concern" as const, label: c.label });
  const added: AttentionChange[] = [...now.concerns.filter((c) => !same(c, was.concerns.find((x) => x.id === c.id))).map(concern), ...now.sources.filter((x) => !keys(was).has(sourceKey(x))).map(sourceOnly)];
  const removed: AttentionChange[] = [...was.concerns.filter((c) => !same(c, now.concerns.find((x) => x.id === c.id))).map(concern), ...was.sources.filter((x) => !keys(now).has(sourceKey(x))).map(sourceOnly)];
  if (added.length) d.added = added;
  if (removed.length) d.removed = removed;
  return d;
}
const nothing = (d: AttentionDid) => Object.keys(d).length === 0;

const choiceOf = (j: Judgment, name: string): string | undefined => {
  const a = j.answers[name];
  return a?.kind === "choice" ? a.value : undefined;
};
const URGENCY = new Set<AttentionUrgency>(["now", "today", "later"]);
const WHY: Record<AttentionUrgency, string> = { now: "it wants you now", today: "it is for today", later: "it can wait" };

export function createAttention(o: AttentionOptions): Attention {
  const now = o.now ?? Date.now;
  let n = 0;
  const newId = o.id ?? (() => `c${now().toString(36)}${(++n).toString(36)}`);
  let setup: AttentionSetup | null = null;
  let recent: AttentionJudged[] | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  /** One after another: what the owner and the agent change. */
  const serial = <T>(f: () => Promise<T>): Promise<T> => {
    const r = queue.then(f);
    queue = r.catch(() => undefined);
    return r;
  };
  const load = async (): Promise<AttentionSetup> => {
    if (setup) return setup;
    const v = await o.kv.get("setup").catch(() => undefined);
    setup = isSetup(v) ? v : FRESH;
    return setup;
  };
  const save = async (next: AttentionSetup) => {
    setup = next;
    await o.kv.put("setup", next);
    o.onChange();
  };
  const loadRecent = async () => (recent ??= (((await o.kv.get("recent").catch(() => undefined)) as AttentionJudged[] | undefined) ?? []).filter((x) => isSource(x?.source)));
  let noting: Promise<void> = Promise.resolve();
  /** One after another, so none is lost. */
  const note = (x: AttentionJudged) => {
    noting = noting.then(async () => {
      const all = [x, ...(await loadRecent())].slice(0, RECENT);
      recent = all;
      await o.kv.put("recent", all).catch((e) => o.log(`attention: ${e instanceof Error ? e.message : String(e)}`));
      o.onChange();
    }).catch((e) => o.log(`attention: ${e instanceof Error ? e.message : String(e)}`));
    return noting;
  };

  /** A plugin on the list for all it tells of has every kind of it there too. */
  const watches = (s: AttentionSetup, x: AttentionSource) => s.sources.some((y) => sourceKey(y) === sourceKey(x) || (x.kind === "plugin" && y.kind === "plugin" && y.plugin === x.plugin && y.event === undefined));
  /** It is judged now: on, with a judge. */
  const judging = (s: AttentionSetup) => (s.on ? o.judge() : null);
  const decides = (stream: string) => o.groups().some((g) => g.stream === stream && g.mode === "self");
  const sourceOf = (stream: string, entries: readonly { author: Pick<Member, "id" | "kind">; data?: unknown }[]): AttentionSource | null => {
    if (o.groups().some((g) => g.stream === stream)) return { kind: "group", stream };
    const contact = o.contactOf(stream);
    if (contact !== null) return { kind: "contact", contact };
    const told = entries.find((e) => pluginOfMember(e.author) !== null);
    if (!told) return null;
    const event = (told.data as { event?: { kind?: unknown } } | undefined)?.event?.kind;
    return { kind: "plugin", plugin: pluginOfMember(told.author)!, ...(typeof event === "string" ? { event } : {}) };
  };
  const named = (x: AttentionSource) => {
    if (x.kind === "plugin") return `the plugin ${x.plugin}${x.event === undefined ? "" : `, of what it tells of as ${x.event}`}`;
    if (x.kind === "contact") return `${x.contact}, a contact, in their own conversation with it`;
    const g = o.groups().find((y) => y.stream === x.stream);
    return `${g?.name ? `the group 「${g.name}」` : "a group"} on ${g?.bridge ?? "a messenger"}, which it reads along in`;
  };

  // ——— the judge ———

  const instructionsOf = (s: AttentionSetup) => {
    const owner = o.owner.name() ?? "its owner";
    const level = s.level === "quiet" ? "Wake it only for what clearly matters." : s.level === "eager" ? "Wake it for what may matter." : "Wake it for what matters.";
    return [
      `You decide whether ${o.name}, the personal agent of ${owner}, is to be woken for what just came in, before it reads it. ${level}`,
      s.concerns.length ? "What it pays attention to:" : `It pays attention to what concerns ${owner}.`,
      ...s.concerns.map((c) => `- ${c.label}${c.about ? `: ${c.about}` : ""}`),
      "Wake it for what falls under that, or what it or the owner should act on; not for what only informs, repeats what is known, or is noise. Where it came from is under `from` in the evidence.",
    ].join("\n");
  };
  const questionsOf = (s: AttentionSetup): Question[] => [
    ...(s.concerns.length
      ? [{ kind: "choice" as const, name: "focus", instructions: "Which of what it pays attention to this is about.", choices: [...s.concerns.map((c) => ({ value: c.id, description: c.about ? `${c.label}: ${c.about}` : c.label })), { value: "none", description: "None of them." }] }]
      : []),
    {
      kind: "choice",
      name: "urgency",
      instructions: "How soon it should see this, were it woken.",
      choices: [
        { value: "now", description: "At once: someone waits, or it is too late soon." },
        { value: "today", description: "Within the day." },
        { value: "later", description: "Whenever it next looks." },
      ],
    },
  ];
  /** Which of the agent's streams is of which source, while it is judged. */
  const judged = new Map<string, AttentionSource>();
  let screen: { id: string; screen: Screen } | null = null;
  const screenOf = (j: { judge: Judge; id: string }) => {
    if (screen?.id === j.id) return screen.screen;
    const made = judgeScreen({
      judge: j.judge,
      instructions: async () => instructionsOf(await load()),
      questions: async () => questionsOf(await load()),
      evidence: (item: ScreenItem) => ({ from: named(judged.get(item.item.stream) ?? { kind: "plugin", plugin: "?" }), ...screenEvidence(item) }),
      async verdict(judgment): Promise<ScreenVerdict> {
        const s = await load();
        const p = yes(judgment, "wake");
        if (p === null || p < THRESHOLD[s.level]) return "skip";
        const urgency = choiceOf(judgment, "urgency") as AttentionUrgency | undefined;
        const t = now();
        const quiet = o.quietUntil(t);
        if (quiet !== undefined && urgency !== "now") return { laterMs: Math.max(60_000, quiet - t) };
        const concern = s.concerns.find((c) => c.id === choiceOf(judgment, "focus"));
        const why = [concern && `it is about ${concern.label}, which you pay attention to`, urgency && URGENCY.has(urgency) && WHY[urgency]].filter(Boolean).join("; ");
        return { wake: true, why: why || "it was judged worth a look" };
      },
      // The calls of the last day outlive the process.
      store: prefixKv(o.kv, "screen/"),
      onJudged(stream, x) {
        const source = judged.get(stream);
        if (!source) return;
        const v = x.verdict;
        const outcome: AttentionJudged["outcome"] = "limit" in x ? "limit" : "error" in x ? "failed" : v === "skip" ? "skipped" : typeof v === "object" && "laterMs" in v ? "later" : "woke";
        const concern = "judgment" in x ? choiceOf(x.judgment, "focus") : undefined;
        const urgency = "judgment" in x ? choiceOf(x.judgment, "urgency") : undefined;
        if ("error" in x) o.log(`attention: the judge failed for ${stream}: ${x.error instanceof Error ? x.error.message : String(x.error)}`);
        void note({ at: now(), source, outcome, ...(concern && concern !== "none" ? { concern } : {}), ...(urgency && URGENCY.has(urgency as AttentionUrgency) ? { urgency: urgency as AttentionUrgency } : {}) });
      },
      now,
    });
    screen = { id: j.id, screen: made };
    return made;
  };
  /** Not judged: as it was before there was a judge. */
  const unjudged = (source: AttentionSource | null, entries: ScreenItem["entries"]): ScreenVerdict => {
    if (source?.kind === "group") return entries.some((e) => e.author.id !== o.owner.id && e.author.id !== o.agent && e.author.kind !== "system") ? "wake" : "skip";
    // A contact taken off the list, meanwhile.
    return source?.kind === "contact" ? "wake" : "skip";
  };

  // ——— the agent's tools ———

  const sourceIn = s.object({
    kind: s.enum(["plugin", "group", "contact"]),
    name: s.string({ min: 1, max: 300 }).describe("The plugin's name, the group's stream, or the contact's name, as attention_get lists them."),
    event: s.string({ min: 1, max: 100 }).optional().describe("Of a plugin: only what it tells of as this kind. Absent: all of it."),
  });
  const asSource = (x: { kind: "plugin" | "group" | "contact"; name: string; event?: string | undefined }): AttentionSource => (x.kind === "plugin" ? { kind: "plugin", plugin: x.name, ...(x.event ? { event: x.event } : {}) } : x.kind === "group" ? { kind: "group", stream: x.name } : { kind: "contact", contact: x.name });
  /** Why it cannot be on the list; null: it can. */
  const notThere = (x: AttentionSource): string | null => {
    if (x.kind === "plugin") {
      const k = o.kinds().find((y) => y.plugin === x.plugin);
      if (!k) return `no plugin of yours called ${x.plugin} tells of anything`;
      return x.event === undefined || k.events.includes(x.event) ? null : `${x.plugin} tells of ${k.events.join(", ")}, not ${x.event}`;
    }
    if (x.kind === "group") return decides(x.stream) ? null : `${x.stream} is no group you read along in`;
    return o.contacts().includes(x.contact) ? null : `no contact called ${x.contact}`;
  };
  const sourceName = (x: AttentionSource) => (x.kind === "plugin" ? `${x.plugin}${x.event === undefined ? "" : ` (event ${x.event})`}` : x.kind === "group" ? x.stream : x.contact);
  const describe = async () => {
    const st = await load();
    const j = o.judge();
    const listed = (x: AttentionSource) => watches(st, x);
    const may = [
      // Of one that tells of several kinds, each of them as well.
      ...o.kinds().flatMap((k) => [{ kind: "plugin" as const, plugin: k.plugin }, ...(k.events.length > 1 ? k.events.map((event) => ({ kind: "plugin" as const, plugin: k.plugin, event })) : [])]),
      ...o.groups().filter((g) => g.mode === "self").map((g) => ({ kind: "group" as const, stream: g.stream })),
      ...o.contacts().map((contact) => ({ kind: "contact" as const, contact })),
    ].filter((x) => !listed(x));
    const last = (await loadRecent()).slice(0, 5);
    return [
      `${st.on ? "On" : "Off: the owner turns it on"}; level ${st.level}${j ? "" : "; no judge is set, so nothing is judged until the owner sets one"}.`,
      st.concerns.length ? "You pay attention to:" : "No concerns: what concerns the owner.",
      ...st.concerns.map((c) => `- ${c.id} (${c.by === "owner" ? "the owner's" : "yours"}): ${c.label}${c.about ? `: ${c.about}` : ""}`),
      st.sources.length ? "Judged before you are woken:" : "Nothing is judged.",
      ...st.sources.map((x) => `- ${x.kind} ${sourceName(x)} (${x.by === "owner" ? "the owner's" : "yours"}): ${named(x)}`),
      ...(may.length ? ["Could be judged too:", ...may.map((x) => `- ${x.kind} ${sourceName(x)}: ${named(x)}`)] : []),
      ...(last.length ? ["Lately:", ...last.map((x) => `- ${new Date(x.at).toISOString()} ${x.source.kind} ${sourceName(x.source)}: ${x.outcome}${x.concern ? `, ${st.concerns.find((c) => c.id === x.concern)?.label ?? x.concern}` : ""}${x.urgency ? `, ${x.urgency}` : ""}`)] : []),
    ].join("\n");
  };
  const selfTimes = async () => (((await o.kv.get("self").catch(() => undefined)) as number[] | undefined) ?? []).filter((t) => typeof t === "number" && t > now() - DAY);

  const ABOUT = `Attention (the domain ${ATTENTION}): what comes in from the sources on your list (what a plugin of yours tells of, a group you read along in, a contact's own conversation) is put to a judge before you are woken for it, by what you pay attention to. What it lets pass is marked read, and you are told so; when it wakes you, you are told why. A plugin not on the list tells only your rules; a group not on it wakes you whenever someone else writes; a contact not on it, whenever they write.`;
  const HOW = `attention_get says what is on the list, what could be, and what came of the last judgings. With attention_update you may add what you pay attention to and remove what you added, put sources on the list or take them off, and make it quieter (a lower level); raising it, or turning it on or off, is the owner's. Change it when the owner says what matters to them, or what was let pass should not have been, not to stay asleep; the owner sees each change and can undo it.`;

  const tools = {
    exposure: "discover" as const,
    domain: { name: ATTENTION, about: "Attention: what you are woken for, and from where." },
    instructions: HOW,
    scope: (t: TurnScope) => t,
    tools: [
      defineTool({
        name: ATTENTION_TOOLS.get,
        description: "What you pay attention to, what is judged before you are woken for it, what could be, and what came of the last judgings.",
        input: s.object({}),
        effect: "read",
        idempotent: true,
        run: async () => ok({}, await describe()),
      }),
      defineTool({
        name: ATTENTION_TOOLS.update,
        description: "Change what you pay attention to, and what is judged before you are woken for it. What is not given stays.",
        input: s.object({
          add_concerns: s.array(s.object({ label: s.string({ min: 1, max: MAX_LABEL }).describe("A few words the owner sees it by, in their language."), about: s.string({ max: MAX_ABOUT }).optional().describe("What falls under it.") }), { max: ATTENTION_MAX.concerns }).optional(),
          remove_concerns: s.array(s.string({ min: 1 }), { max: ATTENTION_MAX.concerns }).optional().describe("Of yours, by id."),
          add_sources: s.array(sourceIn, { max: ATTENTION_MAX.sources }).optional(),
          remove_sources: s.array(sourceIn, { max: ATTENTION_MAX.sources }).optional(),
          level: s.enum(["quiet", "normal"]).optional().describe("Lower only: quiet wakes you for less."),
        }),
        effect: "write",
        run: (input) =>
          serial(async () => {
            const refused = (why: string) => fail("invalid_input", why, { retry: "fix_input" });
            const was = await load();
            const times = await selfTimes();
            if (times.length >= SELF_PER_DAY) return fail("denied", `${SELF_PER_DAY} changes a day at most; the owner can change it in the app`, { retry: "later" });
            const next: AttentionSetup = { ...was, concerns: [...was.concerns], sources: [...was.sources] };
            if (input.level !== undefined) {
              if (LEVELS.indexOf(input.level) > LEVELS.indexOf(was.level)) return refused(`the level is ${was.level}; raising it is the owner's`);
              next.level = input.level;
            }
            for (const id of input.remove_concerns ?? []) {
              const c = next.concerns.find((x) => x.id === id);
              if (!c) return refused(`no concern ${id}`);
              if (c.by === "owner") return refused(`${id} is the owner's; ask them`);
              next.concerns = next.concerns.filter((x) => x.id !== id);
            }
            for (const c of input.add_concerns ?? []) {
              const label = c.label.trim();
              if (!label) return refused("a concern needs a label");
              if (next.concerns.some((x) => x.label === label)) continue;
              next.concerns.push({ id: newId(), label, ...(c.about?.trim() ? { about: c.about.trim() } : {}), by: "agent" });
            }
            for (const x of (input.remove_sources ?? []).map(asSource)) next.sources = next.sources.filter((y) => sourceKey(y) !== sourceKey(x));
            for (const x of (input.add_sources ?? []).map(asSource)) {
              const why = notThere(x);
              if (why) return refused(why);
              if (!watches(next, x)) next.sources.push({ ...x, by: "agent" });
            }
            if (next.concerns.length > ATTENTION_MAX.concerns) return refused(`${ATTENTION_MAX.concerns} concerns at most`);
            if (next.sources.length > ATTENTION_MAX.sources) return refused(`${ATTENTION_MAX.sources} sources at most`);
            const did = diff(was, next);
            if (nothing(did)) return ok({}, `Nothing changed.\n${await describe()}`);
            await save(next);
            await o.kv.put("self", [...times, now()]);
            try {
              o.onSelf(was, did);
            } catch (e) {
              o.log(`attention: ${e instanceof Error ? e.message : String(e)}`);
            }
            return ok({}, `Done; the owner sees it.\n${await describe()}`);
          }),
      }),
    ],
  };

  const plugin: AgentPlugin = {
    name: ATTENTION,
    // Its screen is every conversation's; its tools are the owner's conversation's alone.
    runs: true,
    setup: () => ({
      classify(item: InboxItem) {
        if (item.unread > 0 && item.waitingUnread === 0 && decides(item.stream)) return "screen";
        if (item.waitingUnread === 0 || !setup) return undefined;
        const contact = o.contactOf(item.stream);
        return contact !== null && watches(setup, { kind: "contact", contact }) && judging(setup) ? "screen" : undefined;
      },
      async screen(items, signal) {
        const st = await load();
        const j = judging(st);
        const out: ScreenVerdict[] = items.map(() => "skip");
        const asked: number[] = [];
        items.forEach((it, i) => {
          const source = sourceOf(it.item.stream, it.entries);
          if (j && source && watches(st, source)) {
            judged.set(it.item.stream, source);
            asked.push(i);
          } else out[i] = unjudged(source, it.entries);
        });
        if (!j || !asked.length) return out;
        const verdicts = await screenOf(j)(
          asked.map((i) => items[i]!),
          signal,
        );
        asked.forEach((i, k) => {
          out[i] = verdicts[k] ?? { laterMs: 60_000 };
        });
        return out;
      },
      async start() {
        // Read before the first classify: that one is not waited for.
        await load();
      },
      run: (r) => (r.id !== null ? null : { instructions: ABOUT, tools: [tools] }),
    }),
  };

  const clean = (c: { label: string; about?: string }) => {
    const label = c.label.trim();
    if (!label || label.length > MAX_LABEL) throw new Refused("invalid", `a concern's label: 1 to ${MAX_LABEL}`);
    const about = c.about?.trim();
    if (about && about.length > MAX_ABOUT) throw new Refused("invalid", `what falls under a concern: ${MAX_ABOUT} at most`);
    return { label, ...(about ? { about } : {}) };
  };
  return {
    plugin,
    async heard(plugin, e) {
      const st = await load();
      if (!judging(st) || !watches(st, { kind: "plugin", plugin, event: e.kind })) return;
      const digest = createHash("sha256").update(JSON.stringify([e.kind, e.text, e.at, e.record])).digest("hex").slice(0, 16);
      try {
        await postAs(o.inbox, o.chat, memberOf(plugin), { text: heardText(plugin, e.kind, e.text, e.at), data: { event: { plugin, kind: e.kind, key: e.key } } }, `${ATTENTION}:${plugin}:${e.key}:${digest}`, { kind: "event", wake: "screen" });
      } catch (err) {
        // Told already.
        o.log(`attention: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    async view(agent) {
      const st = await load();
      await noting;
      return { agent, on: st.on, level: st.level, concerns: st.concerns, sources: st.sources, recent: await loadRecent() };
    },
    set: (c) =>
      serial(async () => {
        const was = await load();
        const next: AttentionSetup = { ...was };
        if (c.on !== undefined) next.on = c.on;
        if (c.level !== undefined) {
          if (!isLevel(c.level)) throw new Refused("invalid", "no such level");
          next.level = c.level;
        }
        if (c.concerns !== undefined) {
          if (c.concerns.length > ATTENTION_MAX.concerns) throw new Refused("invalid", `${ATTENTION_MAX.concerns} concerns at most`);
          next.concerns = c.concerns.map((x) => {
            const kept = x.id === undefined ? undefined : was.concerns.find((y) => y.id === x.id);
            if (x.id !== undefined && !kept) throw new Refused("invalid", `no concern ${x.id}`);
            const made = clean(x);
            // In the owner's words from then on.
            return { id: kept?.id ?? newId(), ...made, by: kept && kept.label === made.label && kept.about === made.about ? kept.by : "owner" };
          });
          if (new Set(next.concerns.map((x) => x.id)).size !== next.concerns.length) throw new Refused("invalid", "a concern twice");
        }
        if (c.sources !== undefined) {
          if (c.sources.length > ATTENTION_MAX.sources) throw new Refused("invalid", `${ATTENTION_MAX.sources} sources at most`);
          if (!c.sources.every(isSource)) throw new Refused("invalid", "no such source");
          const keys = c.sources.map(sourceKey);
          if (new Set(keys).size !== keys.length) throw new Refused("invalid", "a source twice");
          next.sources = c.sources.map((x) => ({ ...sourceOnly(x), by: was.sources.find((y) => sourceKey(y) === sourceKey(x))?.by ?? "owner" }));
        }
        const did = diff(was, next);
        if (nothing(did)) return null;
        await save(next);
        return { was, did };
      }),
    putBack: (back) =>
      serial(async () => {
        if (!isSetup(back)) throw new Refused("invalid", "that is no attention");
        await save(back);
      }),
  };
}
