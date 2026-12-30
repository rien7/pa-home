// A project's notes for the desk (an agent's own among them): a summary for every snapshot (read again only
// when a note changed or the day turned, since findings age), the notes in full
// on request, and the owner's edits, which go through the memory's own guard
// and are attributed to the owner.

import { inLayout, type MemorySpace, type Revision } from "@rien7/agent/memory";
import { type Finding, type LineMeta, noteTitle, ownersLine, splitLines } from "@rien7/agent/memory/core";
import { Refused } from "./refused.ts";
import { type MemoryEdit, type MemoryFinding, type MemoryLine, type MemoryNote, type MemorySummary, type MemoryView, STATUS_MAX, STATUS_NOTE } from "../../protocol/src/index.ts";

const ms = (iso: string) => Date.parse(iso);

export function findingView(f: Finding): MemoryFinding {
  const base = { kind: f.kind, key: f.key };
  switch (f.kind) {
    case "entry_over_budget":
      return { ...base, tokens: f.tokens, budget: f.budget };
    case "note_too_large":
      return { ...base, path: f.path, tokens: f.tokens, budget: f.budget };
    case "stray_file":
      return { ...base, path: f.path };
    case "duplicate":
      return { ...base, lines: f.lines.map((l) => ({ id: l.lineId, path: l.path })), exact: f.exact };
    case "duplicate_shared":
    case "unsourced":
      return { ...base, path: f.path, lines: [{ id: f.lineId, path: f.path }] };
    case "stale":
      return { ...base, path: f.path, days: f.days };
  }
}

/** The agent whose turn it was, by the turn's id; undefined: not known, or no turn. */
export type Writer = (turn: string) => string | undefined;
const nobody: Writer = () => undefined;
/** For what a write of this kind made. */
const credit = (who: Writer, a: { kind: string; id: string }) => {
  const agent = a.kind === "turn" ? who(a.id) : undefined;
  return agent === undefined ? {} : { agent };
};

/** The kit's id for the source of a line it has none for. */
const UNATTRIBUTED = "unattributed";

/** Whether the owner wrote a line in this note. What is known of a line is kept by its words: the same ones in another note may be somebody else's there. */
const ownerWrote = (key: string, m: LineMeta) => ownersLine(m) && (!m.notes || m.notes.includes(key));

/** Whether the kit keeps a line of this note from everyone but the owner. */
export const theirsIn = (space: MemorySpace, key: string, m: LineMeta | undefined): boolean => !!m && ownerWrote(key, m) && !space.policy.guard.ownerLinesExempt?.includes(key);

/** What the owner wrote in the note that is read first: what they ask of the agent. */
export async function ownerAsks(space: MemorySpace): Promise<string[]> {
  const key = space.policy.layout.entry;
  const [{ snapshot }, meta] = await Promise.all([space.load(), space.meta()]);
  return splitLines(snapshot.get(key) ?? "").flatMap((l) => (l.raw.trim() && theirsIn(space, key, l.id ? meta.get(l.id) : undefined) ? [l.raw] : []));
}

type Earlier = (meta: LineMeta | undefined) => MemoryLine["was"];

export function lineView(raw: { index: number; raw: string; kind: MemoryLine["kind"]; id: string | null }, meta: LineMeta | undefined, earlier: Earlier = () => [], who: Writer = nobody, theirs = false): MemoryLine {
  return {
    index: raw.index,
    text: raw.raw,
    kind: raw.kind,
    id: raw.id,
    // One nothing is known of has no source: the kit gives it the time it was read at.
    ...(meta && meta.origin.id !== UNATTRIBUTED ? { via: { kind: meta.origin.kind, id: meta.origin.id, at: ms(meta.origin.at), ...credit(who, meta.origin) } } : {}),
    ...(theirs ? { protected: true as const } : {}),
    heard: (meta?.anchors ?? []).map((a) => ms(a.at)),
    was: earlier(meta),
    ...(meta?.confirmedAt ? { confirmedAt: ms(meta.confirmedAt) } : {}),
    ...(meta?.verdict ? { verdict: meta.verdict } : {}),
  };
}

