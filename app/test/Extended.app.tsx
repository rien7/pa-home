// A test entry: the app with the example extension and three that do not do
// well, on a server made up here; what was sent and asked is written on screen.
import { mount, signal, Text, View } from "nsh";

import type { Command, Snapshot } from "../../protocol/src/index.ts";
import { fixedDesk } from "../data/desk";
import { notesDesk, notesExtended, troubled } from "../data/field-notes";
import { usual } from "../data/fixture";
import { Root } from "../screens/Root";

const signedOut = (s: Snapshot): Snapshot => ({ ...s, parts: s.parts.map((p) => (p.id === "server:web" ? { ...p, state: "needs_login" as const, login: "none" as const } : p)) });
const signedIn = (s: Snapshot): Snapshot => ({ ...s, parts: s.parts.map((p) => (p.id === "server:web" ? { ...p, state: "ready" as const, login: "done" as const, signIn: undefined } : p)) });

const now = signal(signedOut(usual));
const log = signal<string[]>([]);
const say = (line: string) => log.set([...log(), line]);
const desk = notesDesk(
  {
    ...fixedDesk(usual),
    snapshot: () => now(),
    async command(c: Command) {
      say(Object.entries(c).filter(([k]) => k !== "say").map(([, v]) => v).join(" "));
      if (c.kind !== "plugin_login") return { ok: true as const };
      now.set({ ...now(), parts: now().parts.map((p) => (p.id === "server:web" ? { ...p, signIn: { url: "https://example.com/authorize", expiresAt: 0 } } : p)) });
      return { ok: true as const, open: "https://example.com/authorize?state=synthetic-9" };
    },
  },
  { asked: (to, ask) => say(`${ask.method ?? "GET"} ${to.agent}/${to.plugin}/${to.part} ${ask.url}${ask.body ? ` ${ask.body}` : ""}`) },
);
const extended = notesExtended(desk, troubled);
extended.home.addSection({ id: "test.plain", label: "别的一页", view: (p) => <Text>{`这里是 ${p.scope}`}</Text> });
const off = extended.home.addSection({ id: "test.gone", label: "会走的一页", view: () => <Text>还在</Text> });

mount(() => (
  <View class="flex-1">
    <Root desk={desk} extended={extended} />
    <Text role="button" onPress={() => now.set(signedIn(now()))}>测试：登录好了</Text>
    <Text role="button" onPress={off}>测试：拿走一页</Text>
    <Text role="button" onPress={() => extended.home.open("test.plain", "life")}>测试：扩展打开一页</Text>
    <Text>{`sent: ${log().join(" | ") || "none"}`}</Text>
  </View>
));
