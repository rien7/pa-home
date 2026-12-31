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
  ],
  "events": [
    { "kind": "meeting", "description": "A meeting on the owner's calendar, with when it begins.", "at": "starts" },
    { "kind": "task", "description": "A task with its due time.", "at": "due" }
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
- `events`: what its code tells of with `api.emit`, for the agent's rules to
  watch (below). A `kind` is lowercase letters, digits and `_.:-`; the
  `description` is read by the agent, so it says what the record holds. `at`
  says what an event's `at` is: when it begins (`starts`), or by when it is to
  be done (`due`). The agent looks at such an event of itself then (below,
  Attention); without `at`, only rules do.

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
  async situation(signal) { return "2 tasks overdue; 3 meetings left today"; },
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
- `api.emit({ kind, key, text, at?, record?, gone? })` tells of something that
  happened, or will (API 1.2): the agent's rules that watch that kind fire
  (below). It wakes nobody of itself. `key` is the thing in the plugin's terms
  (an event's id): told again by it, it is that one as it is now, and a rule
  of the event fires again only when something of it changed; `gone: true`
  says it is no more. `at` (ms) is when it will be, for a rule that fires so
  long before; `record` (JSON, up to 20000 characters) is what a rule's
  conditions are tried on; `text` is what the agent reads. A kind that
  `events` does not name is refused. What is told of is kept a week, what
  says when it will be until a day after that. `standing: true` (API 1.3)
  tells of what is the case, not news: what is open when the code starts, or
  what it finds when it looks again. It is kept like the rest (so `before`
  rules fire before it, and the agent looks at it when it is due), but no rule
  of the event fires for it, and it is not judged as news. Told again without
  it once it changed, it is news.
- `situation(signal)` (API 1.3) says, in a few lines, how things stand now:
  what is open, what is due today, what is out of the ordinary. The agent asks
  it when it looks over the owner's day (below), at most 15 seconds, and reads
  2000 characters of it; null says nothing. What it says the same as at the
  last look is nothing new, so say it the same way while nothing changed (no
  "now" and no "in 5 minutes" in it).
- `api.store` is its own, in the agent's data, `api.dir` a directory of its own;
  `api.signal` aborts when the agent stops, and `close` is called then.
- `options` is called in the running agent, with what is set now, at most 15
  seconds; what it throws is shown to the owner (`GET /options`).
- The agent's workers do not have it.
- `api.api` is the API's version: a new minor adds, a new major takes away or
  changes. 1.1 added `api.owner`, the options of `tell` and a call's `project`;
  1.2 added `api.emit` and `events`; 1.3 `standing`, `situation` and the `at`
  of `events`. A plugin that uses them and may run in an older daemon looks
  first.
- A module that throws or does not load leaves the agent running: the plugin is
  shown as failed, with why.

## Rules

An agent sets rules with its own tools (`rule_create`, `rule_update`,
`rule_remove`, `rule_list`, and `rule_events` and `rule_test` to see what its
plugins tell of and try one first). A rule fires
- at times (`times`), at a time of day in the owner's zone on some weekdays
  (`daily`), or every so many hours (`hours`);
- when a plugin tells of an event of a kind (`event`), or so many minutes
  before what it tells of will begin (`before`), where conditions on its
  `record` hold (`eq`, `ne`, `contains`, `regex`, `gt`, `lt`, `in`, `exists`
  on a path of keys).

It may end at a time, after so many times, or when the agent sees that what it
was told to wait for is so. When one fires, a line in the conversation it was
set in says which and what to do; it wakes the agent as something that
happened (as `tell`'s `auto`), or at once when it is a reminder of the
owner's. What a plugin told of is in it as the plugin's, from outside. A time
that passed while the agent was down fires once when it is back; `before` only
while what it is before has not begun. The 提醒 page lists the rules, with their
next times in the week; the owner pauses one, lets it go on or removes it,
and can undo each in the 日志.

## Attention

What a plugin tells of and no rule takes goes nowhere else, unless the agent
pays attention to that plugin. Each agent has a list of sources whose news is
put to a judge before the agent is woken for it:
- a plugin that tells of something (`events`), for all it tells of or for one
  kind of it: what no rule took is written into the owner's chat, to be
  judged;
- a group it reads along in: without it, anyone else writing there wakes it;
- a contact's own conversation: without it, every message wakes it.

The judge is the kit's (`@rien7/agent/judge`): OpenAI's Decisions, or System
One at OpenRouter or TypeSafe, set once for every agent in 设置 › 判断, its key
sealed and never shown. It is asked whether to wake the agent, which of the
agent's concerns this is about, and how soon. Below the agent's level (安静
0.8, 一般 0.6, 积极 0.4) the entries are marked read, and the agent is told so
at its next turn. Within the owner's quiet hours, what is not for now waits
until they end. Otherwise it wakes, and is told why ("it is about 快递, which
you pay attention to; it is for today"). Judge calls are limited (60 an hour,
500 a day). Without a judge, or with attention off, nothing is judged and all
is as before.

An agent also looks of itself, not only at what comes in, and each look is
judged as what comes in is:
- **When it is due.** What a plugin on the list tells of with an `at` that
  `events` says the meaning of is looked at: what `starts`, half an hour
  before; what is `due`, then, two hours after, and at the end of the next
  quiet hours, while the plugin still tells of it. Moved, it is looked at
  when it is now; gone, not at all.
- **What it said it would look at again.** The agent has `watch`,
  `watch_list` and `watch_cancel`: at that time it is told of it again, with
  what it wrote. That wakes it also where nothing is judged.
- **A round over the owner's day.** While there is a judge and a plugin on
  the list, every hour and a half while things change and less often while
  they do not (up to four hours): what the plugins on the list told of that is
  open or soon, and what their code says (`situation`), beside how it stood at
  the last look. The first round is a quarter of an hour after the quiet hours
  end, the last an hour before they begin. When nothing changed nothing is
  judged; the judge is told to wake the agent only for what is new or more
  pressing since.

The owner sets the concerns, the sources, the level and on or off on the 提醒
page (关注), and sees the looks to come and what the last judgings made of
what came in. The agent
has `attention_get` and `attention_update`. With these it may add concerns,
remove its own, put sources on the list or take them off, and lower the level,
20 times a day at most. Raising the level, turning attention on or off, and
removing the owner's concerns are the owner's to do. Each change the agent
makes is in the 日志, to undo.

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
