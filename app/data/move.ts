// An agent moves from one computer to another, through this app: the two
// daemons do not know each other. It stops where it is before anything is
// copied, so it never runs in two places, and is taken back there when it does
// not arrive. What it had stays there for as long as any removed agent's.
import type { AgentView, RefusalCode } from "../../protocol/src/index.ts";
import type { HostState } from "./hosts";

export type Moved =
  | { ok: true; id: string }
  /** `stays`: it is where it was; `away`: it is stopped there, and could not be started again; `unsure`: the other one did not answer in the end, and may have it. */
  | { ok: false; where: "stays" | "away" | "unsure"; why: "taken" | "lost" | "refused"; code?: RefusalCode };

/** Whether the other computer has that place free, as far as it can be seen from here. */
export const roomFor = (id: string, to: HostState) => !to.desk.snapshot()?.agents.some((a) => a.id === id);

/** What this machine is to the others. */
const ANOTHER = "另一台电脑";

/** `id`: as its own computer calls it. `onProgress`: a share of all there is to carry. */
export async function moveAgent(from: HostState, to: HostState, agent: Pick<AgentView, "id" | "state">, onProgress: (share: number) => void): Promise<Moved> {
  const { id } = agent;
  if (!roomFor(id, to)) return { ok: false, where: "stays", why: "taken" };
  const left = await from.desk.command({ kind: "agent_remove", agent: id, to: to.key ? to.name : ANOTHER });
  if (!left.ok) return { ok: false, where: "stays", why: left.code ? "refused" : "lost", ...(left.code ? { code: left.code } : {}) };
  const back = async (why: "taken" | "lost" | "refused", code?: RefusalCode): Promise<Moved> => {
    const r = await from.desk.command({ kind: "agent_restore", agent: id });
    return { ok: false, where: r.ok ? "stays" : "away", why, ...(code ? { code } : {}) };
  };

  let path: string | undefined;
  let taken: string | undefined;
  for (let at = 0; !path; ) {
    const piece = left.path ? await from.desk.piece(left.path, at) : null;
    if (!piece?.bytes.byteLength) return back("lost");
    const r = await to.desk.give({ ...(taken ? { id: taken } : {}), from: at, size: piece.size, bytes: piece.bytes });
    if (!r.ok) return back("lost");
    taken = r.id;
    path = r.path;
    at += piece.bytes.byteLength;
    onProgress(at / piece.size);
  }

  const there = await to.desk.command({ kind: "backup_restore", path, ...(agent.state === "paused" ? { paused: true } : {}) });
  if (there.ok) return { ok: true, id };
  // Said by the daemon: it does not have it. Else nobody knows: started here again, it might run in both.
  if (there.code) return back(there.code === "taken" ? "taken" : "refused", there.code);
  return { ok: false, where: "unsure", why: "lost" };
}
