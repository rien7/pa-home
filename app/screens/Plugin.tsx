// One of an agent's plugins, on a page of its own: how it stands, the values it
// is given (a column for what it has everywhere and one for each project it
// hangs on, so a project's own are here too), how it is used, and, for a
// server, where it is. A value is changed alone, under the table; how it is
// used takes effect when picked; where a server is, is the one form.
import { signal, Text, token, View } from "nsh";

import { Action, Actions, Button, Card, CardHead, Choices, Field, Fitted, Glyph, Meta, Page, PageHead, phone, ring, Row, TextField, type } from "../components";
import type { AgentView, AskMode, Command, GivenPlugin, HungOn, PackageUse, PackageView, PartView, PluginSetting, PluginSpec, PluginView, ProjectView, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { hostOf } from "../data/ids";
import { pasted } from "../data/mcp";
import { askModeWord, hangsLine, hangsOn, mountThen, nameThen, placeName, pluginLine, pluginStatus, privateWord, refusalWord, settingName, signInWord, unusableLine, useLine, useStatus } from "../data/words";
import { Choice, Code, Notes, Said, ServerPart, settingsOf } from "./Packages";
import { type Held, HeldBar, holdPrivate } from "./hold";
import { Failed } from "./parts";
import { panel, SignIn, signInLabel, signingIn } from "./SignIn";

export type Send = (c: Command, not: string) => Promise<boolean>;

/** One of an agent's, as the page needs it. */
export type One = { m: GivenPlugin; name: string; agent: AgentView; server?: PluginView; use?: PackageUse; pkg?: PackageView; mounts: HungOn[]; on: boolean; ask: AskMode };

export function oneOf(s: Snapshot, m: GivenPlugin): One | null {
  const agent = s.agents.find((a) => a.id === m.agent);
  if (!agent) return null;
  if (m.plugin === "server") {
    const server = s.plugins.find((p) => p.agent === m.agent && p.name === m.name);
    return server ? { m, name: server.name, agent, server, mounts: server.mounts, on: server.on, ask: server.ask } : null;
  }
  const use = s.uses.find((u) => u.agent === m.agent && u.package === m.name);
  if (!use) return null;
  const pkg = s.packages.find((p) => p.id === m.name);
  return { m, name: pkg?.name ?? hostOf(m.name)[1], agent, use, pkg, mounts: use.mounts, on: use.on, ask: use.ask };
}

/** Its parts in an agent: a package's servers, skills and the like. */
const partsOf = (s: Snapshot, o: One) => (o.use ? s.parts.filter((x) => x.agent === o.m.agent && x.plugin === o.m.name) : []);
/** Its tools can be had somewhere: it hangs on a project, or it is a package with no server, which hangs on nothing. */
const hungOf = (s: Snapshot, o: One) => (o.pkg && !o.pkg.servers.length ? true : hangsOn(s, o.mounts).length > 0);

/** How one value stands in one place. `none`: it has none there and needs none; `usual`: a project has none of its own, so the one it has everywhere is used. */
type CellState = "kept" | "missing" | "none" | "usual" | "lost" | "wrong";
type Cell = { state: CellState; shown?: string; detail?: string };
/** A value it is given, everywhere and on each project. `setting`: a package's own word for it. */
type ValueRow = { name: string; setting?: PluginSetting; secret: boolean; choice: boolean; usual: Cell; at: Record<string, Cell> };

const cellWord: Record<CellState, string> = { kept: "存着", missing: "还没填", none: "没给", usual: "跟平时一样", lost: "要重新填", wrong: "不管用" };
const off = (c: Cell) => c.state === "missing" || c.state === "lost" || c.state === "wrong";
const there = (c: Cell) => c.state === "kept" || c.state === "wrong" || c.state === "lost";

/** Two names of one value: a header however it is written. */
const sameOf = (o: One) => (o.server?.kind === "url" ? (a: string, b: string) => a.toLowerCase() === b.toLowerCase() : (a: string, b: string) => a === b);

/** The places it can have values of its own: the projects it hangs on, and the agent's own only where it has some there already. A package with no server has none. */
function placesOf(s: Snapshot, o: One): ProjectView[] {
  if (o.pkg && !o.pkg.servers.length) return [];
  return hangsOn(s, o.mounts).filter((p) => p.kind !== "home" || o.mounts.find((x) => x.project === p.id)?.own);
}

function rowsOf(s: Snapshot, o: One): ValueRow[] {
  const same = sameOf(o);
  const places = placesOf(s, o);
  const ownAt = (p: ProjectView, name: string): Cell => {
    const own = o.mounts.find((x) => x.project === p.id)?.own;
    if (!own?.names.some((n) => same(n, name))) return { state: "usual" };
    if (own.lost) return { state: "lost" };
    return own.state === "failed" ? { state: "wrong", detail: own.detail?.split("\n")[0] } : { state: "kept" };
  };
  const at = (name: string) => Object.fromEntries(places.map((p) => [p.id, ownAt(p, name)]));
  if (o.server) {
    const p = o.server;
    const names = [...p.values];
    for (const m of o.mounts) for (const n of m.own?.names ?? []) if (!names.some((x) => same(x, n))) names.push(n);
    return names.map((name) => ({ name, secret: true, choice: false, usual: p.missing?.some((x) => same(x, name)) ? { state: "lost" } : p.values.some((x) => same(x, name)) ? { state: "kept" } : { state: "none" }, at: at(name) }));
  }
  const u = o.use!;
  return settingsOf(u, o.pkg).map((x) => {
    const kept = u.values.includes(x.name);
    const shown = x.kind === "secret" ? undefined : u.shown?.[x.name];
    const usual: Cell = kept ? { state: "kept", ...(shown ? { shown } : {}) } : x.required ? { state: "missing" } : { state: "none" };
    return { name: x.name, setting: x, secret: x.kind === "secret", choice: x.kind === "choice", usual, at: x.kind === "choice" ? {} : at(x.name) };
  });
}

/** What a row in the list waits for from the owner, in a word; none when nothing. */
export function wantsOf(s: Snapshot, o: One): string | null {
  if (!o.on) return null;
  const parts = partsOf(s, o);
  const rows = rowsOf(s, o);
  const missing = rows.filter((r) => r.usual.state === "missing" || r.usual.state === "lost").length;
  const wrong = rows.reduce((n, r) => n + Object.values(r.at).filter(off).length, 0);
  if (missing) return `要填 ${missing} 项`;
  if (o.server?.state === "needs_login" || parts.some((x) => x.state === "needs_login")) return "要登录";
  if (parts.some((x) => x.state === "needs_approval")) return "要你看一下";
  if (wrong) return `${wrong} 项单独的值不管用`;
  return null;
}

/** As in the list: its glyph and line. */
export const statusOf = (s: Snapshot, o: One) => (o.server ? pluginStatus(o.server, hungOf(s, o)) : useStatus(o.use!, partsOf(s, o), o.agent, hungOf(s, o)));
export const lineOf = (s: Snapshot, o: One) => (o.server ? pluginLine(o.server, hungOf(s, o)) : useLine(o.use!, partsOf(s, o), o.agent, hungOf(s, o)));

/** What a server is given, with what is changed. */
const specOf = (p: PluginView, more: Partial<PluginSpec> = {}): PluginSpec => ({
  name: p.name,
  at: p.at,
  values: p.values.map((name) => ({ name })),
  ask: p.ask,
  ...(p.private ? { private: true } : {}),
  ...(p.client ? { client: { id: p.client } } : {}),
  ...more,
});

export function PluginPage(props: { desk: Desk; one: One; held: Held; send: Send; failed: string | null; onBack: () => void; onRemove?: () => void; /** The value open at first, as `NAME@place` ("" for everywhere): a design frame. */ open?: string; /** Its connection is being changed, at first, to where it says: a design frame. */ connecting?: boolean | string }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const o = () => props.one;
  const turn = (on: boolean) => void props.send(o().server ? { kind: "plugin_set", agent: o().m.agent, name: o().m.name, on } : { kind: "package_set", agent: o().m.agent, package: o().m.name, on }, on ? "没启用" : "没停用");
  const connect = signal<{ wantsClient?: boolean; at?: string } | null>(props.connecting ? (typeof props.connecting === "string" ? { at: props.connecting } : {}) : null);
  return (
    <Page>
      <If when={!phone()}>
        <View class="flex-row">
          <Action lead="back" edge="start" label="插件" name="回到插件" onPress={props.onBack} />
        </View>
      </If>
      <View style={{ width: "100%", maxWidth: 760 }}>
        <PageHead title={o().name} sub={nameThen(o().agent.name, o().server ? "的 MCP 服务器" : "的插件")}>
          <Actions buttons>
            <Button small label={o().on ? "停用" : "启用"} name={nameThen(o().name, o().on ? "停用" : "启用")} onPress={() => turn(!o().on)} />
            <If when={props.onRemove}>{(rm) => <Button small kind="danger" label="移除" name={nameThen(o().name, "移除")} onPress={rm()} />}</If>
          </Actions>
        </PageHead>
      </View>
      <HeldBar held={props.held} />
      <Failed text={props.failed} />
      <View class="gap-6" style={{ width: "100%", maxWidth: 760 }}>
        <Stands desk={props.desk} s={s()} one={o()} send={props.send} onClient={() => connect.set({ wantsClient: true })} />
        <If when={rowsOf(s(), o()).length || o().server}>
          <Card>
            <CardHead title="要给它的值" count={rowsOf(s(), o()).length || ""} />
            <Values desk={props.desk} s={s()} one={o()} open={props.open} />
          </Card>
        </If>
        <Use desk={props.desk} s={s()} one={o()} held={props.held} send={props.send} />
        <If when={o().server}>
          {(p) => (
            <Card>
              <CardHead title="连接" more={connect() ? undefined : "改连接"} onMore={() => connect.set({})} />
              <If when={connect()} else={
                <View class="gap-1">
                  <Text style={{ ...type.body, fontFamily: token("font-mono"), color: token("foreground-secondary") }}>{p().at}</Text>
                  <If when={p().client}>{(c) => <Meta>{`登录用的客户端：${c()}`}</Meta>}</If>
                </View>
              }>
                {(c) => <Connection desk={props.desk} s={s()} one={o()} p={p()} wantsClient={!!c().wantsClient} at={c().at} onDone={() => connect.set(null)} />}
              </If>
            </Card>
          )}
        </If>
      </View>
    </Page>
  );
}

/** How it stands: a server's connection and sign-in, a package's parts. */
function Stands(props: { desk: Desk; s: Snapshot; one: One; send: Send; onClient: () => void }) {
  const o = () => props.one;
  return (
    <If when={o().server} else={<PackageStands desk={props.desk} s={props.s} one={o()} send={props.send} />}>
      {(p) => {
        const at = () => ({ agent: p().agent, name: p().name });
        const signIn = signingIn(props.desk, (code) => code === "no_client" && props.onClient());
        const act = (): { label: string; press: () => void } | null => {
          switch (p().state) {
            case "needs_login": {
              const label = signInLabel(signIn.busy(), p().signIn);
              return label ? { label, press: () => void signIn.begin(at()) } : null;
            }
            case "failed":
            case "disconnected":
              return { label: "再试一次", press: () => void props.send({ kind: "plugin_retry", agent: p().agent, name: p().name }, "没试") };
            default:
              return null;
          }
        };
        return (
          <Card>
            <CardHead title="怎么样了" />
            <View class="flex-row items-start gap-2">
              <View style={{ paddingTop: 4 }}>
                <Glyph status={statusOf(props.s, o())} size={10} />
              </View>
              <View class="flex-1" style={{ minWidth: 0 }}>
                <Text accessibilityLiveRegion="polite" style={{ ...type.body, color: p().state === "failed" ? token("destructive") : token("foreground") }}>{lineOf(props.s, o())}</Text>
                <Notes lines={[unusableLine(p())]} />
              </View>
              <If when={act()}>{(a) => <Button small label={a().label} onPress={() => a().press()} />}</If>
              <If when={p().login === "done"}>
                <Action label="退出登录" name={nameThen(p().name, "退出登录")} onPress={() => void props.send({ kind: "plugin_logout", agent: p().agent, name: p().name }, "没退出")} />
              </If>
            </View>
            <If when={p().state === "failed" && p().detail ? p().detail : undefined}>{(d) => <Said text={d()} />}</If>
            <If when={signIn.problem() ?? (p().signIn?.problem ? signInWord[p().signIn!.problem!] : undefined)}>{(t) => <Meta wrong>{t()}</Meta>}</If>
            <If when={p().state === "needs_login" && p().signIn && !p().signIn!.problem}>
              <SignIn at={at()} unopened={signIn.unopened()} onOpen={() => void signIn.show(p().signIn!.url)} desk={props.desk} />
            </If>
          </Card>
        );
      }}
    </If>
  );
}

function PackageStands(props: { desk: Desk; s: Snapshot; one: One; send: Send }) {
  const o = () => props.one;
  const u = () => o().use!;
  const parts = () => partsOf(props.s, o());
  const servers = () => (u().on ? parts().filter((x) => x.kind === "mcp" && x.name) : []);
  const unapproved = () => !!o().pkg?.code && !o().pkg!.code!.trusted;
  return (
    <Card>
      <CardHead title="怎么样了" />
      <View class="flex-row items-start gap-2">
        <View style={{ paddingTop: 4 }}>
          <Glyph status={statusOf(props.s, o())} size={10} />
        </View>
        <View class="flex-1" style={{ minWidth: 0 }}>
          <Text accessibilityLiveRegion="polite" style={{ ...type.body, color: u().on && u().problem ? token("destructive") : token("foreground") }}>{lineOf(props.s, o())}</Text>
        </View>
      </View>
      <If when={u().on && unapproved()}>
        <Code p={o().pkg!} now={props.s.now} send={props.send} />
      </If>
      <If when={u().on && u().detail ? u().detail : undefined}>{(d) => <Said text={d()} />}</If>
      <Each of={servers()} key={(x: PartView) => x.id}>
        {(x) => <ServerPart x={x()} s={props.s} desk={props.desk} send={props.send} />}
      </Each>
    </Card>
  );
}

/** The values, as a table while there is room for its columns, else a value at a time with a line for each place; one is changed under it. */
function Values(props: { desk: Desk; s: Snapshot; one: One; open?: string }) {
  const o = () => props.one;
  const rows = () => rowsOf(props.s, o());
  const places = () => placesOf(props.s, o());
  const cols = () => [{ id: "", name: "平时" }, ...places().map((p) => ({ id: p.id, name: `${placeName(p)}${p.kind === "home" ? "那里" : "里"}` }))];
  const [n0, p0] = props.open?.split("@") ?? [];
  const open = signal<{ name: string; place: string } | null>(props.open ? { name: n0!, place: p0 ?? "" } : null);
  const adding = signal(false);
  /** A table while each place has 160pt beside the names. */
  const fits = () => 180 + 160 * cols().length;
  const cellOf = (r: ValueRow, place: string): Cell => (place ? (r.at[place] ?? { state: "usual" }) : r.usual);
  const pick = (name: string, place: string) => {
    adding.set(false);
    open.set(open()?.name === name && open()?.place === place ? null : { name, place });
  };
  const shown = (r: ValueRow, c: Cell) => (c.state === "kept" ? (r.secret ? "存着 ••••" : (c.shown ?? "存着")) : c.state === "none" && r.setting && !r.setting.required ? "没设" : cellWord[c.state]);
  /** One cell: pressed, its value is changed under the table. A choice is had everywhere alike. */
  const CellButton = (p: { r: ValueRow; place: string; label: string }) => {
    const c = () => cellOf(p.r, p.place);
    const fixed = () => p.place !== "" && p.r.choice;
    return (
      <If when={!fixed()} else={<Meta>跟平时一样</Meta>}>
        <View
          role="button"
          accessibilityLabel={`${p.r.name}，${p.label}：${cellWord[c().state]}`}
          accessibilityState={{ selected: open()?.name === p.r.name && open()?.place === p.place }}
          onPress={() => pick(p.r.name, p.place)}
          class="flex-row items-center gap-2"
          style={{ minHeight: 28, paddingHorizontal: 8, marginLeft: -8, borderRadius: token("radius-row"), backgroundColor: open()?.name === p.r.name && open()?.place === p.place ? token("muted") : "transparent", maxWidth: "100%" }}
          hoverStyle={{ backgroundColor: token("muted") }}
          focusVisibleStyle={ring()}
        >
          <If when={off(c())}>
            <Glyph status={c().state === "wrong" ? "failed" : "waiting"} size={10} />
          </If>
          <Text style={{ ...type.caption, color: c().state === "wrong" ? token("destructive") : off(c()) ? token("wait") : c().state === "kept" ? token("foreground") : token("muted-foreground"), fontWeight: off(c()) ? "600" : "400", flexShrink: 1, numberOfLines: 1 }}>{shown(p.r, c())}</Text>
        </View>
      </If>
    );
  };
  return (
    <View class="gap-3">
      <If when={rows().length} else={<Meta>它不要什么值。要的话（比如一个密钥），加一项</Meta>}>
        <Fitted from={fits()}>
          {(table) => (
            <If when={table()} else={
              <View>
                <Each of={rows()} key={(r) => r.name}>
                  {(r, i) => (
                    <View class="gap-1" style={{ paddingVertical: 8, borderTopWidth: i() === 0 ? 0 : 1, borderColor: token("border") }}>
                      <Text style={{ ...type.body, fontFamily: token("font-mono"), color: token("foreground") }}>{r().setting ? settingName(r().setting!) : r().name}</Text>
                      <Each of={cols()} key={(c) => c.id}>
                        {(c) => (
                          <View class="flex-row items-center gap-3">
                            <Text style={{ ...type.caption, color: token("muted-foreground"), width: 120, numberOfLines: 1 }}>{c().name}</Text>
                            <View class="flex-1 flex-row" style={{ minWidth: 0 }}>
                              <CellButton r={r()} place={c().id} label={c().name} />
                            </View>
                          </View>
                        )}
                      </Each>
                    </View>
                  )}
                </Each>
              </View>
            }>
              <View>
                <View class="flex-row items-center" style={{ paddingBottom: 6 }}>
                  <View style={{ width: 180 }} />
                  <Each of={cols()} key={(c) => c.id}>{(c) => <Text class="flex-1" style={{ ...type.caption, fontWeight: "600", color: token("foreground-secondary"), numberOfLines: 1 }}>{c().name}</Text>}</Each>
                </View>
                <Each of={rows()} key={(r) => r.name}>
                  {(r) => (
                    <View class="flex-row items-center" style={{ minHeight: 40, paddingVertical: 4, borderTopWidth: 1, borderColor: token("border") }}>
                      <View style={{ width: 180, paddingRight: 12 }}>
                        <Text style={{ ...type.body, fontFamily: token("font-mono"), color: token("foreground"), numberOfLines: 1 }}>{r().setting ? settingName(r().setting!) : r().name}</Text>
                        <If when={r().setting?.description}>{(d) => <Meta one>{d()}</Meta>}</If>
                      </View>
                      <Each of={cols()} key={(c) => c.id}>
                        {(c) => (
                          <View class="flex-1 flex-row" style={{ minWidth: 0 }}>
                            <CellButton r={r()} place={c().id} label={c().name} />
                          </View>
                        )}
                      </Each>
                    </View>
                  )}
                </Each>
              </View>
            </If>
          )}
        </Fitted>
      </If>
      <If when={open() && rows().find((r) => r.name === open()!.name)}>
        {(r) => <Edit desk={props.desk} s={props.s} one={o()} r={r()} place={open()!.place} placeName={cols().find((c) => c.id === open()!.place)?.name ?? ""} cell={cellOf(r(), open()!.place)} onDone={() => open.set(null)} />}
      </If>
      <If when={adding()}>
        <Add desk={props.desk} s={props.s} one={o()} cols={cols()} onDone={() => adding.set(false)} />
      </If>
      <If when={o().server && !adding()}>
        <View class="flex-row">
          <Action edge="start" lead="plus" label="加一项" onPress={() => (open.set(null), adding.set(true))} />
        </View>
      </If>
      <Meta>{places().length ? "「跟平时一样」的地方用平时的。" : ""}值加密存在 agent 所在的电脑上，agent 看不到</Meta>
    </View>
  );
}

/** What goes, for one value of one place: everywhere (a server's, a package's) or on a project. `value` null: it is taken away. */
function sender(desk: Desk, o: One) {
  const same = sameOf(o);
  return async (name: string, place: string, value: string | null): Promise<string | null> => {
    let c: Command;
    if (place) {
      const own = o.mounts.find((x) => x.project === place)?.own;
      const keep = own && !own.lost ? own.names.filter((n) => !same(n, name)).map((n) => ({ name: n })) : [];
      c = { kind: "mount_values", project: place, ...o.m, values: [...keep, ...(value !== null ? [{ name, value }] : [])] };
    } else if (o.server) {
      const p = o.server;
      const values: { name: string; value?: string }[] = p.values.flatMap((n) => (same(n, name) ? (value !== null ? [{ name: n, value }] : []) : [{ name: n }]));
      if (value !== null && !p.values.some((n) => same(n, name))) values.push({ name, value });
      c = { kind: "plugin_update", agent: p.agent, plugin: specOf(p, { values }) };
    } else {
      const u = o.use!;
      const values = settingsOf(u, o.pkg).flatMap((x) => (x.name === name ? (value !== null && value !== "" ? [{ name, value }] : []) : u.values.includes(x.name) ? [{ name: x.name }] : []));
      c = { kind: "package_set", agent: u.agent, package: u.package, values };
    }
    const r = await desk.command(c);
    if (r.ok) return null;
    if (r.code === "invalid" && r.field === "values") return o.server?.kind === "url" || place ? "名字只能是字母、数字、_ 和 -，不能重复；值只能是一行。标着「要重新填」的要先填上" : "名字只能是字母、数字、_ 和 -，不能重复。标着「要重新填」的要先填上";
    return `没存上：${refusalWord(r)}`;
  };
}

/** One value of one place being changed. */
function Edit(props: { desk: Desk; s: Snapshot; one: One; r: ValueRow; place: string; placeName: string; cell: Cell; onDone: () => void }) {
  const typed = signal(props.r.choice || (!props.r.secret && props.cell.state === "kept") ? (props.cell.shown ?? "") : "");
  const busy = signal(false);
  const error = signal<string | null>(null);
  const send = sender(props.desk, props.one);
  const go = async (value: string | null) => {
    if (busy()) return;
    if (value === "" && !props.r.choice) return error.set("还没填");
    busy.set(true);
    const e = await send(props.r.name, props.place, value);
    busy.set(false);
    if (e) error.set(e);
    else props.onDone();
  };
  const title = () => `${props.r.setting ? settingName(props.r.setting) : props.r.name} · ${props.place ? `只在${props.placeName}用` : "平时用的"}`;
  return (
    <View style={{ ...panel(), gap: 10 }}>
      <Text style={{ ...type.body, color: token("foreground") }}>{title()}</Text>
      <If when={props.cell.state === "wrong" && props.cell.detail}>{(d) => <Meta wrong>{`上次用的时候：${d()}`}</Meta>}</If>
      <If when={props.cell.state === "lost"}>
        <Meta>存着的读不出来了，或者是给原来那个地址的。重新填一下</Meta>
      </If>
      <If when={props.r.choice && props.r.setting && props.one.use} else={
        <View class="flex-row items-center gap-2">
          <TextField small grow secret={props.r.secret} placeholder={props.r.secret ? "新的值，存下以后不再显示" : "值"} label={props.r.setting ? settingName(props.r.setting) : props.r.name} value={typed()} onChange={(v) => (error.set(null), typed.set(v))} onSubmit={() => void go(typed())} />
          <Button small kind="primary" label={busy() ? "正在存" : "存下"} onPress={() => void go(typed())} />
          <Button small label="取消" onPress={props.onDone} />
        </View>
      }>
        <Choice x={props.r.setting!} u={props.one.use!} desk={props.desk} value={typed()} over={{}} again={props.one.pkg?.code?.trusted?.at} onChange={(v) => typed.set(v)} />
        <View class="flex-row items-center gap-2">
          <Button small kind="primary" label={busy() ? "正在存" : "存下"} onPress={() => void go(typed())} />
          <Button small label="取消" onPress={props.onDone} />
        </View>
      </If>
      <If when={error()}>{(e) => <Meta wrong>{e()}</Meta>}</If>
      <If when={there(props.cell) && !props.r.choice}>
        <View class="flex-row">
          <Action edge="start" tone="danger" label={props.place ? "不单独给了，用平时的" : "清掉这个值"} onPress={() => void go(null)} />
        </View>
      </If>
    </View>
  );
}

/** A value of a server's that it is not given yet: everywhere, or on one project alone. */
function Add(props: { desk: Desk; s: Snapshot; one: One; cols: { id: string; name: string }[]; onDone: () => void }) {
  const name = signal("");
  const value = signal("");
  const place = signal("");
  const busy = signal(false);
  const error = signal<string | null>(null);
  const send = sender(props.desk, props.one);
  const url = () => props.one.server?.kind === "url";
  const save = async () => {
    if (busy()) return;
    if (!name().trim() || !value()) return error.set("名字和值都要填");
    busy.set(true);
    const e = await send(name().trim(), place(), value());
    busy.set(false);
    if (e) error.set(e);
    else props.onDone();
  };
  return (
    <View style={{ ...panel(), gap: 12 }}>
      <Text style={{ ...type.body, color: token("foreground") }}>{url() ? "加一个请求头" : "加一个环境变量"}</Text>
      <View class="flex-row flex-wrap items-center gap-2">
        <TextField small width={180} placeholder={url() ? "Authorization" : "API_KEY"} label="新一项的名字" value={name()} onChange={(v) => (error.set(null), name.set(v))} />
        <TextField small grow secret placeholder="值，存下以后不再显示" label="新一项的值" value={value()} onChange={(v) => (error.set(null), value.set(v))} />
      </View>
      <If when={props.cols.length > 1}>
        <Choices label="给哪里用" items={props.cols.map((c) => ({ id: c.id, label: c.id ? `只在${c.name}` : "平时" }))} value={place()} onChange={(id) => place.set(id)} />
      </If>
      <If when={error()}>{(e) => <Meta wrong>{e()}</Meta>}</If>
      <View class="flex-row items-center gap-2">
        <Button small kind="primary" label={busy() ? "正在存" : "存下"} onPress={() => void save()} />
        <Button small label="取消" onPress={props.onDone} />
      </View>
    </View>
  );
}

const ASKS: AskMode[] = ["writes", "always", "never"];

/** How it is used: what is asked before its tools, and where it hangs, private or not. Each takes effect when picked. */
function Use(props: { desk: Desk; s: Snapshot; one: One; held: Held; send: Send }) {
  const o = () => props.one;
  const where = () => hangsOn(props.s, o().mounts);
  const ask = (a: AskMode) => void props.send(o().server ? { kind: "plugin_set", agent: o().m.agent, name: o().m.name, ask: a } : { kind: "package_set", agent: o().m.agent, package: o().m.name, ask: a }, "没改");
  const label = (p: ProjectView, priv: boolean) => `${where().length > 1 ? `在${placeName(p)}${p.kind === "home" ? "那里" : "里"}` : ""}${privateWord(!priv)}`;
  const unhang = (p: ProjectView) => {
    const what = `${mountThen("卸下", { plugin: o().m.plugin, name: o().name })}（${placeName(p)}）`;
    const { desk } = props;
    props.held.start(what, async () => {
      const r = await desk.command({ kind: "plugin_mount", project: p.id, ...o().m, on: false });
      return r.ok ? `${mountThen("卸下了", { plugin: o().m.plugin, name: o().name })}，在${placeName(p)}用不了它了` : { failed: `没${what}：${refusalWord(r)}` };
    });
  };
  const hangs = () => !o().pkg || o().pkg!.servers.length > 0;
  return (
    <Card>
      <CardHead title="怎么用" />
      <Field label="用它的工具之前" hint="选了就生效">
        <Choices label="用它的工具之前" items={ASKS.map((id) => ({ id, label: askModeWord[id] }))} value={o().ask} onChange={(id) => ask(id as AskMode)} />
      </Field>
      <If when={o().server}>
        {(p) => (
          <Field label="挂到新的项目上时" hint="私密的话，agent 读过外来的内容以后要用它往里写，会先问你；跟别人聊的时候也用不到它">
            <Choices label="挂到新的项目上时" items={[{ id: "open", label: "平常" }, { id: "private", label: "默认私密" }]} value={p().private ? "private" : "open"} onChange={(id) => void props.send({ kind: "plugin_update", agent: p().agent, plugin: specOf(p(), { private: id === "private" ? true : undefined }) }, "没改")} />
          </Field>
        )}
      </If>
      <If when={hangs()}>
        <View class="gap-1">
          <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground-secondary") }}>挂在哪</Text>
          <If when={where().length} else={<Meta>{hangsLine(props.s, o().agent, o().mounts) ?? ""}</Meta>}>
            <Each of={where()} key={(p) => p.id}>
              {(p, i) => {
                const priv = () => !!o().mounts.find((x) => x.project === p().id)?.private;
                return (
                  <Row first={i() === 0}>
                    <View class="flex-1" style={{ minWidth: 0 }}>
                      <Text style={{ ...type.body, color: token("foreground") }}>{p().kind === "home" ? "它自己" : placeName(p())}</Text>
                      <Meta>{priv() ? "私密：读过外来的内容以后，要往里写会先问你" : "平常"}</Meta>
                    </View>
                    <Actions>
                      <Action label={privateWord(!priv())} name={nameThen(o().name, label(p(), priv()))} onPress={() => holdPrivate(props.desk, props.held, p(), o().m, !priv(), o().name)} />
                      <Action label="卸下" name={`${mountThen("卸下", { plugin: o().m.plugin, name: o().name })}（${placeName(p())}）`} onPress={() => unhang(p())} />
                    </Actions>
                  </Row>
                );
              }}
            </Each>
            <Meta>在项目页里挂上别的</Meta>
          </If>
        </View>
      </If>
    </Card>
  );
}

/** Where a server is, and the client it signs in with. Elsewhere, the values it is given are not for there: what that takes is said before it is saved. */
function Connection(props: { desk: Desk; s: Snapshot; one: One; p: PluginView; wantsClient: boolean; at?: string; onDone: () => void }) {
  const at = signal(props.at ?? props.p.at);
  const client = signal(props.p.client ?? "");
  const clientSecret = signal("");
  const again = signal<Record<string, string>>({});
  const busy = signal(false);
  const error = signal<string | null>(null);
  const url = () => /^https?:\/\//i.test(at().trim());
  const isUrl = (x: string) => /^https?:\/\//i.test(x);
  const origin = (x: string) => {
    try {
      return new URL(x).origin;
    } catch {
      return null;
    }
  };
  /** As the daemon has it: what was kept for one place is not for another. */
  const moved = () => isUrl(props.p.at) && (!url() || origin(props.p.at) !== origin(at().trim()));
  const owns = () => props.one.mounts.filter((m) => m.own?.names.length);
  const typed = (v: string) => {
    error.set(null);
    const p = pasted(v);
    if (!p) return at.set(v);
    at.set(p.at);
    again.set(Object.fromEntries(p.values.map((x) => [x.name, x.value])));
  };
  const save = async () => {
    if (busy()) return;
    if (!at().trim()) return error.set("要一条命令，或者一个网址");
    const values = moved() ? props.p.values.filter((n) => again()[n]).map((name) => ({ name, value: again()[name]! })) : props.p.values.map((name) => (again()[name] ? { name, value: again()[name]! } : { name }));
    busy.set(true);
    const r = await props.desk.command({ kind: "plugin_update", agent: props.p.agent, plugin: specOf(props.p, { at: at().trim(), values, client: url() && client().trim() ? { id: client().trim(), ...(clientSecret() ? { secret: clientSecret() } : {}) } : undefined }) });
    busy.set(false);
    if (r.ok) return props.onDone();
    error.set(r.field === "at" ? "这条命令或网址读不懂，看看引号是不是成对" : `没存上：${refusalWord(r)}`);
  };
  return (
    <View class="gap-4">
      <Field label="命令或网址" error={error()} hint="它的说明里给的那条，比如 npx -y … 或 https://…；给的是一段 JSON 也可以直接贴进来">
        <TextField grow placeholder="npx -y @example/mcp-server" label="命令或网址" value={at()} onChange={typed} />
      </Field>
      <If when={moved() && (props.p.values.length || owns().length)}>
        <View style={{ ...panel(), gap: 8 }}>
          <View class="flex-row items-start gap-2">
            <View style={{ paddingTop: 4 }}>
              <Glyph status="waiting" size={10} />
            </View>
            <View class="flex-1 gap-1">
              <Text style={{ ...type.body, color: token("foreground") }}>换了地方，存着的值不会带过去</Text>
              <Meta>{[props.p.values.length ? "平时的在下面重新填，空着的就去掉" : "", owns().length ? `${owns().map((m) => placeName(props.s.projects.find((p) => p.id === m.project) ?? ({ kind: "project", name: m.project } as ProjectView))).join("、")}里单独给的要到时候重新填，填上之前那里用不了它` : "", "登录也要重新登"].filter(Boolean).join("；")}</Meta>
            </View>
          </View>
          <Each of={props.p.values}>
            {(n) => <TextField small grow secret placeholder={`${n()} 的新值`} label={`${n()} 的新值`} value={again()[n()] ?? ""} onChange={(v) => again.set({ ...again(), [n()]: v })} />}
          </Each>
        </View>
      </If>
      <If when={url() && (props.wantsClient || client())}>
        <Field label="登录用的客户端" hint={`这个服务器不自动登记。在它的网站上建一个应用，回调地址填 ${props.desk.url()}/signed-in，把 ID 和密钥贴过来（没给密钥就空着）`}>
          <View class="flex-row flex-wrap items-center gap-2">
            <TextField width={240} placeholder="客户端 ID" label="客户端 ID" value={client()} onChange={(v) => client.set(v)} />
            <TextField width={240} secret placeholder="客户端密钥" label="客户端密钥" value={clientSecret()} onChange={(v) => clientSecret.set(v)} />
          </View>
        </Field>
      </If>
      <View class="flex-row items-center gap-3">
        <Button kind="primary" label={busy() ? "正在存" : "存下"} onPress={() => void save()} />
        <Button label="取消" onPress={props.onDone} />
      </View>
    </View>
  );
}
