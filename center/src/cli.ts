// Makes a center's tenant and its principals, in the database itself: who can
// write that file is the owner.
//   DATABASE_PATH  center.db, here, unless given; the same as the core's

import { parseArgs } from "node:util";
import type { PrincipalKind, Scope } from "./contract.ts";
import { openStore, SCOPES, type Store } from "./store.ts";

export const USAGE = `pa-home center

  init --name <name>             make the tenant and its owner
  principal:create --kind <kind> --name <name> --scopes <scope,scope>
                                 make one that may call the center:
${Object.entries(SCOPES).map(([kind, scopes]) => `                                   ${kind.padEnd(8)} ${scopes.join(",")}`).join("\n")}

A token is shown once, when it is made: only its hash is kept.`;

class Wrong extends Error {}

/** Runs one of these; the exit code. `wrong` hears why it did not. */
export function cli(words: string[], store: Store, say: (line: string) => void = console.log, wrong: (line: string) => void = console.error, now = Date.now()): number {
  const make = (tenant: string, name: string, kind: PrincipalKind, scopes: Scope[]) => {
    const { principal, token } = store.addPrincipal({ tenant, name, kind, scopes }, now);
    say(`${kind} ${name} (${principal.id}): ${scopes.join(",")}`);
    say(`token, shown this once: ${token}`);
  };
  try {
    const { positionals, values } = parseArgs({ args: words, allowPositionals: true, options: { name: { type: "string" }, kind: { type: "string" }, scopes: { type: "string" } } });
    const name = () => {
      const n = values.name?.trim();
      if (!n || n.length > 100) throw new Wrong("--name: 1 to 100 characters are expected");
      return n;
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
      const [tenant] = store.tenants();
      if (!tenant) throw new Wrong("there is no tenant yet: init --name <name>");
      make(tenant.id, called, kind, scopes);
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