/** `who`: of notes that agents share. */
export async function memoryView(project: string, space: MemorySpace, who: Writer = nobody): Promise<MemoryView> {
  const entry = space.policy.layout.entry;
  const [{ snapshot, docs }, meta, findings, all] = await Promise.all([space.load(), space.meta(), space.findings(), space.store.meta?.load() ?? Promise.resolve([])]);
  const history = new Map<string, Revision[]>();
  for (const key of snapshot.keys()) history.set(key, (await space.store.history?.(key, { limit: 12 })) ?? []);
  // A retired line's text, from any kept revision that still had it.
  const textOf = new Map<string, string>();
  for (const revs of history.values())
    for (const r of revs) for (const l of splitLines(r.content ?? "")) if (l.id && !textOf.has(l.id)) textOf.set(l.id, l.raw);
  const metaOf = new Map(all.map((m) => [m.lineId, m]));
  const earlier: Earlier = (m) => {
    const out: MemoryLine["was"] = [];
    const seen = new Set<string>();
    let from = m?.derivedFrom ?? [];
    while (from.length && out.length < 8) {
      const next: string[] = [];
      for (const id of from) {
        if (seen.has(id)) continue;
        seen.add(id);
        const old = metaOf.get(id);
        const text = textOf.get(id);
        if (old && text !== undefined) out.push({ text, by: old.origin.kind, at: ms(old.origin.at), ...credit(who, old.origin) });
        next.push(...(old?.derivedFrom ?? []));
      }
      from = next;
    }
    return out.sort((a, b) => b.at - a.at);
  };
  /** Of the owner's words where somebody else wrote them too: who did, by the version they came in with. */
  const copied = async (key: string, m: LineMeta): Promise<LineMeta | undefined> => {
    let from: Revision | undefined;
    for (const r of (await space.store.history?.(key, { limit: Number.MAX_SAFE_INTEGER })) ?? []) {
      if (!splitLines(r.content ?? "").some((l) => l.id === m.lineId)) break;
      from = r;
    }
    return from && { lineId: m.lineId, origin: from.attribution, author: from.attribution.author, anchors: [...(from.attribution.anchors ?? [])] };
  };
  const lineOf = async (key: string, l: ReturnType<typeof splitLines>[number]): Promise<MemoryLine> => {
    const m = l.id ? meta.get(l.id) : undefined;
    return lineView(l, m && ownersLine(m) && !ownerWrote(key, m) ? await copied(key, m) : m, earlier, who, theirsIn(space, key, m));
  };
  const notes: MemoryNote[] = [];
  for (const [key, text] of snapshot) {
    const info = docs.get(key);
    if (!info) continue;
    const revisions = history.get(key) ?? [];
    notes.push({
      key,
      entry: key === entry,
      title: noteTitle(key, text),
      version: info.version,
      updatedAt: ms(info.updatedAt),
      lines: await Promise.all(splitLines(text).map((l) => lineOf(key, l))),
      revisions: revisions.map((r) => ({ version: r.version, at: ms(r.at), by: r.attribution.kind, ...credit(who, r.attribution), deleted: r.content === null })),
    });
  }
  notes.sort((a, b) => Number(b.entry) - Number(a.entry) || b.updatedAt - a.updatedAt);
  return { project, notes, findings: findings.map(findingView) };
}

/** What a glance at notes gives: a summary, and for how many days those that may be true no more were not changed, by note. */
export interface NotesBrief {
  summary: MemorySummary;
  stale: ReadonlyMap<string, number>;
}

/** It is read again only when a note changed or the day turned. */
export function notesBrief(agent: string, space: () => MemorySpace, now: () => number) {
  let key = "";
  let last: NotesBrief = { summary: { agent, notes: 0, lines: 0, updatedAt: null, findings: 0 }, stale: new Map() };
  return async (): Promise<NotesBrief> => {
    const s = space();
    const docs = (await s.store.list()).filter((d) => !d.deleted);
    const k = `${new Date(now()).toDateString()}|${docs.map((d) => `${d.key}@${d.version}`).join(",")}`;
    if (k === key) return last;
    const [{ snapshot }, findings] = await Promise.all([s.load(), s.findings()]);
    let lines = 0;
    for (const text of snapshot.values()) lines += splitLines(text).filter((l) => l.id !== null && l.kind === "text").length;
    const updated = docs.map((d) => ms(d.updatedAt));
    last = {
      summary: { agent, notes: docs.length, lines, updatedAt: updated.length ? Math.max(...updated) : null, findings: findings.length },
      stale: new Map(findings.flatMap((f) => (f.kind === "stale" ? [[f.path, f.days] as const] : []))),
    };
    key = k;
    return last;
  };
}

