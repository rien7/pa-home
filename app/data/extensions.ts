// The extensions this app runs: what they added, and the object each is given
// (`protocol/src/extension.ts`, which is what they are written against). It says
// of the app only what that file says, so the app behind it can change.
import { signal, untracked } from "nsh";
import type { ExtensionActivation, ExtensionInfo } from "nsh/extensions";

import type { Agent, FetchError, Overview, PaHome, Scope, Section, Server, ServerRef, Ui } from "../../protocol/src/extension.ts";
import type { PartView, Snapshot } from "../../protocol/src/index.ts";
import type { Desk, NotFetched } from "./desk";
import { hostOf } from "./ids";
import type { Shop } from "./shop";
import { beginSignIn } from "./signin";

/** The same as `extensions.api` of nsh.json. */
export const API = "1.0";

/** `n`: of its own each time it is added, so a newer build's page takes the place of the one before. */
export type Added<T> = T & { n: number };
export type ExtensionState = { id: string; version?: string; /** The version of the API it was built for. */ api?: string; state: "running" | "incompatible" | "failed"; error?: string };

export interface Extended {
  sections: () => Added<Section>[];
  overviews: () => Added<Overview>[];
  /** Every one there is, and how it stands. */
  all: () => ExtensionState[];
  /** An extension wants one of its pages open. */
  onOpen(f: (section: string, scope?: Scope) => void): void;
  /** Where to get others, once those that are in were started. */
  shop?: () => Shop | undefined;
}

export interface ExtensionHost extends Extended {
  /** Opens the shop. */
  trade(shop: Shop): void;
  home: PaHome;
  /** How activating them went. */
  went(done: ExtensionActivation[], installed: ExtensionInfo[]): void;
}

const said = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

const stateOf = (p: PartView): Server["state"] => {
  switch (p.state) {
    case "ready":
    case "idle":
      return "ready";
    case "starting":
      return "starting";
    case "disconnected":
      return p.retryAt ? "starting" : "failed";
    case "needs_login":
      return "needs_login";
    case "needs_setup":
    case "needs_approval":
      return "needs_owner";
    case "off":
    case "stopped":
      return "off";
    default:
      return "failed";
  }
};

/** Not the ones that are for one project alone: what an extension asks is for none. */
const isServer = (p: PartView) => p.kind === "mcp" && !!p.name && p.id.startsWith("server:") && !p.project;

function serversOf(s: Snapshot | null): Server[] {
  if (!s) return [];
  const up = new Set(s.agents.filter((a) => a.up).map((a) => a.id));
  return s.parts.filter(isServer).map((p) => ({
    agent: p.agent,
    // Which computer it is on is the agent's to say.
    plugin: hostOf(p.plugin)[1],
    name: p.name!,
    state: up.has(p.agent) ? stateOf(p) : "off",
    ...(p.login ? { login: p.login } : {}),
    signingIn: !!p.signIn && !p.signIn.problem,
    fetchable: !!p.fetchable && up.has(p.agent),
  }));
}

const failed = (r: NotFetched): FetchError => Object.assign(new Error(r.error), { reason: r.reason });
/** Statuses that go without a body: a `Response` takes none with them. */
const EMPTY = [204, 205, 304];

export function extensionHost(desk: Desk, ui: Ui): ExtensionHost {
  const sections = signal<Added<Section>[]>([]);
  const overviews = signal<Added<Overview>[]>([]);
  const all = signal<ExtensionState[]>([]);
  const shop = signal<Shop | undefined>(undefined);
  let n = 0;
  let open: ((section: string, scope?: Scope) => void) | undefined;
  const adder = <T extends { id: string }>(list: { (): Added<T>[]; set(v: Added<T>[]): void }, what: string) => (one: T) =>
    // Added from a view or an effect, it is not what that follows.
    untracked(() => {
      if (!one.id) throw new Error(`${what} has no id`);
      if (list().some((x) => x.id === one.id)) throw new Error(`${what} ${one.id} is there already`);
      const added = { ...one, n: ++n };
      list.set([...list(), added]);
      return () => untracked(() => list.set(list().filter((x) => x.n !== added.n)));
    });
  const home: PaHome = {
    api: API,
    addSection: adder(sections, "section"),
    addOverview: adder(overviews, "overview"),
    open: (section, scope) => open?.(section, scope),
    agents: () => (desk.snapshot()?.agents ?? []).map((a): Agent => ({ id: a.id, name: a.name, up: a.up })),
    servers: () => serversOf(desk.snapshot()),
    async fetch(server, url, init) {
      const r = await desk.fetch({ agent: server.agent, plugin: server.plugin, part: `server:${server.name}` }, { url, ...(init?.method ? { method: init.method } : {}), ...(init?.headers ? { headers: init.headers } : {}), ...(init?.body === undefined ? {} : { body: init.body }) });
      if ("reason" in r) throw failed(r);
      return new Response(EMPTY.includes(r.status) ? null : r.body, { status: r.status, headers: r.headers });
    },
    async login({ agent, plugin, name }: ServerRef) {
      const r = await beginSignIn(desk, { agent, name, ...(plugin === "mcp" ? {} : { package: plugin }) });
      if (!r.ok) return { ok: false, error: r.error, ...(r.code ? { code: r.code } : {}) };
      return r.opened ? { ok: true } : { ok: false, error: "the browser did not open", code: "not_opened" };
    },
    async send(agent, text) {
      const r = await desk.command({ kind: "text", agent, text });
      return r.ok ? { ok: true } : { ok: false, error: r.error, ...(r.code ? { code: r.code } : {}) };
    },
    ui,
  };
  return {
    home,
    sections: () => sections(),
    overviews: () => overviews(),
    all: () => all(),
    onOpen: (f) => void (open = f),
    shop: () => shop(),
    trade: (s) => shop.set(s),
    went(done, installed) {
      const ids = [...new Set([...installed.map((i) => i.id), ...done.map((d) => d.id)])].sort();
      all.set(
        ids.map((id): ExtensionState => {
          const [i, d] = [installed.find((x) => x.id === id), done.find((x) => x.id === id)];
          const state = i?.state === "incompatible" ? "incompatible" : d && !d.ok ? "failed" : i?.state === "failed" ? "failed" : "running";
          return { id, ...(i?.version ? { version: i.version } : {}), ...(i?.api ? { api: i.api } : {}), state, ...(d && !d.ok ? { error: said(d.error) } : {}) };
        }),
      );
    },
  };
}
