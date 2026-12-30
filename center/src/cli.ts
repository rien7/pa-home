// Makes a center's tenant and its principals, in the database itself: who can
// write that file is the owner.
//   DATABASE_PATH  center.db, here, unless given; the same as the core's

import { parseArgs } from "node:util";
import type { Limits, PrincipalKind, Scope } from "./contract.ts";
import { openStore, SCOPES, type Store } from "./store.ts";

export const USAGE = `pa-home center

  init --name <name>             make the tenant and its owner
  principal:create --kind <kind> --name <name> --scopes <scope,scope>
                                 make one that may call the center:
${Object.entries(SCOPES).map(([kind, scopes]) => `                                   ${kind.padEnd(8)} ${scopes.join(",")}`).join("\n")}
  principal:revoke --id <id>     its token is good for nothing from now on; its channels stay its own
  channel:release --channel <channel>
                                 the channel is nobody's: who claims it next has it;
                                 where it woke somebody is forgotten
  tenant:limits [--daemons <n>] [--apps <n>] [--waiting <bytes>] [--per-minute <n>]
                                 change those given, and show them all

A token is shown once, when it is made: only its hash is kept.`;

class Wrong extends Error {}

const LIMIT = { daemons: "daemons", apps: "apps", waiting: "waiting", "per-minute": "perMinute" } as const satisfies Record<string, keyof Limits>;

/** Runs one of these; the exit code. `wrong` hears why it did not. */
export function cli(words: string[], store: Store, say: (line: string) => void = console.log, wrong: (line: string) => void = console.error, now = Date.now()): number {
  const make = (tenant: string, name: string, kind: PrincipalKind, scopes: Scope[]) => {
    const { principal, token } = store.addPrincipal({ tenant, name, kind, scopes }, now);
    say(`${kind} ${name} (${principal.id}): ${scopes.join(",")}`);
    say(`token, shown this once: ${token}`);
  };
  try {
    const { positionals, values } = parseArgs({ args: words, allowPositionals: true, options: { name: { type: "string" }, kind: { type: "string" }, scopes: { type: "string" }, id: { type: "string" }, channel: { type: "string" }, daemons: { type: "string" }, apps: { type: "string" }, waiting: { type: "string" }, "per-minute": { type: "string" } } });
    const name = () => {
      const n = values.name?.trim();
      if (!n || n.length > 100) throw new Wrong("--name: 1 to 100 characters are expected");
      return n;
    };
    /** A center's one; more of them have no command yet. */
    const here = () => {
      const [t] = store.tenants();
      if (!t) throw new Wrong("there is no tenant yet: init --name <name>");
      return t;
    };
    if (positionals.length !== 1) throw new Wrong(USAGE);
    if (positionals[0] === "init") {
      const called = name();
      store.whole(() => {
        if (store.tenants().length) throw new Wrong("this center has its tenant already");
        const t = store.addTenant(called, {}, now);
        say(`tenant ${t.name} (${t.id})`);
        make(t.id, "owner", "owner", ["*"]);
      });
      return 0;
    }
    if (positionals[0] === "principal:create") {
      const called = name();
      const kind = values.kind as PrincipalKind;
      if (!values.kind || !Object.hasOwn(SCOPES, kind)) throw new Wrong(`--kind: one of ${Object.keys(SCOPES).join(", ")}`);
      const scopes = [...new Set((values.scopes ?? "").split(",").map((s) => s.trim()).filter(Boolean))] as Scope[];
      if (!scopes.length || scopes.some((s) => !SCOPES[kind].includes(s))) throw new Wrong(`--scopes: for ${kind}, any of ${SCOPES[kind].join(",")}`);
      make(here().id, called, kind, scopes);
      return 0;
    }
    if (positionals[0] === "principal:revoke") {
      const { id: tenant } = here();
      const all = store.principals(tenant);
      const p = all.find((x) => x.id === values.id);
      if (!p) throw new Wrong(`--id: one of\n${all.map((x) => `  ${x.id}  ${x.kind} ${x.name}`).join("\n")}`);
      say(store.revoke(tenant, p.id) ? `${p.kind} ${p.name} (${p.id}) is revoked` : `${p.kind} ${p.name} (${p.id}) was revoked before`);
      return 0;
    }
    if (positionals[0] === "channel:release") {
      const { id: tenant } = here();
      const { channel = "" } = values;
      store.whole(() => {
        if (!store.release(tenant, channel)) {
          const names = new Map(store.principals(tenant).map((p) => [p.id, p.name]));
          throw new Wrong(`--channel: one of\n${store.channels(tenant).map((c) => `  ${c.channel}  ${names.get(c.principal)}`).join("\n") || "  none is claimed"}`);
        }
        store.changed(tenant, `relay.channel/${channel}`, "delete");
        const waiting = store.dropWaiting(tenant, channel);
        if (waiting) store.changed(tenant, `push.wake/${waiting}`, "delete");
      });
      say(`${channel} is nobody's now`);
      return 0;
    }
    if (positionals[0] === "tenant:limits") {
      const given: Partial<Limits> = {};
      for (const [flag, limit] of Object.entries(LIMIT) as [keyof typeof LIMIT, keyof Limits][]) {
        const v = values[flag];
        if (v === undefined) continue;
        if (!/^[1-9]\d{0,11}$/.test(v)) throw new Wrong(`--${flag}: a whole number from 1 is expected`);
        given[limit] = Number(v);
      }
      const limits = store.whole(() => {
        const t = here();
        const next = { ...t.limits, ...given };
        store.setLimits(t.id, next);
        return next;
      });
      say(Object.entries(LIMIT).map(([flag, limit]) => `${flag} ${limits[limit]}`).join(", "));
      return 0;
    }
    throw new Wrong(USAGE);
  } catch (e) {
    // What `parseArgs` does not know, it says in words of its own.
    if (!(e instanceof Wrong) && !(e instanceof TypeError && "code" in e)) throw e;
    wrong(e.message);
    return 2;
  }
}

if (import.meta.main) {
  // Nothing asked: no database is made for that.
  if (process.argv.length < 3) {
    console.error(USAGE);
    process.exit(2);
  }
  const store = openStore(process.env.DATABASE_PATH || "center.db");
  const code = cli(process.argv.slice(2), store);
  store.close();
  process.exit(code);
}
