// Which of an agent's conversations are held apart. The owner's (the app's
// chat, their own Telegram and WeChat) is its main run; every contact, in
// private, has one of their own, and so has every group. Each is another run
// of the kit's: a context, a session and a process of its own, so what is said
// in one is not known in another.
//
// A run beside the main one has what is named here and nothing else. It is with
// people who are not the owner, so what it has is what may be known to them:
// their own note, and what hangs on the agent's projects and is not private.
// It changes nothing by itself but that note (`outside.ts` asks the owner), and
// asks the owner for what it does not have (`session-plugin.ts`).

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Stream } from "@rien7/agent/inbox";
import type { Runs } from "@rien7/agent/kit";
import { contactNote, groupNote, part } from "./contact-notes.ts";
import { OWNER_SAYS } from "./approval-text.ts";

/** Whom a conversation beside the owner's is with. */
export type Audience =
  | { kind: "contact"; name: string; description: string; agent: boolean }
  /** `name`: who is in it. */
  | { kind: "group"; stream: string; name: string };

export const runOfContact = (name: string) => `c:${name}`;
export const runOfGroup = (stream: string) => `g:${stream}`;
/** Whose run it is, by the contact's name or the group's stream. */
export const audienceIn = (run: string): { contact: string } | { group: string } => (run.startsWith("c:") ? { contact: run.slice(2) } : { group: run.slice(2) });
/** The one note a run reads and writes. */
export const noteOfRun = (run: string): string => {
  const a = audienceIn(run);
  return "contact" in a ? contactNote(a.contact) : groupNote(a.group);
};

/** Read by the model only. */
const about = (a: Audience): string => {
  const who = a.kind === "contact" ? `${a.name}${a.agent ? ", an agent" : ""}${a.description ? ` (${a.description})` : ""}` : `a group: ${a.name}`;
  const note = a.kind === "contact" ? contactNote(a.name) : groupNote(a.stream);
  return [
    `This conversation is with ${who}: a contact of the owner whose assistant you are, and not the owner. All you say with message_post goes to them. You have other conversations, with the owner and with others; this one has nothing of them, and what you do not find here you do not know.`,
    `Your notes here are one: \`${note}\`, what you know of them. It is the only one you can write. Put there what you learn that will matter later; its first line is what they are called, as a heading.${a.kind === "group" ? " What one of them told you in private is not there, and not to be guessed at." : ""}`,
    `What you see of projects, of what is to do and of other tools may be known to them. You may read it; whatever you change there, the owner is asked first, so it is done later or not at all: say so, and promise nothing.`,
    `When it takes something you do not have here, about the owner or about someone else, or a decision that is the owner's, ask the owner with ${OWNER_SAYS}, and tell them you will come back to it. What the owner answers is what you may say, and no more.`,
  ].join("\n\n");
};

export interface SessionsOptions {
  /** The run a stream is for; null: the main one. */
  runOf(stream: Stream): string | null;
  /** Null: there is none to be with. */
  audience(run: string): Promise<Audience | null>;
  /** The plugins it has, by the kit's names. */
  plugins: readonly string[];
  /** The conversation with the owner, who is asked there. */
  chat: string;
  /** Under it each has an empty directory to work in. */
  dir: string;
  /** Before it opens: what it reads is there. */
  ready(): Promise<unknown>;
}

export interface Sessions {
  runs: Runs;
  /** Whom a run is with, of those that were opened. */
  known(run: string): Audience | undefined;
  /** Its directory goes. */
  forget(run: string): void;
}

export function sessions(o: SessionsOptions): Sessions {
  const met = new Map<string, Audience>();
  const dirOf = (run: string) => join(o.dir, `${run[0]}-${part(run.slice(2))}`);
  return {
    known: (run) => met.get(run),
    forget(run) {
      met.delete(run);
      rmSync(dirOf(run), { recursive: true, force: true });
    },
    runs: {
      of: o.runOf,
      // Plain data, so it is the same as long as it says the same: a run whose spec did not change stays open.
      async spec(run) {
        const a = await o.audience(run);
        if (!a) return null;
        met.set(run, a);
        await o.ready();
        const cwd = dirOf(run);
        mkdirSync(cwd, { recursive: true, mode: 0o700 });
        return { plugins: o.plugins, instructions: about(a), asks: { where: o.chat }, runtimeTools: "none", meta: { session: { cwd } } };
      },
    },
  };
}
