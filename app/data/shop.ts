// Extensions from the sources the owner gave: what there is to get, and
// putting one in, bringing it up to date and taking it out while the app runs.
// The daemon fetches; nsh checks and runs (`nsh/extensions`). What is in is the
// app's own, so it is the app that remembers where each came from, and a newer
// one is taken from there only. An app built on pa-home with an id of its own
// (its native parts are its own) runs only what is built for it: a source may
// list an extension once for each app, and this one sees what is for it.
import { appInfo, signal, Storage, type StorageModule } from "nsh";
import type { ExtensionActivation, ExtensionsModule } from "nsh/extensions";

import { type OfferView, PA_HOME_APP, type SourceView } from "../../protocol/src/index.ts";
import type { Desk, NoPackage } from "./desk";
import type { ExtensionHost } from "./extensions";

/** What of nsh it needs. */
export type Engine = Pick<ExtensionsModule, "list" | "install" | "uninstall">;
/** Why one is not in. `older`: nsh had a build as new. `unsigned`: not signed with the open key. `failed`: `error` says it. */
export type NotIn = { why: NoPackage["reason"] | "older" | "unsigned" | "failed"; error: string };

/** What a source has for this app. `elsewhere`: how many of its extensions are for other apps. */
export type Shown = SourceView & { elsewhere?: number };

export interface Shop {
  /** What the sources have for this app; null: not asked yet, or the daemon cannot be. */
  sources: () => Shown[] | null;
  /** The sources are being read. */
  looking: () => boolean;
  look(): Promise<void>;
  /** Where one that is in came from; undefined: not from a source. */
  from: (id: string) => string | undefined;
  /** What its source has that is newer. */
  newer: (id: string, version?: string) => OfferView | undefined;
  /** The one being put in. */
  busy: () => string | null;
  put(source: string, id: string): Promise<{ ok: true } | ({ ok: false } & NotIn)>;
  /** Null: it is out. */
  takeOut(id: string): Promise<string | null>;
}

/** 1.10 is after 1.9; what follows a `-` or `+` is not looked at. */
export function after(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split(/[-+]/)[0]!.split(".").map(Number));
  for (let i = 0; i < Math.max(x!.length, y!.length); i++) if ((x![i] ?? 0) !== (y![i] ?? 0)) return (x![i] ?? 0) > (y![i] ?? 0);
  return false;
}

const KEPT = "extensions";
const said = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

/** Of what a source has, what is for the app `self`. */
export function forApp(v: SourceView, self: string): Shown {
  const mine = v.offers.filter((x) => (x.host ?? PA_HOME_APP) === self);
  const elsewhere = v.offers.length - mine.length;
  return { ...v, offers: mine, ...(elsewhere ? { elsewhere } : {}) };
}

/** `done`: how those that were in from the start went. `self`: this app's id (default: its `nsh.json`'s). */
export function shopOf(desk: Desk, extended: ExtensionHost, engine: Engine, o: { storage?: StorageModule; done?: ExtensionActivation[]; self?: string } = {}): Shop {
  const storage = o.storage ?? Storage;
  const self = o.self ?? appInfo().id ?? PA_HOME_APP;
  const sources = signal<Shown[] | null>(null);
  const looking = signal(false);
  const busy = signal<string | null>(null);
  const from = signal<Record<string, string>>({});
  let done = o.done ?? [];
  let asked = 0;
  const read = storage
    .getItem(KEPT)
    .then((t) => from.set({ ...(JSON.parse(t ?? "{}") as Record<string, string>), ...from() }))
    .catch(() => {});
  const keep = async (next: Record<string, string>) => {
    from.set(next);
    await storage.setItem(KEPT, JSON.stringify(next)).catch(() => {});
  };
  const again = (id: string) => {
    // How it went at the start is over: nsh's list says how it is.
    done = done.filter((d) => d.id !== id);
    extended.went(done, engine.list());
  };
  return {
    sources: () => sources(),
    looking: () => looking(),
    async look() {
      const n = ++asked;
      looking.set(true);
      const got = await desk.extensions();
      if (n !== asked) return;
      sources.set(got?.map((v) => forApp(v, self)) ?? null);
      looking.set(false);
    },
    from: (id) => from()[id],
    newer: (id, version) => {
      const o = sources()?.find((s) => s.source === from()[id])?.offers.find((x) => x.id === id);
      return o && version && after(o.version, version) ? o : undefined;
    },
    busy: () => busy(),
    async put(source, id) {
      if (busy() !== null) return { ok: false, why: "failed", error: "another one is being put in" };
      busy.set(id);
      try {
        await read;
        // pa-home's own is asked as before, so a daemon from before hosts were said still gives it.
        const got = await desk.extension(source, id, self === PA_HOME_APP ? undefined : self);
        if ("reason" in got) return { ok: false, why: got.reason, error: got.error };
        const r = await engine.install(got);
        again(r.id);
        if (!r.ok) return { ok: false, why: "failed", error: said(r.error) };
        await keep({ ...from(), [r.id]: source });
        return { ok: true };
      } catch (e) {
        const error = said(e);
        return { ok: false, why: /is not newer than/.test(error) ? "older" : /not trusted|signature|certificate|signed by/i.test(error) ? "unsigned" : "failed", error };
      } finally {
        busy.set(null);
      }
    },
    async takeOut(id) {
      try {
        await engine.uninstall(id);
      } catch (e) {
        return said(e);
      }
      again(id);
      await read;
      const { [id]: _, ...rest } = from();
      await keep(rest);
      return null;
    },
  };
}
