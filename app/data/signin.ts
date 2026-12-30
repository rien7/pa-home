// Begins a sign-in to a plugin's server and opens its page.
import { openUrl } from "nsh";

import type { CommandResult } from "../../protocol/src/index.ts";
import type { Desk } from "./desk";

/** A server: one the owner gave the agent by hand, or one of a plugin. */
export type ServerAt = { agent: string; name: string; package?: string; /** Of one that is for a project alone. */ project?: string };

/** What the browser says in the end. */
const say = { done: "登录好了，可以关掉这一页，回到应用里", failed: "没登录成，回到应用里再试一次" };

export const opens = (url: string): Promise<boolean> =>
  openUrl(url)
    .then((o) => o.opened)
    .catch(() => false);

export async function beginSignIn(desk: Desk, { agent, name, package: of, project }: ServerAt): Promise<{ ok: true; url?: string; opened: boolean } | Extract<CommandResult, { ok: false }>> {
  const r = await desk.command({ kind: "plugin_login", agent, name, ...(of ? { package: of } : {}), ...(project ? { project } : {}), say });
  if (!r.ok) return r;
  return { ok: true, ...(r.open ? { url: r.open } : {}), opened: r.open ? await opens(r.open) : true };
}
