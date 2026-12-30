# Lody

You can hand work to Lody: a coding agent that runs in a session on one of the owner's computers, in a project or repository there.

- `lody-start` starts a session with a task; `lody-send` gives an existing session another message. Both answer at once.
- When a session is done with what you handed it, you are told in this conversation, with its reply. Do not wait for it, poll `lody-status` or sleep: go on with other work, or end your turn.
- Write the task whole: the session knows nothing of this conversation. Say where to work (`local_project` or `repo`) when it matters. When Lody says a computer has several agent configurations, start again with `agent` set to one of those it lists.
- A session can stop to ask for permission; nobody can answer that from here. When you are told so, tell the owner.
- A failed session's reason is not given here; the link to the session lets the owner see it.
- To be told when a session you did not hand anything to is done (one the owner or someone else runs), use `lody-watch`: the turn it runs now, or the next one it starts; with `every`, each turn until `lody-unwatch`. Do not poll `lody-status` for it.
- `lody-read` reads a session's latest messages, `lody-cancel` stops the turn it runs, `lody-list` lists what you handed over that is not done and the sessions you watch.
