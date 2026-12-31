// The whole app on a synthetic snapshot, with a desk that writes every command
// it gets on screen, so a test can read what was sent.
import { signal, Text, View } from "nsh";

import type { Command, CommandResult, MemoryView, Snapshot } from "../../protocol/src/index.ts";
import { fixedDesk } from "../data/desk";
import { actions, backups, diagnostics, memory, messages, models } from "../data/fixture";
import { Root } from "../screens/Root";

const line = (c: Command) =>
  c.kind === "agent_create" || c.kind === "agent_update" ? `${c.kind} ${c.kind === "agent_update" ? `${c.agent} v${c.version} ` : ""}${JSON.stringify(c.spec)}${c.kind === "agent_create" && c.from ? ` from ${JSON.stringify(c.from)}` : ""}${c.kind === "agent_create" && c.self ? ` self ${JSON.stringify(c.self)}` : ""}` :
  c.kind === "settings_update" ? `settings_update ${JSON.stringify(c.settings)}` :
  c.kind === "attention_set" ? `attention_set ${c.agent} ${JSON.stringify({ ...c, kind: undefined, agent: undefined })}` :
  c.kind === "judge_set" ? `judge_set ${JSON.stringify(c.judge)}` :
  c.kind === "contact_save" ? `contact_save ${c.agent} ${JSON.stringify(c.contact)}` :
  c.kind === "plugin_add" || c.kind === "plugin_update" ? `${c.kind} ${c.agent} ${JSON.stringify(c.plugin)}` :
  c.kind === "plugin_login" ? `plugin_login ${c.agent} ${c.package ? `${c.package}/` : ""}${c.name}` :
  c.kind === "package_set" && (c.values || c.ask) ? `package_set ${c.agent} ${c.package} ${JSON.stringify({ ask: c.ask, values: c.values })}` :
  c.kind === "project_save" ? `project_save ${c.project ?? "-"} ${c.name} [${c.agents.join(",")}]${c.cwd ? ` in ${c.cwd}` : ""}` :
  c.kind === "project_status" ? `project_status ${c.project} v${c.version} ${JSON.stringify(c.text)}` :
  c.kind === "plugin_mount" ? `plugin_mount ${c.project} ${c.plugin === "todo" ? c.plugin : `${c.plugin} ${c.agent}/${c.name}`} ${c.on ? "on" : "off"}` :
  c.kind === "mount_set" ? `mount_set ${c.project} ${c.plugin === "todo" || c.plugin === "memory" ? c.plugin : `${c.plugin} ${c.agent}/${c.name}`} ${c.private ? "private" : "open"}` :
  c.kind === "mount_values" ? `mount_values ${c.project} ${c.plugin} ${c.agent}/${c.name} ${JSON.stringify(c.values)}` :
  c.kind === "todo_add" ? `todo_add ${c.project} ${c.agent ?? c.by} ${c.text}` :
  c.kind === "todo_change" ? `todo_change ${c.project} ${c.todo} v${c.version} ${JSON.stringify({ text: c.text, by: c.by, agent: c.agent, done: c.done })}` :
  c.kind === "todo_remove" ? `todo_remove ${c.project} ${c.todo} v${c.version}` :
  c.kind === "revoke_grant" ? `revoke_grant ${c.agent} ${c.principal} ${c.what}` : c.kind === "memory_edit" ? `memory_edit ${c.project} ${c.edits.map((e) => `${e.key}:${e.index}=${e.text ?? "-"}`).join(",")}` : Object.values(c).join(" ");

export function Recorded(props: { snapshot: Snapshot; /** By project. */ memory?: Record<string, MemoryView>; /** What the daemon would do: the next snapshot, and what it answers, `later`: after so many ms. */ apply?: (c: Command, s: Snapshot) => { snapshot?: Snapshot; result?: CommandResult; later?: number } }) {
  const sent = signal<Command[]>([]);
  const now = signal(props.snapshot);
  const desk = {
    ...fixedDesk(props.snapshot, messages, props.memory ?? memory, models, diagnostics, actions, backups),
    snapshot: () => now(),
    // As it is now: its code may have been approved meanwhile.
    options: (agent: string, plugin: string, setting: string, over?: Record<string, string>) => fixedDesk(now()).options(agent, plugin, setting, over),
    async command(c: Command) {
      sent.set([...sent(), c]);
      const did = props.apply?.(c, now());
      if (did?.snapshot) now.set(did.snapshot);
      if (did?.later) await new Promise((r) => setTimeout(r, did.later));
      return did?.result ?? { ok: true as const };
    },
  };
  return (
    <View class="flex-1">
      <Root desk={desk} />
      <Text>{sent().length ? `sent: ${sent().map(line).join(" | ")}` : "sent: none"}</Text>
    </View>
  );
}
