// A test entry: the app after an update, and a daemon of another version left
// running, played here behind the real link (`liveDesk`). `how` in the storage:
// what becomes of replacing it. What was run and sent is on screen.
import { mount, signal, Storage, Text, View } from "nsh";

import { type Command, OLDEST_DAEMON, PROTOCOL, type Snapshot } from "../../protocol/src/index.ts";
import { liveDesk } from "../data/desk";
import { mini, usual } from "../data/fixture";
import { hostsOf, mergedDesk } from "../data/hosts";
import type { Started } from "../data/launch";
import type { Wire } from "../data/wire";
import { Root } from "../screens/Root";

const log = signal<string[]>([]);
const say = (x: string) => log.set([...log(), x]);

/** A daemon: what it shows now, and whether it is there. */
function played(first: Snapshot, protocol = PROTOCOL) {
  let shown: Snapshot | null = first;
  let speaks = protocol;
  let hear: ((text: string | null) => void) | null = null;
  const waiting: (string | null)[] = [];
  const tell = (x: string | null) => (hear ? hear(x) : waiting.push(x), (hear = null));
  const text = () => JSON.stringify({ kind: "snapshot", snapshot: shown });
  const json = (body: unknown) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body, arrayBuffer: async () => new ArrayBuffer(0) });
  const wire: Wire = {
    async fetch(path, init) {
      if (!shown) throw new Error("connection refused");
      if (path === "/hello") return json({ protocol: speaks });
      if (path === "/command") say(Object.values(JSON.parse(init!.body as string) as Command).join(" "));
      return json({ ok: true });
    },
    async events() {
      if (!shown) throw new Error("connection refused");
      waiting.splice(0, waiting.length, text());
      return { read: () => (waiting.length ? Promise.resolve(waiting.shift()!) : new Promise((r) => (hear = r))), close() {} };
    },
    close() {},
  };
  return {
    wire,
    show(s: Snapshot | null, protocol = PROTOCOL) {
      const was = shown;
      [shown, speaks] = [s, protocol];
      if (was) tell(s && text());
    },
  };
}

const at = (daemon: string, more: Partial<Snapshot["host"]> = {}): Snapshot => ({ ...usual, host: { ...usual.host, versions: { ...usual.host.versions, daemon }, ...more } });

void Storage.getItem("how").then((said) => {
  const how = said ?? "";
  const here = played(at(how === "newer" ? "1.10.0" : how === "same" ? "1.9.0" : "1.2.0"), how === "protocol" ? OLDEST_DAEMON - 1 : PROTOCOL);
  let settle: (r: Started) => void = () => {};
  const launch = (what: "start" | "restart") => (say(what), new Promise<Started>((r) => (settle = r)));
  const far = played({ ...mini, host: { ...mini.host, versions: { ...mini.host.versions, daemon: "0.1.0" } } });
  const hosts = hostsOf(liveDesk(async () => ({ url: "http://127.0.0.1:4319", token: "t", wire: here.wire }), launch, "1.9.0"), {
    storage: { ...Storage, getItem: async (k: string) => (k === "hosts" && how === "two" ? JSON.stringify([{ key: "h1", name: "书房", url: "http://127.0.0.1:4320", token: "t" }]) : null), setItem: async () => {} } as never,
    before: async () => null,
    open: () => liveDesk(async () => ({ url: "http://127.0.0.1:4320", token: "t", named: true, wire: far.wire })),
  });
  const desk = mergedDesk(hosts);
  const does: Record<string, () => void> = {
    waits: () => here.show(at("1.2.0", { restarting: { since: usual.now, by: usual.now + 300_000, waits: { agents: ["work"], runtimes: [], backup: true } } })),
    stops: () => here.show(null),
    "comes up": () => (here.show(at("1.9.0")), settle({ ok: true })),
    "is as old": () => (here.show(at("1.2.0")), settle({ ok: true })),
    fails: () => settle({ ok: false, why: "failed", detail: "it did not come up; see daemon.log" }),
    "is not there": () => settle({ ok: false, why: "missing" }),
  };
  mount(() => (
    <View class="flex-1">
      <Root desk={desk} hosts={hosts} />
      <Text>{`did: ${log().join(" | ")}`}</Text>
      <Text>{`far: ${hosts.all()[1]?.desk.link() ?? "none"}`}</Text>
      <Each of={Object.keys(does)}>{(k) => <Text role="button" onPress={() => does[k()]!()}>{`it ${k()}`}</Text>}</Each>
    </View>
  ));
});
