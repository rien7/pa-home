// The tab bar's icons as documents, the way the system's bar takes them: the
// plugin icons' shapes (base/Icon.tsx) on the same 16pt grid. The system tints
// them. The SF Symbol is what shows while one is not drawn yet.
const doc = (d: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

export type TabIconName = "now" | "streams" | "tasks" | "reminders" | "more";

export const tabIcons: Record<TabIconName, { svg: string; symbol: string }> = {
  now: { svg: doc('<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>'), symbol: "clock" },
  streams: { svg: doc('<path d="M4.5 3h7A2.5 2.5 0 0 1 14 5.5v3a2.5 2.5 0 0 1-2.5 2.5H7l-3 2.5V11a2.5 2.5 0 0 1-2-2.5v-3A2.5 2.5 0 0 1 4.5 3z"/>'), symbol: "bubble.left" },
  tasks: { svg: doc('<rect x="2.5" y="6" width="11" height="7.5" rx="2"/><path d="M4.5 3.5h7"/>'), symbol: "tray" },
  reminders: { svg: doc('<path d="M4 11V7.5a4 4 0 0 1 8 0V11z"/><path d="M6.5 13.5h3"/>'), symbol: "bell" },
  more: { svg: doc('<g fill="#000" stroke="none"><circle cx="3.5" cy="8" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="12.5" cy="8" r="1.4"/></g>'), symbol: "ellipsis" },
};
