// The hub's core by itself. What it is: docs/hub.md. Its tenant and
// principals are made with `cli.ts`, on the same database.
//   DATABASE_PATH  hub.db, here, unless given
//   PORT           8788 unless given
//   HOST           every address unless given

import { serveCore } from "./core.ts";
import { openStore } from "./store.ts";

const { DATABASE_PATH, PORT, HOST } = process.env;
const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);
const store = openStore(DATABASE_PATH || "hub.db");
const core = serveCore({ store, port: Number(PORT || 8788), ...(HOST ? { hostname: HOST } : {}), log });
log(`pa-hub on port ${new URL(core.url).port}`);
if (!store.tenants().length) log("it has no tenant yet: bun hub/src/cli.ts init --name <name>");
const stop = () =>
  void core.stop().then(() => {
    store.close();
    process.exit(0);
  });
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
