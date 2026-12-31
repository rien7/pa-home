// Option B · 一个插件一页: 插件 lists each one as a row that opens, saying only
// what it waits for; its page has how it stands, its values as one table (a
// column for the usual and one for each project it hangs on, so the values of a
// project's own are here too), how it is used (taking effect when picked), and
// its connection. One value is changed at a time, under the table.
import { signal, Text, token, View } from "nsh";

import { Action, Actions, Button, Card, CardHead, Choices, Face, Glyph, Meta, PageHead, Row, Switch, Tag, TextField, type } from "../../../../../components";
import { ring } from "../../../../../components/theme";
import { askWord, byId, type Plugin, plugins, stateWord, type ValueState } from "./data";

const glyph = { ok: "done", wait: "waiting", failed: "failed" } as const;

/** 插件: one row each, that opens its page. */
export function BList() {
  return (
    <View class="flex-1" style={{ backgroundColor: token("background"), padding: 32 }}>
      <View style={{ width: "100%", maxWidth: 760 }}>
        <Card gap={0}>
          <View class="flex-row items-center gap-3">
            <Face tone="blue" mood="idle" size={20} />
            <View class="flex-1">
              <CardHead title="工作 PA" count={plugins.length} />
            </View>
            <Action lead="plus" edge="end" label="接 MCP 服务器" />
          </View>
          <Each of={plugins}>
            {(x, i) => (
              <Row first={i() === 0} onPress={() => undefined}>
                <Glyph status={glyph[x().status]} />
                <View class="flex-1" style={{ minWidth: 0 }}>
                  <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{x().name}</Text>
                  <Meta one>{[x().kind === "package" ? "插件" : "MCP 服务器", x().line, x().hangs.length ? `挂在${x().hangs.map((h) => h.name).join("、")}` : ""].filter(Boolean).join(" · ")}</Meta>
                </View>
                <If when={x().wants}>{(w) => <Tag text={w()} tone="wait" />}</If>
              </Row>
            )}
          </Each>
        </Card>
      </View>
    </View>
  );
}

const cellInk = (s: ValueState) => (s === "missing" || s === "lost" ? token("wait") : s === "wrong" ? token("destructive") : s === "usual" ? token("muted-foreground") : token("foreground"));

/** The values: a row each, a column for the usual and one for each project it hangs on. */
function Table(p: { x: Plugin; open?: string }) {
  const cols = () => [{ id: "", name: "平时" }, ...p.x.hangs.filter((h) => h.id !== "home")];
  const open = signal<string | null>(p.open ?? null);
  const typed = signal("");
  const v = () => p.x.values.find((x) => x.name === (open() ?? "@").split("@")[0]);
  const place = () => cols().find((c) => c.id === (open() ?? "@").split("@")[1]);
  return (
    <View class="gap-3">
      <View>
        <View class="flex-row items-center" style={{ paddingBottom: 6 }}>
          <View style={{ width: 160 }} />
          <Each of={cols()}>{(c) => <Text class="flex-1" style={{ ...type.caption, fontWeight: "600", color: token("foreground-secondary") }}>{c().id ? `「${c().name}」里` : c().name}</Text>}</Each>
        </View>
        <Each of={p.x.values}>
          {(v) => (
            <View class="flex-row items-center" style={{ minHeight: 40, borderTopWidth: 1, borderColor: token("border") }}>
              <View style={{ width: 160 }}>
                <Text style={{ ...type.body, fontFamily: token("font-mono"), color: token("foreground") }}>{v().name}</Text>
                <If when={v().note}>
                  <Meta one>{v().note}</Meta>
                </If>
              </View>
              <Each of={cols()}>
                {(c) => {
                  const s = () => v().at[c().id] ?? { state: "usual" as ValueState };
                  const id = () => `${v().name}@${c().id}`;
                  return (
                    <View class="flex-1 flex-row" style={{ minWidth: 0 }}>
                      <View
                        role="button"
                        accessibilityLabel={`${v().name}，${c().name}：${stateWord[s().state]}`}
                        accessibilityState={{ selected: open() === id() }}
                        onPress={() => open.set(open() === id() ? null : id())}
                        class="flex-row items-center gap-2"
                        style={{ height: 28, paddingHorizontal: 8, marginLeft: -8, borderRadius: token("radius-row"), backgroundColor: open() === id() ? token("muted") : "transparent", maxWidth: "100%" }}
                        hoverStyle={{ backgroundColor: token("muted") }}
                        focusVisibleStyle={ring()}
                      >
                        <If when={s().state === "missing" || s().state === "lost" || s().state === "wrong"}>
                          <Glyph status={s().state === "wrong" ? "failed" : "waiting"} size={10} />
                        </If>
                        <Text style={{ ...type.caption, color: cellInk(s().state), fontWeight: s().state === "missing" || s().state === "wrong" || s().state === "lost" ? "600" : "400", numberOfLines: 1, flexShrink: 1 }}>
                          {s().state === "kept" ? (v().secret ? "存着 ••••" : (s().shown ?? "存着")) : stateWord[s().state]}
                        </Text>
                      </View>
                    </View>
                  );
                }}
              </Each>
            </View>
          )}
        </Each>
      </View>
      <If when={v() && place()}>
        <View class="gap-2" style={{ padding: 12, borderRadius: token("radius-row"), backgroundColor: token("muted") }}>
          <Text style={{ ...type.body, color: token("foreground") }}>{`${v()!.name} · ${place()!.id ? `只在「${place()!.name}」里用` : "平时用的"}`}</Text>
          <If when={v()!.at[place()!.id]?.detail}>{(d) => <Meta wrong>{`上次用的时候：${d()}`}</Meta>}</If>
          <View class="flex-row items-center gap-2">
            <TextField small grow secret={v()!.secret} placeholder={v()!.secret ? "新的值，存下以后不再显示" : "值"} label={`${v()!.name}的新值`} value={typed()} onChange={(t) => typed.set(t)} />
            <Button small kind="primary" label="存下" onPress={() => open.set(null)} />
            <Button small label="取消" onPress={() => open.set(null)} />
          </View>
          <If when={v()!.at[place()!.id]?.state === "kept" || v()!.at[place()!.id]?.state === "wrong"}>
            <View class="flex-row">
              <Action edge="start" tone="danger" label={place()!.id ? "不单独给了，用平时的" : "清掉这个值"} />
            </View>
          </If>
        </View>
      </If>
      <Meta>空着的格子用平时的。值加密存在 daemon 那台电脑上，agent 看不到</Meta>
    </View>
  );
}

