// A daemon's directory for a test: a store in a temporary place, and hosts on
// it whose agents run on the demo runtime (or one the test gives).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { demoRuntime, demoTools } from "../src/demo.ts";
import { createHost, type Host, type HostOptions } from "../src/host.ts";
import { openStore, type Store } from "../src/store.ts";

type Maybe<T> = T | false | null | undefined | 0 | "";
export const until = async <T>(get: () => Maybe<T> | Promise<Maybe<T>>, what: string, ms = 8000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await get();
    if (v) return v as T;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};

export interface Place {
  dir: string;
  store: Store;
  add(a: { id: string; name: string; runtime?: string; cwd?: string }): void;
  host(o?: Partial<HostOptions>): Host;
  gone(): void;
}

export function makePlace(): Place {
  const dir = mkdtempSync(join(tmpdir(), "pa-home-test-"));
  const store = openStore(join(dir, "host.db"));
  store.setOwner({ id: "owner", name: "Owner" });
  let n = 0;
  let ids = 1;
  return {
    dir,
    store,
    add: (a) => store.add({ tone: "blue", host: "here", runtime: "demo", ...a, dir: join(dir, "agents", a.id), paused: false, createdAt: ++n }),
    host: (o = {}) => createHost({ store, home: dir, tail: () => String(++ids), ...(process.env.PA_TEST_LOG ? { log: console.log } : {}), runtime: (_id, agent) => ({ runtime: demoRuntime(agent, 30), extra: demoTools() }), ...o }),
    gone() {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
