// Tells the owner when something waits for them while they look elsewhere: a
// system notification per open ask, taken back when the ask is answered or
// gone, and their number on the app's icon. Pressing one opens its ask.
import { effect, Notifications, type NotificationPermission, type NotificationsModule, signal, untracked } from "nsh";
import { focusedWindow } from "nsh/desktop";

import type { Desk } from "./desk";
import { quotaWarnings } from "./usage";
import { askAlert, openAsks, quotaAlert } from "./words";

export type AskRef = { agent: string; id: string };

export interface Alerts {
  /** The system's word on it; null until it said it. `default`: the owner was never asked. */
  permission: () => NotificationPermission | null;
  /** Asks for the permission, with the system's own prompt: only on the owner's press. */
  request: () => void;
  /** `open` is called with what a pressed notification is about, the one that started the app included. */
  onOpen: (open: (to: AskRef | "usage") => void) => void;
}

const keyOf = (a: AskRef) => `${a.agent}/${a.id}`;
/** A limit's; no agent's id has a colon. */
const LIMIT = "limit:";
const refOf = (key: string): AskRef | "usage" => (key.startsWith(LIMIT) ? "usage" : { agent: key.slice(0, key.indexOf("/")), id: key.slice(key.indexOf("/") + 1) });

/** `looking`: the owner has the app in front, where 等你 already says it. */
export function askAlerts(desk: Desk, system: NotificationsModule = Notifications, looking: () => boolean = () => !!focusedWindow()): Alerts {
  const permission = signal<NotificationPermission | null>(null);
  const heard = (p: Promise<NotificationPermission>) => void p.then((v) => permission.set(v)).catch(() => permission.set("unavailable"));
  const quietly = (p: Promise<unknown>) => void p.catch(() => {});
  heard(system.permission());

  /** What came within the owner's quiet hours and is still open: told after them. */
  const kept = new Set<string>();
  /** The asks open at the last snapshot. Null before the first: what already waits when the app opens is on its first screen. */
  let known: Set<string> | null = null;
  effect(() => {
    const s = desk.snapshot();
    if (!s) return;
    const open = openAsks(s);
    const keys = new Set(open.map(keyOf));
    const before = known;
    known = keys;
    untracked(() => {
      if (before) {
        // Looking at the app, the owner sees all of them.
        if (looking()) kept.clear();
        else
          for (const a of open) {
            const k = keyOf(a);
            if (before.has(k) && !kept.has(k)) continue;
            if (s.settings.notify && s.quietUntil) kept.add(k);
            else {
              kept.delete(k);
              if (s.settings.notify) quietly(system.show({ id: k, ...askAlert(a, s) }));
            }
          }
        for (const k of before)
          if (!keys.has(k)) {
            kept.delete(k);
            quietly(system.close(k));
          }
      }
      if (before?.size !== keys.size) quietly(system.setBadge(keys.size));
    });
  });

  /** The limits told of, once each until they start again. */
  let warned: Set<string> | null = null;
  effect(() => {
    const s = desk.snapshot();
    if (!s) return;
    const now = quotaWarnings(s);
    const before = warned;
    // Not told in quiet hours: they are new after them.
    if (before && s.quietUntil) return;
    warned = new Set([...(before ?? []), ...now.map((q) => q.key)]);
    untracked(() => {
      if (before && s.settings.notify && !looking()) for (const q of now) if (!before.has(q.key)) quietly(system.show({ id: `${LIMIT}${q.key}`, ...quotaAlert(q, s.now) }));
    });
  });

  return {
    permission,
    request: () => heard(system.requestPermission()),
    onOpen: (open) => void system.on("press", ({ id }) => open(refOf(id))),
  };
}