/** One plugin's page. `open`: the value being changed, as `NAME@place`. */
export function BPage(p: { id: string; open?: string }) {
  const x = byId(p.id);
  const ask = signal<string>(x.ask);
  const priv = signal<Record<string, boolean>>(Object.fromEntries(x.hangs.map((h) => [h.id, !!h.private])));
  return (
    <View class="flex-1 gap-6" style={{ backgroundColor: token("background"), padding: 32 }}>
      <View class="flex-row">
        <Action lead="back" edge="start" label="插件" />
      </View>
      <View style={{ width: "100%", maxWidth: 760 }}>
      <PageHead title={x.name} sub={[x.kind === "package" ? "工作 PA 的插件" : "工作 PA 的 MCP 服务器", x.line].join(" · ")}>
        <Actions buttons>
          <Button small label="停用" />
          <Button small kind="danger" label="移除" />
        </Actions>
      </PageHead>
      </View>
      <View class="gap-6" style={{ width: "100%", maxWidth: 760 }}>
        <If when={x.parts.length}>
          <Card>
            <CardHead title="怎么样了" />
            <Each of={x.parts}>
              {(pt) => (
                <View class="flex-row items-center gap-2">
                  <Glyph status={glyph[pt().status]} size={10} />
                  <Text class="flex-1" style={{ ...type.body, color: token("foreground-secondary") }}>{`${pt().name}：${pt().line}`}</Text>
                  <If when={pt().act}>{(a) => <Button small label={a()} />}</If>
                </View>
              )}
            </Each>
          </Card>
        </If>
        <If when={x.values.length}>
          <Card>
            <CardHead title="要给它的值" count={x.values.length} />
            <Table x={x} open={p.open} />
          </Card>
        </If>
        <Card>
          <CardHead title="怎么用" />
          <View class="gap-2">
            <Meta>用它的工具之前 · 选了就生效</Meta>
            <Choices label="用它的工具之前" items={(["writes", "always", "never"] as const).map((id) => ({ id, label: askWord[id] }))} value={ask()} onChange={(id) => ask.set(id)} />
          </View>
          <View>
            <Meta>挂在哪 · 私密的地方，agent 读过外来的内容以后要往里写会先问你</Meta>
            <Each of={x.hangs}>
              {(h, i) => (
                <Row first={i() === 0}>
                  <Text class="flex-1" style={{ ...type.body, color: token("foreground") }}>{h().name}</Text>
                  <Switch label="私密" on={!!priv()[h().id]} onChange={(on) => priv.set({ ...priv(), [h().id]: on })} />
                  <Actions>
                    <Action label="卸下" />
                  </Actions>
                </Row>
              )}
            </Each>
          </View>
        </Card>
        <If when={x.at}>
          <Card>
            <CardHead title="连接" more="改连接" onMore={() => undefined} />
            <Text style={{ ...type.body, fontFamily: token("font-mono"), color: token("foreground-secondary") }}>{x.at}</Text>
            <Meta>换了地址，存着的值不会带过去：改的时候会先说哪几个要重新填</Meta>
          </Card>
        </If>
      </View>
    </View>
  );
}
