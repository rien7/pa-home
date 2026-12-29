// The daemon as the app shows it: which one it is, where it runs, and whether
// it starts at login.

import type { HostView } from "../../protocol/src/index.ts";
import pkg from "../package.json";
import { selfCommand } from "./instance.ts";
import { Refused } from "./refused.ts";
import { type Service, service } from "./service.ts";
import { machineZone } from "./settings.ts";

export interface Machine {
  view(): HostView;
  /** Starts it at login from now on, or no longer. */
  atLogin(on: boolean): Promise<void>;
}

/** `service: null`: not this daemon's to say (the demo). */
export function thisMachine(o: { home: string; service?: Service | null; command?: string[]; now?: () => number }): Machine {
  const manager = o.service === undefined ? service() : o.service;
  const startedAt = (o.now ?? Date.now)();
  const versions = { daemon: pkg.version, kit: pkg.dependencies["@rien7/agent"], oar: pkg.dependencies["@botiverse/oar"] };
  return {
    view: () => ({ versions, startedAt, home: o.home, timeZone: machineZone(), service: manager ? { kind: manager.kind, on: manager.installed() } : null }),
    async atLogin(on) {
      if (!manager) throw new Refused("unsupported", "no service manager here (launchd or systemd)");
      await manager.atLogin(on ? [...(o.command ?? selfCommand()), "--home", o.home] : null);
    },
  };
}
