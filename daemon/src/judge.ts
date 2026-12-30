// What judges for every agent (`attention.ts`): the kit's own judges
// (`@rien7/agent/judge`), OpenAI's Decisions or System One at OpenRouter or
// TypeSafe, set by the owner. Kept in `host.db`, the key sealed with the
// daemon's (`seal.ts`); without one, nothing is judged.

import { type Judge, openaiDecisions, systemOne } from "@rien7/agent/judge";
import type { JudgeProvider, JudgeView } from "../../protocol/src/index.ts";
import { Refused } from "./refused.ts";
import { seal, unseal } from "./seal.ts";

const KEPT = "judge";
const PROVIDERS = new Set<JudgeProvider>(["openai", "openrouter", "typesafe"]);
/** System One's, there. */
export const OPENROUTER_URL = "https://openrouter.ai/api/alpha/decisions";

export interface JudgeGiven {
  provider: JudgeProvider;
  model?: string;
  url?: string;
  key: string;
}

/** The kit's judge for what the owner set. */
export function judgeOf(g: JudgeGiven): Judge {
  const o = { apiKey: g.key, ...(g.model ? { model: g.model } : {}) };
  if (g.provider === "openai") return openaiDecisions({ ...o, ...(g.url ? { url: g.url } : {}) });
  return systemOne({ ...o, ...(g.url ? { url: g.url } : g.provider === "openrouter" ? { url: OPENROUTER_URL } : {}) });
}

interface Kept extends JudgeView {
  sealed: string;
}

export interface Judges {
  view(): JudgeView | undefined;
  /** Null: none any more. Throws `invalid` for what is not right. */
  set(given: { provider: JudgeProvider; model?: string; url?: string; key?: string } | null): void;
  /** The one set now; `id` is another whenever it is set anew. Null: there is none, or its key does not open. */
  current(): { judge: Judge; id: string } | null;
}

export function createJudges(o: { get(key: string): string | null; set(key: string, value: string): void; key: Uint8Array; make?: (g: JudgeGiven) => Judge }): Judges {
  const make = o.make ?? judgeOf;
  const read = (): Kept | null => {
    try {
      const v = JSON.parse(o.get(KEPT) ?? "null") as Kept | null;
      return v && PROVIDERS.has(v.provider) && typeof v.sealed === "string" ? v : null;
    } catch {
      return null;
    }
  };
  let made: { raw: string; judge: Judge } | null = null;
  const invalid = (why: string): never => {
    throw new Refused("invalid", `judge: ${why}`);
  };
  return {
    view() {
      const k = read();
      return k ? { provider: k.provider, ...(k.model ? { model: k.model } : {}), ...(k.url ? { url: k.url } : {}) } : undefined;
    },
    set(given) {
      if (given === null) return o.set(KEPT, "null");
      if (!PROVIDERS.has(given.provider)) invalid("no such provider");
      const model = given.model?.trim();
      if (model !== undefined && model.length > 200) invalid("a model's name, 200 at most");
      const url = given.url?.trim();
      if (url && !(URL.canParse(url) && new URL(url).protocol === "https:")) invalid("https only");
      const was = read();
      const key = given.key?.trim() || (was?.provider === given.provider ? unseal(o.key, KEPT, was.sealed) : null) || invalid("a key");
      const kept: Kept = { provider: given.provider, ...(model ? { model } : {}), ...(url ? { url } : {}), sealed: seal(o.key, KEPT, key) };
      o.set(KEPT, JSON.stringify(kept));
    },
    current() {
      const raw = o.get(KEPT);
      if (made && made.raw === raw) return { judge: made.judge, id: raw };
      const k = read();
      const key = k && unseal(o.key, KEPT, k.sealed);
      if (!k || !key || !raw) return null;
      made = { raw, judge: make({ provider: k.provider, ...(k.model ? { model: k.model } : {}), ...(k.url ? { url: k.url } : {}), key }) };
      return { judge: made.judge, id: raw };
    },
  };
}
