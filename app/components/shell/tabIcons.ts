// The tab bar's icons as documents, the way the system's bar takes them: the
// same Kubai Line shapes as `<Icon>`, as paths (base/icon-paths.ts) on their 24pt grid.
// The system tints them. The SF Symbol is what shows while one is not drawn yet.
import { paths } from "../base/icon-paths";

/** An icon of `<Icon>`'s as a document: its stroked parts drawn in lines, its filled ones filled. */
const doc = (name: keyof typeof paths) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${paths[name]
    .map(([how, d]: [string, string]) => (how === "f" ? `<path d="${d}" fill="#000" stroke="none"/>` : how === "fs" ? `<path d="${d}" fill="#000"/>` : `<path d="${d}"/>`))
    .join("")}</svg>`;

export type TabIconName = "now" | "streams" | "tasks" | "reminders" | "more";

export const tabIcons: Record<TabIconName, { svg: string; symbol: string }> = {
  now: { svg: doc("now"), symbol: "clock" },
  streams: { svg: doc("streams"), symbol: "ellipsis.message" },
  tasks: { svg: doc("tasks"), symbol: "square.3.layers.3d" },
  reminders: { svg: doc("reminders"), symbol: "bell" },
  more: { svg: doc("more"), symbol: "ellipsis" },
};
