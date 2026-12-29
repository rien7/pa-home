// A test entry: the app with a system that writes down what it is asked to
// show, buttons for what happens outside (an ask comes, one is answered
// elsewhere, a notification is pressed), and a switch for who is looking.
import { mount, type NotificationsModule, signal, Text, View } from "nsh";

import type { AskView, Snapshot } from "../../protocol/src/index.ts";
import { askAlerts } from "../data/alerts";
import { fixedDesk } from "../data/desk";
import { quotaShort, usual } from "../data/fixture";
import { Root } from "../screens/Root";

const now = signal<Snapshot>(usual);
const did = signal<string[]>([]);
const away = signal(true);
const wrote = (line: string) => did.set([...did(), line]);
let press: (p: { id: string }) => void = () => {};

const system: NotificationsModule = {
  permission: async () => "default",
  requestPermission: async () => (wrote("request"), "granted"),
  show: async (n) => (wrote(`show ${n.id} ${n.title}: ${n.body}`), true),
  close: async (id) => wrote(`close ${id}`),
  closeAll: async () => {},
  setBadge: async (n) => wrote(`badge ${n}`),
  on: (_, listener) => ((press = listener), () => {}),
};

const desk = { ...fixedDesk(usual), snapshot: () => now() };
const alerts = askAlerts(desk, system, () => !away());

const last = usual.asks.filter((a) => a.decision.state === "open").at(-1)!;
const come = (id: string) => {
  const ask: AskView = { ...last, id, seq: 900 + did().length, title: `新的问题 ${id}`, at: now().now };
  now.set({ ...now(), asks: [...now().asks, ask] });
};
const answered = (id: string) => now.set({ ...now(), asks: now().asks.map((a) => (a.id === id ? { ...a, decision: { state: "answered", text: "好", by: "owner", at: now().now } } : a)) });

function Act(props: { label: string; act: () => void }) {
  return (
    <View role="button" onPress={props.act}>
      <Text>{props.label}</Text>
    </View>
  );
}

mount(() => (
  <View class="flex-1">
    <View class="flex-row">
      <Act label="ask comes" act={() => come("n1")} />
      <Act label="look" act={() => away.set(false)} />
      <Act label="second comes" act={() => come("n2")} />
      <Act label="answered elsewhere" act={() => answered("n1")} />
      <Act label="quiet begins" act={() => now.set({ ...now(), quietUntil: now().now + 3_600_000 })} />
      <Act label="quiet ends" act={() => now.set({ ...now(), quietUntil: undefined })} />
      <Act label="no notices" act={() => now.set({ ...now(), settings: { ...now().settings, notify: false } })} />
      <Act label="limits run short" act={() => now.set({ ...now(), agents: quotaShort.agents, runtimes: quotaShort.runtimes })} />
      <Act label="read again" act={() => now.set({ ...now(), now: now().now + 60_000 })} />
      <Act label="press limit" act={() => press({ id: "limit:codex/x/1" })} />
      <Act label="press it" act={() => press({ id: `${last.agent}/n1` })} />
    </View>
    <Root desk={desk} alerts={alerts} />
    <Text>{`did: ${did().join(" | ")}`}</Text>
  </View>
));