const violation = (r: { reason: string; violations?: { kind: string }[]; detail?: string; key?: string }) =>
  r.reason === "guard" ? `refused: ${(r.violations ?? []).map((v) => v.kind).join(", ")}` : r.reason === "conflict" ? `changed meanwhile: ${r.key}` : `refused: ${r.detail ?? r.reason}`;

/** A line as it was: put back in the place of `now`, or, when it was removed (`now` null), below `after`. `was` null: it was new, and goes. */
export interface LineBack {
  key: string;
  index: number;
  was: string | null;
  now: string | null;
  after: string | null;
}

/**
 * Writes notes as the owner, on the versions they were read at. The one way to
 * change a line the owner wrote, which the kit refuses an agent: what they
 * agree to when one asks (`owner-line.ts`) goes through here too.
 */
async function write(space: MemorySpace, changes: Map<string, string | null>, docs: Map<string, { version: number }>, now: number): Promise<void> {
  const bases = new Map([...changes.keys()].map((key) => [key, docs.get(key)?.version ?? 0]));
  const r = await space.apply(changes, { kind: "owner", id: `owner-${now}`, author: "owner", at: new Date(now).toISOString() }, { bases });
  if (r.ok) return;
  if (r.reason === "conflict") throw new Refused("changed", violation(r));
  throw new Refused(r.reason === "guard" && r.violations.some((v) => v.kind === "quota") ? "too_much" : "invalid", violation(r));
}

/** The notes for another agent to start with; `owners`: the same with only what the owner wrote. */
export async function notesOf(space: MemorySpace): Promise<{ notes: Record<string, string>; owners: Record<string, string> }> {
  const [{ snapshot }, meta] = await Promise.all([space.load(), space.meta()]);
  const owners: Record<string, string> = {};
  for (const [key, text] of snapshot) {
    const theirs = splitLines(text).filter((l) => l.id && theirsIn(space, key, meta.get(l.id)));
    if (theirs.length) owners[key] = `${theirs.map((l) => l.raw).join("\n")}\n`;
  }
  return { notes: Object.fromEntries(snapshot), owners };
}

/** Notes a new agent starts with, or that were taken away. What the owner wrote there is theirs here too; the rest is the agent's to change. */
export async function putNotes(space: MemorySpace, { notes, owners }: { notes: Readonly<Record<string, string>>; owners: Readonly<Record<string, string>> }, now: number): Promise<void> {
  // Theirs first: the lines around them are then another's.
  if (Object.keys(owners).length) await write(space, new Map(Object.entries(owners)), (await space.load()).docs, now);
  const r = await space.apply(new Map(Object.entries(notes)), { kind: "system", id: `start-${now}`, author: "system", at: new Date(now).toISOString() });
  if (!r.ok) throw new Error(violation(r));
}

/** A note that was taken away as a whole. */
export type NoteBack = Awaited<ReturnType<typeof notesOf>>;

/** Takes a note away, as the owner. Undefined: there was none. */
export async function takeNote(space: MemorySpace, key: string, now: number): Promise<NoteBack | undefined> {
  const { docs } = await space.load();
  const { notes, owners } = await notesOf(space);
  if (notes[key] === undefined) return undefined;
  await write(space, new Map([[key, null]]), docs, now);
  return { notes: { [key]: notes[key] }, owners: owners[key] === undefined ? {} : { [key]: owners[key] } };
}

/** Whether it can be put back: nothing was written there since. */
export async function mayPutNote(space: MemorySpace, back: NoteBack): Promise<void> {
  const { snapshot } = await space.load();
  for (const key of Object.keys(back.notes)) if (snapshot.has(key)) throw new Refused("changed", `there is a note ${key} again`);
}

/** Where a project stands, as it was before the owner wrote it and as they left it. */
export interface StatusBack {
  was: string;
  now: string;
}

/**
 * The owner writes where a project stands, as a whole like an agent does, on
 * the version they read. Nothing keeps an agent from writing over it later:
 * a project's guard lets this note off (`projects.ts`).
 */
export async function writeStatus(space: MemorySpace, given: string, version: number, now: number): Promise<StatusBack> {
  const text = given.trim();
  if ([...text].length > STATUS_MAX) throw new Refused("invalid", `longer than ${STATUS_MAX} characters`);
  const { snapshot, docs } = await space.load();
  const was = snapshot.get(STATUS_NOTE) ?? "";
  if (version !== (snapshot.has(STATUS_NOTE) ? docs.get(STATUS_NOTE)!.version : 0)) throw new Refused("changed", `changed meanwhile: ${STATUS_NOTE}`);
  const to = text && `${text}\n`;
  if (to !== was) await write(space, new Map([[STATUS_NOTE, to || null]]), docs, now);
  return { was, now: to };
}

