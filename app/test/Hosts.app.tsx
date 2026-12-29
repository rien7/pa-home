// A test entry: this machine's daemon and the ones the app keeps, each played
// by a fixture that writes what it was sent on screen, by the host's key. One
// kept at port 4399 cannot be reached. What the app writes down is on screen too.
import { mount, signal, Storage, type StorageModule, Text, View } from "nsh";

import type { ActionView, Command, Snapshot } from "../../protocol/src/index.ts";
import { type Desk, fixedDesk } from "../data/desk";
import { actions, mini, models, templated, usual } from "../data/fixture";
import { hostsOf, mergedDesk } from "../data/hosts";
import { Root } from "../screens/Root";

const sent = signal<string[]>([]);
const kept = signal("");
const storage = { ...Storage, getItem: (k) => Storage.getItem(k), setItem: async (k, v) => (kept.set(v), Storage.setItem(k, v)) } as StorageModule;
const line = (c: Command) => (c.kind === "agent_create" || c.kind === "agent_update" ? `${c.kind} ${"agent" in c ? c.agent : "-"} ${c.spec.name} on ${c.spec.runtime}${c.kind === "agent_create" && c.from ? ` like ${c.from.agent ?? c.from.template}` : ""}` : c.kind === "settings_update" ? `settings_update ${JSON.stringify(c.settings)}` : Object.values(c).join(" "));

const played = (key: string, url: string, start: Snapshot, log: ActionView[]): Desk => {
  const now = signal(start);
  return {
    ...fixedDesk(start, { "work/chat": [{ seq: 4, at: start.now, author: "work", person: false, text: `chat of ${key || "here"}` }] }, {}, models, null, log, []),
    snapshot: () => now(),
    url: () => url,
    link: () => (url.endsWith(":4399") ? "down" : "live"),
    async command(c) {
      sent.set([...sent(), `${key || "here"}: ${line(c)}`]);
      const s = now();
      if (c.kind === "pair_begin") now.set({ ...s, pairing: { code: "K7MW-Q2XF", expiresAt: s.now + 600_000 } });
      if (c.kind === "pair_cancel") now.set({ ...s, pairing: undefined });
      if (c.kind === "device_remove") now.set({ ...s, devices: s.devices.filter((d) => d.id !== c.id) });
      if (c.kind === "agent_create") return { ok: true, agent: "new" };
      return { ok: true };
    },
  };
};

const theirs: ActionView[] = [{ id: actions[0]!.id, at: usual.now - 1000, agent: { id: "work", name: "家务 PA" }, did: { kind: "agent_pause" }, undo: true }];
const hosts = hostsOf(played("", "http://127.0.0.1:4319", { ...usual, devices: [{ id: 7, name: "旧笔记本", at: usual.now - 86_400_000 }] }, actions), { storage, open: (h) => played(h.key, h.url, { ...mini, templates: templated.templates.slice(0, 1) }, theirs) });
const desk = mergedDesk(hosts);

mount(() => (
  <View class="flex-1">
    <Root desk={desk} hosts={hosts} />
    <Text>{`kept: ${kept()}`}</Text>
    <Text>{`sent: ${sent().join(" | ") || "none"}`}</Text>
  </View>
));
