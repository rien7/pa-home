# Lody

An agent hands work to [Lody](https://github.com/LodyAI/Lody) and goes on: a session is started
(or given a message), the tool answers at once, and when the session is done the
agent is told in the conversation it asked from, with the reply. A session it
handed nothing to can be watched the same way.

## What it needs

- The `lody` CLI, signed in: on the daemon's PATH, or where Lody's installer
  puts it when it leaves PATH alone (`~/.local/bin/lody`, or the service it
  runs, `~/.lody/daemon-managed/service`). Elsewhere, set its path as
  **Lody CLI** (`LODY_CLI`). It is run with the daemon's HOME and PATH only.
  The `lody` inside Lody's desktop app (`Lody.app/Contents/Resources/…/cli/lody`)
  will not do: it is another CLI, without `session observe`, `workspace list`,
  `machine list` or `agent-config list`. With only the app, install the CLI
  with Lody's installer too.
- Its code approved, on the plugin's page: it runs in the daemon.
- For each agent that has it: **Lody workspace** (`LODY_WORKSPACE`), chosen from
  those the CLI can see, and if you like a **default computer** (`LODY_MACHINE`)
  and the **agent on it** (`LODY_AGENT`, such as Claude Code or Codex: needed
  when that computer has several).

## Tools

| Tool | Does |
| --- | --- |
| `lody-start` | Starts a session with a task: computer, agent, local project or repository, Agent Role, title. |
| `lody-send` | Gives a session a message: queued, or with `steer` into the turn that runs. |
| `lody-status` | How a session is now. |
| `lody-read` | Its latest messages. |
| `lody-cancel` | Cancels the turn it runs. |
| `lody-watch` | Tells when a session finishes a turn, though nothing was handed to it here: the one it runs now, or else the next it starts; with `every`, each from now on. |
| `lody-unwatch` | Stops that; what was handed to it here is still told. |
| `lody-list` | What was handed over and is not done, and the sessions watched. |

`start`, `send` and `cancel` change something and are asked about as you set.

## How it knows a session is done

By Lody's observation of sessions (`lody session observe`, JSON Lines version 1):
one process follows the workspace while something waits, and each job is looked
at by itself whenever that process (re)starts, so what ended meanwhile is told
too. What waits is kept in the agent's data, and is watched again after a
restart. It tells:

- done, failed or cancelled, how long it took, the link to the session, and the
  reply (cut at 6000 characters);
- that the reply is where it stopped, when a steer took its turn over;
- once, that the session waits for someone to allow something in Lody: that can
  only be answered there.

A watched session's turns are jobs like these, told where it was watched from:
one it runs when it is watched, one that starts later (from `turn.started`, or
from a reading of the session with a turn not seen before, so one that began
and ended while nothing followed is told too), but not the one already over.
A session is watched by one conversation at a time: watching it again replaces
the earlier. Watches are kept like jobs, and end when the session is deleted.

Why it failed is not in what the CLI can read; the link shows it in Lody.
Jobs are kept by workspace: those of another wait until it is chosen again.