/** Puts it back, unless it was written again since. */
export async function putStatusBack(space: MemorySpace, back: StatusBack, now: number): Promise<void> {
  const { snapshot, docs } = await space.load();
  if ((snapshot.get(STATUS_NOTE) ?? "") !== back.now) throw new Refused("changed", `changed meanwhile: ${STATUS_NOTE}`);
  await write(space, new Map([[STATUS_NOTE, back.was || null]]), docs, now);
}

const byNote = <T extends { key: string }>(all: readonly T[]) => {
  const m = new Map<string, T[]>();
  for (const x of all) m.set(x.key, [...(m.get(x.key) ?? []), x]);
  return m;
};

/**
 * The owner changes lines, or adds some at the end of a note; every line that
 * was there must still read as the edit says it did, or nothing changes. Returns what puts them back.
 */
export async function editMemory(space: MemorySpace, edits: readonly MemoryEdit[], now: number): Promise<LineBack[]> {
  if (!edits.length) throw new Error("nothing to change");
  const { snapshot, docs } = await space.load();
  const changes = new Map<string, string | null>();
  const back: LineBack[] = [];
  for (const [key, es] of byNote(edits)) {
    const added = es.filter((e) => e.was === null);
    const text = snapshot.get(key) ?? (added.length === es.length && inLayout(key, space.policy.layout) ? "" : undefined);
    if (text === undefined) throw new Refused("invalid", `no note ${key}`);
    const lines = text.split(/\r?\n/);
    const old = es.filter((e): e is MemoryEdit & { was: string } => e.was !== null);
    if (added.some((e) => !e.text?.trim())) throw new Refused("invalid", "nothing to add");
    if (es.some((e) => e.text !== null && /[\r\n]/.test(e.text))) throw new Refused("invalid", "one line only");
    for (const e of old) {
      if (lines[e.index] !== e.was) throw new Refused("changed", `changed meanwhile: ${key}`);
      back.push({ key, index: e.index, was: e.was, now: e.text, after: lines[e.index - 1] ?? null });
    }
    // Remove from the bottom up so the indexes hold.
    for (const e of old.sort((a, b) => b.index - a.index)) {
      if (e.text === null) lines.splice(e.index, 1);
      else lines[e.index] = e.text;
    }
    if (added.length) {
      while (lines.length && !lines.at(-1)!.trim()) lines.pop();
      for (const e of added) {
        back.push({ key, index: lines.length, was: null, now: e.text, after: lines.at(-1) ?? null });
        lines.push(e.text!);
      }
      lines.push("");
    }
    changes.set(key, lines.join("\n"));
  }
  await write(space, changes, docs, now);
  return back.sort((a, b) => a.index - b.index);
}

/**
 * Puts lines back as they were. The agent may have written around them since:
 * a changed line is looked for by what it was changed to, a removed one goes
 * below the line it stood under, else where it was. A changed line that is not
 * there any more: nothing changes.
 */
export async function putBack(space: MemorySpace, back: readonly LineBack[], now: number): Promise<void> {
  const { snapshot, docs } = await space.load();
  const changes = new Map<string, string | null>();
  for (const [key, all] of byNote(back)) {
    const text = snapshot.get(key);
    if (text === undefined) throw new Refused("changed", `no note ${key} any more`);
    const lines = text.split(/\r?\n/);
    const gone: number[] = [];
    // From the top down: each index then counts the lines above that are back.
    for (const b of all) {
      if (b.now !== null) {
        const at = lines[b.index] === b.now ? b.index : lines.indexOf(b.now);
        if (at < 0) throw new Refused("changed", `changed meanwhile: ${key}`);
        if (b.was === null) gone.push(at);
        else lines[at] = b.was;
        continue;
      }
      const under = b.after === null || lines[b.index - 1] === b.after || !b.after.trim() ? -1 : lines.indexOf(b.after);
      lines.splice(under >= 0 ? under + 1 : Math.min(b.index, lines.length), 0, b.was ?? "");
    }
    for (const at of gone.sort((a, b) => b - a)) lines.splice(at, 1);
    // A note that was begun with the line goes with it.
    changes.set(key, gone.length && !lines.some((l) => l.trim()) ? null : lines.join("\n"));
  }
  await write(space, changes, docs, now);
}
