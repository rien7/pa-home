// An agent's sign-ins to servers over HTTP: the kit's `CredentialStore`, sealed
// in the agent's data, and those under way in the owner's browser. The servers
// the owner gave it by hand and those of its plugins share them, by address.

import type { Agent, CredentialStore, PartRef, SecretStore } from "@rien7/agent/kit";
import type { SignInProblem, SignInView } from "../../protocol/src/index.ts";
import { Refused } from "./refused.ts";

export interface SignIns {
  credentials: CredentialStore;
  /** Reads whether someone signed in to these, for `has`. */
  know(urls: readonly string[]): Promise<void>;
  has(url: string): boolean;
  /** Begins one: the page to open, and what names it. `at`: the part the kit signs in to for it, where that is another. */
  begin(kit: Agent, part: PartRef, redirectUrl: string, at?: PartRef): Promise<{ url: string; state: string }>;
  /** Where the browser was sent back to. */
  finish(kit: Agent | null, part: PartRef, given: string): Promise<void>;
  /** One under way, or how it ended. */
  view(part: PartRef): { signIn?: SignInView };
  /** What was under way is no more. */
  drop(part: PartRef): void;
}

/** What the kit keeps a server's sign-in under. */
export const canonical = (at: string) => {
  const u = new URL(at);
  u.hash = u.username = u.password = "";
  return u.href;
};

const PROBLEMS = new Set<SignInProblem>(["not_offered", "no_client", "expired", "mismatch", "refused", "failed"]);
const problemOf = (e: unknown): SignInProblem => {
  const r = (e as { reason?: SignInProblem }).reason;
  return r && PROBLEMS.has(r) ? r : "failed";
};
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createSignIns(o: { secrets: SecretStore; onChange(): void }): SignIns {
  const known = new Set<string>();
  const under = new Map<string, { url: string; expiresAt: number; state: string; problem?: SignInProblem }>();
  const key = (p: PartRef) => `${p.plugin}/${p.id}`;
  const credentials: CredentialStore = {
    get: async (url) => (await o.secrets.get(`mcp-login/${url}`)) as never,
    async put(url, c) {
      await o.secrets.set(`mcp-login/${url}`, c);
      known.add(url);
    },
    async delete(url) {
      await o.secrets.set(`mcp-login/${url}`, undefined);
      known.delete(url);
    },
  };
  return {
    credentials,
    async know(urls) {
      // One that does not open is none.
      for (const url of urls.map(canonical)) (await credentials.get(url).catch(() => undefined)) ? known.add(url) : known.delete(url);
    },
    has: (url) => known.has(canonical(url)),
    async begin(kit, part, redirectUrl, at = part) {
      try {
        const begun = await kit.login(at, { redirectUrl });
        under.set(key(part), begun);
        o.onChange();
        return begun;
      } catch (e) {
        throw new Refused(problemOf(e), text(e));
      }
    },
    async finish(kit, part, given) {
      const s = under.get(key(part));
      if (!s || !kit) throw new Refused("not_found", "no sign-in is under way");
      try {
        await kit.completeLogin(s.state, given);
        under.delete(key(part));
      } catch (e) {
        const problem = problemOf(e);
        // One given what belongs to another goes on.
        if (problem !== "mismatch" && under.get(key(part)) === s) under.set(key(part), { ...s, problem });
        throw new Refused(problem, text(e));
      } finally {
        o.onChange();
      }
    },
    view(part) {
      const s = under.get(key(part));
      return s ? { signIn: { url: s.url, expiresAt: s.expiresAt, ...(s.problem ? { problem: s.problem } : {}) } } : {};
    },
    drop: (part) => void under.delete(key(part)),
  };
}
