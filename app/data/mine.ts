// What is the owner's own (their name, zone, language, when to be told) is
// the same on every computer they follow. No one of them holds it: each
// daemon keeps its copy and when it was set (`Snapshot.setAt`), the newest is
// the one, and an app that reads two that differ copies it to the other with
// the time it was set there, which a daemon takes only over an older one. So
// a computer that was off catches up when it is next seen, a new one takes
// what the others have, and two apps that copy at once come to the same.
import { type Command, OWN_SETTINGS, type OwnSetting, type Snapshot } from "../../protocol/src/index.ts";

type Own = "name" | OwnSetting;
const OWN: readonly Own[] = ["name", ...OWN_SETTINGS];

/** One host as it is read now: `key` empty for this machine. */
export type Seen = { key: string; s: Snapshot };
/** What to send to a host to bring it up to the others. */
export type Copy = { key: string; command: Command };

const valueOf = (s: Snapshot, f: Own): unknown => (f === "name" ? s.owner.name : s.settings[f]);
const json = (v: unknown) => JSON.stringify(v ?? null);

/**
 * The copies that bring every host that keeps times (protocol 39 on) to the
 * newest of each. Set at the same time, the value whose JSON sorts after wins,
 * as a daemon decides it. Where none says when (from before the times), the
 * first host's is the one: this machine's, or the first one followed; it is
 * copied as set at 1, so it is taken over what was never set.
 */
export function copiesOf(seen: Seen[]): Copy[] {
  const all = seen.filter((h) => h.s.setAt);
  const by = new Map<string, { key: string; at: number; settings: Record<string, unknown>; name?: string }>();
  for (const f of OWN) {
    const rank = (h: Seen, i: number): [number, number, string] => {
      const at = h.s.setAt![f] ?? 0;
      return [at, at === 0 && i === 0 ? 1 : 0, json(valueOf(h.s, f))];
    };
    const ranked = all.map((h, i) => ({ h, r: rank(h, i) }));
    const top = ranked.reduce<(typeof ranked)[number] | null>((a, b) => (!a || b.r[0] > a.r[0] || (b.r[0] === a.r[0] && (b.r[1] > a.r[1] || (b.r[1] === a.r[1] && b.r[2] > a.r[2]))) ? b : a), null);
    if (!top) continue;
    const value = valueOf(top.h.s, f);
    // A name is never taken back to none.
    if (f === "name" && !value) continue;
    const at = Math.max(1, top.r[0]);
    for (const h of all) {
      if (h === top.h || json(valueOf(h.s, f)) === top.r[2]) continue;
      const id = `${h.key}@${at}`;
      const c = by.get(id) ?? { key: h.key, at, settings: {} };
      if (f === "name") c.name = value as string;
      else c.settings[f] = value ?? null;
      by.set(id, c);
    }
  }
  return [...by.values()].flatMap((c) => [
    ...(c.name !== undefined ? [{ key: c.key, command: { kind: "owner_update", name: c.name, at: c.at } satisfies Command }] : []),
    ...(Object.keys(c.settings).length ? [{ key: c.key, command: { kind: "settings_update", settings: c.settings, at: c.at } as Command }] : []),
  ]);
}

/** A change only of what is the owner's own, which every host is to have. */
export const ofOwn = (c: Command): boolean => c.kind === "owner_update" || (c.kind === "settings_update" && Object.keys(c.settings).every((k) => (OWN_SETTINGS as readonly string[]).includes(k)));
