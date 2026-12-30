// An example of an extension, for a service that does not exist: a page and a
// card for the notes the `field-notes` plugin's server keeps. pa-home knows
// nothing of it; everything here goes through the API it is given.
import { effect, signal, Text, token, View } from "nsh";

import type { FetchError, PaHome, Scope, Server } from "../../../protocol/src/extension.ts";

type Note = { id: string; place: string; text: string };
type Notes = { of: string; notes: Note[] } | { of: string; problem: string };

export default function activate(home: PaHome) {
  const { ui } = home;
  /** The plugin's server, of the agent the sidebar is on, or the first that has it. */
  const server = (scope: Scope) => home.servers().find((s) => s.plugin === "field-notes" && s.name === "web" && (scope === "all" || s.agent === scope));
  const key = (s: Server) => `${s.agent}/${s.state}/${s.login}`;
  const got = signal<Notes | null>(null);
  const read = async (s: Server) => {
    const of = key(s);
    try {
      const res = await home.fetch(s, "/field-notes/notes");
      got.set(res.ok ? { of, notes: ((await res.json()) as { notes: Note[] }).notes } : { of, problem: `那边说 ${res.status}` });
    } catch (e) {
      got.set({ of, problem: (e as FetchError).reason === "needs_login" ? "要重新登录" : "现在连不上" });
    }
  };
  /** Reads them while a view is there, again when the server or its sign-in changes. */
  const follow = (scope: () => Scope) => {
    let last = "";
    effect(() => {
      const s = server(scope());
      if (s?.state !== "ready" || key(s) === last) return;
      last = key(s);
      void read(s);
    });
  };
  const notes = () => {
    const g = got();
    return g && "notes" in g ? g.notes : [];
  };

  function Page(props: { scope: Scope }) {
    follow(() => props.scope);
    const s = () => server(props.scope);
    const held = ui.heldChange();
    const draft = signal("");
    const told = signal<string | null>(null);
    const add = async () => {
      const text = draft().trim();
      if (!text || !s()) return;
      const res = await home.fetch(s()!, "/field-notes/notes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) }).catch(() => null);
      told.set(res?.ok ? null : "没记上，过会儿再试");
      if (!res?.ok) return;
      draft.set("");
      await read(s()!);
    };
    const remove = (n: Note) => {
      const at = s()!;
      held.start(`删掉「${n.text}」`, async () => {
        const res = await home.fetch(at, `/field-notes/notes/${n.id}`, { method: "DELETE" }).catch(() => null);
        if (!res?.ok) return `没删掉「${n.text}」`;
        await read(at);
        return `删掉了「${n.text}」`;
      });
    };
    const sort = async () => {
      const r = await home.send(s()!.agent, "把还没写地方的野外笔记整理一下");
      told.set(r.ok ? "跟它说了，做完会告诉你" : "没说成，它现在没在运行");
    };
    return (
      <ui.Page>
        <ui.PageHead title="野外笔记" sub="路上记下的，按地方放">
          <If when={s()?.state === "ready"}>
            <ui.Button label="让它整理" onPress={() => void sort()} />
          </If>
        </ui.PageHead>
        <ui.HeldBar held={held} />
        <If when={told()}>
          <Text accessibilityLiveRegion="polite" style={{ ...ui.type.caption, color: token("foreground-secondary") }}>{told()}</Text>
        </If>
        <If when={s()?.state === "needs_login"}>
          <ui.Notice status="waiting" text={s()!.signingIn ? "在浏览器里登录，完了会自己接上" : "要先登录，才看得到笔记"} act={s()!.signingIn ? undefined : { label: "登录", press: () => void home.login(s()!) }} />
        </If>
        <View style={{ width: "100%", maxWidth: 760 }}>
          <ui.Card gap={0}>
            <ui.CardHead title="笔记" count={notes().length || ""} />
            <If when={!notes().length}>
              <ui.Quiet text={!s() ? "这个 agent 没有这个插件" : s()!.state !== "ready" ? "接上以后就在这里" : ((got() as { problem?: string } | null)?.problem ?? "还没有笔记")} />
            </If>
            <Each of={notes()} key={(n) => n.id}>
              {(n, i) => <ui.Entry first={i() === 0} lead={<ui.Glyph status={n().place ? "done" : "planned"} />} title={n().text} sub={n().place || "还没写地方"} tail={<ui.TextLink label="删掉" tone="danger" onPress={() => remove(n())} />} />}
            </Each>
            <If when={s()?.state === "ready"}>
              <View class="flex-row items-center gap-2" style={{ paddingTop: 12 }}>
                <ui.TextField grow placeholder="看到了什么" label="记一条" value={draft()} onChange={(v) => draft.set(v)} onSubmit={() => void add()} />
                <ui.Button kind="primary" label="记下" onPress={() => void add()} />
              </View>
            </If>
          </ui.Card>
        </View>
      </ui.Page>
    );
  }

  function Latest(props: { scope: Scope }) {
    follow(() => props.scope);
    return (
      <View>
        <If when={!notes().length}>
          <ui.Quiet text="还没有笔记" />
        </If>
        <Each of={notes().slice(0, 2)} key={(n) => n.id}>
          {(n, i) => <ui.Entry first={i() === 0} lead={<ui.Glyph status={n().place ? "done" : "planned"} />} title={n().text} sub={n().place || "还没写地方"} />}
        </Each>
      </View>
    );
  }

  const off = [
    home.addSection({ id: "field-notes.list", label: "野外笔记", icon: "memory", count: (scope) => (server(scope)?.state === "needs_login" ? 1 : 0), urgent: true, view: Page }),
    home.addOverview({ id: "field-notes.latest", title: "野外笔记", count: () => notes().length || "", show: (scope) => server(scope)?.state === "ready", more: { section: "field-notes.list", label: "全部" }, view: Latest }),
  ];
  return () => off.forEach((f) => f());
}
