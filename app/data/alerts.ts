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
        const away = !looking();
        for (const a of open) if (away && !before.has(keyOf(a))) quietly(system.show({ id: keyOf(a), ...askAlert(a, s) }));
        for (const k of before) if (!keys.has(k)) quietly(system.close(k));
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
    warned = new Set([...(before ?? []), ...now.map((q) => q.key)]);
    untracked(() => {
      if (before && !looking()) for (const q of now) if (!before.has(q.key)) quietly(system.show({ id: `${LIMIT}${q.key}`, ...quotaAlert(q, s.now) }));
    });
  });

  return {
    permission,
    request: () => heard(system.requestPermission()),
    onOpen: (open) => void system.on("press", ({ id }) => open(refOf(id))),
  };
}
