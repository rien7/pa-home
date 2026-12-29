// Which plugins hang on which projects (`host.db`): a mount is a plugin and a
// project. What is written down is where it is otherwise than by default, so
// nothing has to be entered for a new project or agent, and taken off, a
// plugin keeps what it had there.
//
// The plugins here are pa-home's own, notes and todos, which give each project
// data of its own. An agent's MCP servers and installed plugins hang on its own
// project and nowhere else (`homesOf`): a server for each mount is the kit's to
// give, and once it does, they are written down here like the others.

import type { Database } from "bun:sqlite";
import type { OwnPlugin } from "../../protocol/src/index.ts";
import { agentOfHome, homeOf, OWNER } from "./project-ids.ts";

export const OWN_PLUGINS = ["memory", "todo"] as const satisfies readonly OwnPlugin[];
export const isOwnPlugin = (x: unknown): x is OwnPlugin => (OWN_PLUGINS as readonly unknown[]).includes(x);

/** A new project has its notes; there are todos about the owner. */
const byDefault = (project: string, plugin: OwnPlugin): boolean => plugin === "memory" || project === OWNER;

/** The notes about the owner and an agent's own: every session starts from them. */
export const isFixed = (project: string, plugin: OwnPlugin): boolean => plugin === "memory" && (project === OWNER || agentOfHome(project) !== null);

/** Where the plugins the owner gave an agent hang. */
export const homesOf = (agent: string): string[] => [homeOf(agent)];

/** As it goes into an archive: what is otherwise than by default. */
export type KeptMounts = Partial<Record<OwnPlugin, boolean>>;

export interface MountStore {
  has(project: string, plugin: OwnPlugin): boolean;
  set(project: string, plugin: OwnPlugin, mounted: boolean): void;
  kept(project: string): KeptMounts;
  /** All of a project's, in place of what there is. */
  replace(project: string, mounts: KeptMounts): void;
}

export function mountStore(db: Database): MountStore {
  const set = (project: string, plugin: OwnPlugin, mounted: boolean) => {
    if (mounted === byDefault(project, plugin)) db.query("delete from project_mounts where project = ? and plugin = ?").run(project, plugin);
    else db.query("insert into project_mounts (project, plugin, mounted) values (?, ?, ?) on conflict (project, plugin) do update set mounted = excluded.mounted").run(project, plugin, mounted ? 1 : 0);
  };
  return {
    has(project, plugin) {
      if (isFixed(project, plugin)) return true;
      const r = db.query("select mounted from project_mounts where project = ? and plugin = ?").get(project, plugin) as { mounted: number } | null;
      return r ? r.mounted === 1 : byDefault(project, plugin);
    },
    set,
    kept: (project) => Object.fromEntries((db.query("select plugin, mounted from project_mounts where project = ? order by plugin").all(project) as { plugin: OwnPlugin; mounted: number }[]).map((r) => [r.plugin, r.mounted === 1])),
    replace(project, mounts) {
      db.query("delete from project_mounts where project = ?").run(project);
      for (const plugin of OWN_PLUGINS) if (typeof mounts[plugin] === "boolean") set(project, plugin, mounts[plugin]);
    },
  };
}
