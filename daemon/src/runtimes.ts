// Whether a runtime can run an agent now: installed, usable, signed in.

import type { AvailableInstallation, Runtime } from "@botiverse/oar";
import type { AgentProblem } from "../../protocol/src/index.ts";

export type RuntimeCheck = { ok: true; installation: AvailableInstallation } | { ok: false; problem: AgentProblem };

const PROBE_MS = 15_000;

const no = (kind: AgentProblem["kind"], detail?: string): RuntimeCheck => ({ ok: false, problem: { kind, ...(detail ? { detail } : {}) } });

export async function checkRuntime(id: string, runtime: Runtime | undefined): Promise<RuntimeCheck> {
  if (!runtime) return no("runtime_missing", `no runtime called ${id}`);
  // One without a probe is compiled in.
  const found = runtime.installation ? await runtime.installation({ timeoutMs: PROBE_MS }) : ({ kind: "available", via: "bundled" } as const);
  if (found.kind === "not_found") return no("runtime_missing");
  if (found.kind === "unsupported") return no("runtime_unsupported", found.reason);
  // Only a plain "signed out" stops it: what the runtime cannot tell, its first turn will.
  const auth = await runtime.authStatus?.(found, { timeoutMs: PROBE_MS }).catch(() => null);
  if (auth?.kind === "logged_out") return no("not_logged_in", auth.detail);
  return { ok: true, installation: found };
}

/** What a failed turn says about its runtime (oar's failure class); null: nothing that lasts. */
export function turnProblem(failure: string | undefined): AgentProblem["kind"] | null {
  if (failure === "auth") return "not_logged_in";
  if (failure === "quota" || failure === "billing") return "quota";
  return null;
}
