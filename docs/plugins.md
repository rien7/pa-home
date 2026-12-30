# Plugins

A plugin is a directory: a `plugin.json`, and any of `skills/<name>/SKILL.md`,
`mcp.json` (its MCP servers), `INSTRUCTIONS.md`, and code for the daemon. The
插件 page installs one from a directory on this computer or from a source, and
gives it to agents. `plugins/lody` is one with code and settings;
`examples/field-notes` one without.

## plugin.json

```json
{
  "name": "lody",
  "version": "0.1.0",
  "description": "What it is for, as the owner reads it.",
  "daemon": "daemon/index.ts",
  "settings": [
    { "name": "LODY_WORKSPACE", "label": "Lody workspace", "description": "…", "kind": "choice", "required": true, "options": "code" },
    { "name": "MODE", "kind": "choice", "options": [{ "value": "fast", "label": "Fast", "default": true }, { "value": "careful", "label": "Careful" }] },
    { "name": "NOTE", "kind": "text" },
    { "name": "TOKEN", "kind": "secret", "required": true }
  ]
}
```

- `settings`: what each agent that has it sets for it. `kind` is `text`, `secret`
  or `choice`; a choice's `options` are listed here, or are `"code"`: the plugin's
  code lists them when the owner opens its settings. A `${NAME}` that `mcp.json`
  uses and `settings` does not name is a secret that is needed. `label` and
  `description` are shown as the plugin wrote them.
- The values are sealed in the agent's data. Its MCP servers have them in their
  environment, its code as `api.values`; the app is shown those that are not
  secrets, and of a secret only that it is set.
- `daemon`: a module in the directory (`.ts`, `.js`, `.mts`, `.mjs`), whose
  default export is a `Plugin` (`protocol/src/plugin.ts`).

## Code

```ts
import type { Plugin } from "./plugin";   // protocol/src/plugin.ts, copied: types only

const plugin: Plugin = (api) => ({
  tools: [{
    name: "start",
    description: "For the model: what it does.",
    input: { type: "object", properties: { task: { type: "string" } }, required: ["task"] },
    effect: "write",
    async run(input, { where }) {
      const id = begin(String(input.task), () => api.tell(where, "It is done."));
      return { ok: true, text: `Begun: ${id}. You are told when it is done.` };
    },
  }],
  async options(setting, values, signal) { return [{ value: "a", label: "A", default: true }]; },
  close() { /* the agent stops */ },
});
export default plugin;
```

**It runs in the daemon's process and can do whatever the daemon can.** So it is
not run until the owner approved it: the plugin's page shows every file of it
and one hash of them all, and 批准 approves that hash. The approved files are
copied aside (`~/.pa-home/plugins/.code/<hash>`) and it is that copy that runs;
an update, or any file changed, is a new hash and waits for approval again.
Approving and taking it back are in the 日志. Until it is approved the rest of
the plugin works as without it.

- Its tools are the agent's as `<plugin>-<name>` and hang on projects as its
  servers do. So no input may have a field called `project`: that is the
  parameter a call names its project with, and a tool that has one is left out
  (the plugin shows it as failed, `field_clash`). They are asked about as the owner set for the plugin: `write` ones
  when it is "writes", all when "always". A tool should answer at once; what it
  waits for, it tells later.
- `api.tell(where, text, options?)` writes in the conversation the call came
  from (`where` is kept across restarts) and wakes the agent there. The agent
  reads it as from the plugin, from outside: what it does next is asked about as
  after reading any outside text. It is not shown as a message in the app, nor
  sent on to a messenger. What came from no call goes to `api.owner`, the
  conversation with the owner. The options (API 1.1):
  - `wake`: `now` (the default) wakes the agent at once, as a person's message
    does: an answer it waits for. `auto` wakes it as something that happened,
    at most six times an hour for all of the agent: what comes of itself, like
    a rule that fired. `later` wakes nobody: it is there at the agent's next
    turn. Whatever wakes the agent first takes along what waits.
  - `key`: it is told once. The same key with the same text is nothing new;
    with another text `tell` rejects.
  - `project`: what a call was given as `project`, when the plugin hangs on
    projects (each call is for one): the agent is told which it is about.
- `api.store` is its own, in the agent's data, `api.dir` a directory of its own;
  `api.signal` aborts when the agent stops, and `close` is called then.
- `options` is called in the running agent, with what is set now, at most 15
  seconds; what it throws is shown to the owner (`GET /options`).
- The agent's workers do not have it.
- `api.api` is the API's version: a new minor adds, a new major takes away or
  changes. 1.1 added `api.owner`, the options of `tell` and a call's `project`;
  a plugin that uses them and may run in a 1.0 daemon looks first.
- A module that throws or does not load leaves the agent running: the plugin is
  shown as failed, with why.

## A source of plugins

A source is an `index.json` the owner adds on the 插件 page, at an `https://`
address or one on this computer. Beside the app's extensions it can list
plugins:

```json
{
  "name": "pa-home",
  "extensions": [],
  "plugins": [
    { "name": "lody", "version": "0.1.0", "description": "…", "url": "lody/",
      "files": [{ "path": "plugin.json", "sha256": "…" }, { "path": "bin/run", "sha256": "…", "exec": true }] }
  ]
}
```

The daemon fetches each file from under `url`, refuses one whose sha256 is not
the one listed or a path that leads out, and installs what it fetched as from
that source; code in it still waits for approval.

`plugins/` in this repository is such a source:
`https://raw.githubusercontent.com/rien7/pa-home/main/plugins/index.json`.
It is not added by itself. After changing a plugin there, run
`bun scripts/plugins-index.ts`; `bun run check` fails while the index is stale.
A plugin's `test/` is not listed; its tests run with `bun run check`.
