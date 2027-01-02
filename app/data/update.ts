// The app's own updates (`nsh/updater`): whether there is a newer one, getting
// it, and putting it in the place of this one. It looks when the app starts and
// twice a day, says so when there is one, and does nothing more by itself.
// Where it looks and whose signature it takes are in the package (`nsh.json`
// "updater"); one without that takes no updates.
import { effect, signal } from "nsh";
import type { AppUpdate, UpdateProgress } from "nsh/updater";

import type { Command, CommandResult, Snapshot } from "../../protocol/src/index.ts";

import manifest from "../nsh.json";

/** What of nsh it needs. */
export interface Updater {
  checkForUpdate(): Promise<AppUpdate | null>;
  downloadUpdate(onProgress: (p: UpdateProgress) => void, o: { signal: AbortSignal }): Promise<void>;
  installAndRestart(): Promise<void>;
  installOnQuit(): Promise<void>;
}

export type Newer = Pick<AppUpdate, "version" | "notes" | "url" | "canInstall">;
/** `at`: `unknown`, nobody looked yet; `got`, it is here and waits for a restart; `onquit`, it goes in when the app is closed. */
export type UpdateState =
  | { at: "unknown" | "looking" }
  | { at: "latest"; when: number }
  | { at: "found"; to: Newer }
  | { at: "getting"; to: Newer; share?: number }
  | { at: "got" | "restarting" | "onquit"; to: Newer }
  | { at: "failed"; doing: "look" | "get" | "put"; detail: string; to?: Newer };

export interface Updates {
  /** This app takes updates at all. */
  on: boolean;
  state: () => UpdateState;
  look(): Promise<void>;
  get(): Promise<void>;
  /** Stops getting it. */
  stop(): void;
  restart(): Promise<void>;
  onQuit(): Promise<void>;
  close(): void;
}

const EVERY_MS = 12 * 3_600_000;
const said = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** One that stands still: for design frames. */
export const fixedUpdates = (state: UpdateState | null): Updates => ({ on: !!state, state: () => state ?? { at: "unknown" }, look: async () => {}, get: async () => {}, stop() {}, restart: async () => {}, onQuit: async () => {}, close() {} });

/** Whether the package says where updates are. */
export const updatable = !!(manifest as { updater?: { url?: string } }).updater?.url;

export function updatesOf(nsh: Updater, o: { on?: boolean; now?: () => number; everyMs?: number } = {}): Updates {
  const on = o.on ?? updatable;
  const now = o.now ?? Date.now;
  const state = signal<UpdateState>({ at: "unknown" });
  let stopping: AbortController | undefined;

  /** `quiet`: nobody asked, so what goes wrong is not said over what is known. */
  const look = async (quiet: boolean) => {
    const was = state();
    // What was found or is being got stays until it is in.
    if (!on || ["looking", "getting", "got", "restarting", "onquit"].includes(was.at)) return;
    if (!quiet) state.set({ at: "looking" });
    try {
      const to = await nsh.checkForUpdate();
      if (quiet && state() !== was) return;
      state.set(to ? { at: "found", to } : { at: "latest", when: now() });
    } catch (e) {
      if (!quiet) state.set({ at: "failed", doing: "look", detail: said(e) });
    }
  };
  const to = () => {
    const s = state();
    return "to" in s ? s.to : undefined;
  };
  const put = async (how: () => Promise<void>, meanwhile: "restarting" | null) => {
    const it = to();
    if (!it || !["got", "failed", "onquit"].includes(state().at)) return;
    if (meanwhile) state.set({ at: meanwhile, to: it });
    try {
      await how();
      state.set({ at: "onquit", to: it });
    } catch (e) {
      state.set({ at: "failed", doing: "put", detail: said(e), to: it });
    }
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  if (on) {
    void look(true);
    timer = setInterval(() => void look(true), o.everyMs ?? EVERY_MS);
  }
  return {
    on,
    state: () => state(),
    look: () => look(false),
    async get() {
      const it = to();
      if (!it || !["found", "failed"].includes(state().at)) return;
      const mine = (stopping = new AbortController());
      state.set({ at: "getting", to: it });
      try {
        await nsh.downloadUpdate(({ received, total }) => !mine.signal.aborted && state.set({ at: "getting", to: it, ...(total ? { share: received / total } : {}) }), { signal: mine.signal });
        state.set({ at: "got", to: it });
      } catch (e) {
        state.set(mine.signal.aborted ? { at: "found", to: it } : { at: "failed", doing: "get", detail: said(e), to: it });
      }
    },
    stop: () => stopping?.abort(),
    restart: () => put(() => nsh.installAndRestart(), "restarting"),
    onQuit: () => put(() => nsh.installOnQuit(), null),
    close: () => clearInterval(timer),
  };
}

/**
 * An update asked for from another computer: the daemon here asks the app
 * open here first (`UpdateView.doing`, `asking`). It takes it, gets it and
 * restarts into it, and the new app puts its own daemon in after, as after any
 * update of its. One that takes no updates says so, and the daemon does it.
 */
export function answerAsks(desk: { snapshot: () => Snapshot | null; command(c: Command): Promise<CommandResult> }, updates: Updates): void {
  let answered: number | null = null;
  const tell = (said: "taken" | "cannot" | "failed", detail?: string) => desk.command({ kind: "update_app", said, ...(detail ? { detail } : {}) }).catch(() => undefined);
  const failedNow = () => {
    const x = updates.state();
    return x.at === "failed" ? x.detail : null;
  };
  effect(() => {
    const d = desk.snapshot()?.host.update?.doing;
    if (d?.step !== "asking" || answered === d.since) return;
    answered = d.since;
    void (async () => {
      if (!updates.on) return void tell("cannot");
      await tell("taken");
      if (!["got", "onquit"].includes(updates.state().at)) {
        await updates.look();
        if (updates.state().at === "latest") return void tell("failed", "the app found nothing newer");
        if (updates.state().at === "found") await updates.get();
      }
      if (updates.state().at !== "failed") await updates.restart();
      // A restart that works does not come back.
      await tell("failed", failedNow() ?? "it was not put in");
    })();
  });
}

/**
 * The app started by its daemon to update itself (`--update`), with no window:
 * it gets the newest, has it put in when it quits, and quits. The daemon sees
 * it in when it has ended, and replaces itself. What went wrong it tells the
 * daemon first.
 */
export async function updateAndQuit(nsh: Pick<Updater, "downloadUpdate" | "installOnQuit"> & { checkForUpdate(): Promise<unknown> }, o: { failed: (detail: string) => Promise<unknown>; quit: () => void }): Promise<void> {
  try {
    if (!(await nsh.checkForUpdate())) await o.failed("the app found nothing newer");
    else {
      await nsh.downloadUpdate(() => {}, { signal: new AbortController().signal });
      await nsh.installOnQuit();
    }
  } catch (e) {
    await o.failed(said(e)).catch(() => undefined);
  }
  o.quit();
}
