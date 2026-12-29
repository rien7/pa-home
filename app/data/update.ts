// The app's own updates (`nsh/updater`): whether there is a newer one, getting
// it, and putting it in the place of this one. It looks when the app starts and
// twice a day, says so when there is one, and does nothing more by itself.
// Where it looks and whose signature it takes are in the package (`nsh.json`
// "updater"); one without that takes no updates.
import { signal } from "nsh";
import type { AppUpdate, UpdateProgress } from "nsh/updater";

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
