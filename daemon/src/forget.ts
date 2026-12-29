// Old messages, forgotten: what a conversation said before a time is wiped
// from the record, with the files that came or went with it. What waits on
// someone stays: an open ask, a conversation the agent has not caught up with,
// a message still to be sent. A task's own exchange is not a conversation.

import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Inbox } from "@rien7/agent/inbox";
import { asksIn } from "@rien7/agent/kit";

/** Wiped rows go for good after this: until then a message sent again is known for the same. */
const ROWS_MS = 7 * 24 * 3_600_000;

export interface ForgetOptions {
  inbox: Inbox;
  agent: string;
  /** Streams that are tasks'. */
  tasks: ReadonlySet<string>;
  before: number;
  now: number;
  /** Where files that came in are kept. */
  files: string;
}

/** How many messages were forgotten. */
export async function forgetMessages({ inbox, agent, tasks, before, now, files }: ForgetOptions): Promise<number> {
  const waiting = new Set((await inbox.list(agent)).filter((i) => i.unread || i.waiting).map((i) => i.stream));
  const open = new Map<string, Set<number>>();
  const keeps = async (stream: string) => {
    let s = open.get(stream);
    if (!s) {
      const st = await inbox.stream(stream);
      // -1: all of it stays.
      s = new Set(!st || st.parent || tasks.has(stream) || waiting.has(stream) ? [-1] : (await asksIn(inbox, stream, 200)).filter((a) => a.decision.state === "open").map((a) => a.seq));
      open.set(stream, s);
    }
    return s;
  };
  let n = 0;
  const uris = new Set<string>();
  for (let after = 0; ; ) {
    const page = await inbox.kept({ after, limit: 200 });
    if (!page.length) break;
    for (const { entry: e } of page) {
      after = e.rev;
      if (Date.parse(e.at) >= before) continue;
      const stay = await keeps(e.stream);
      if (stay.has(-1) || stay.has(e.seq)) continue;
      const own = (e.body.attachments ?? []).map((a) => a.uri);
      if (!(await inbox.wipe(e.stream, e.seq))) continue;
      n++;
      for (const u of own) uris.add(u);
    }
  }
  // Only what the daemon put there itself: the agent's own work is its own.
  const kept = [...uris].filter((u) => u.startsWith("file://") && fileURLToPath(u).startsWith(`${files}/`));
  if (kept.length) await inbox.unattached(kept, (free) => free.forEach((u) => rmSync(fileURLToPath(u), { force: true })));
  await inbox.purge({ wipedBefore: new Date(now - ROWS_MS).toISOString() });
  return n;
}
