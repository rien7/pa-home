// Option A · 值摆在明面上: the plugins page keeps its list, but every value is a
// line of its own that says how it stands, everywhere it is used, and is
// changed alone (换一个 / 清掉 / 用平时的). How it is used (ask, private) takes
// effect when picked, like 设置; only the connection is a form with 存下.
import { signal, Text, token, View } from "nsh";

import { Action, Actions, Button, Card, CardHead, Choices, Face, Field, Glyph, Meta, Row, Switch, TextField, type } from "../../../../../components";
import { askWord, type Place, type Plugin, plugins, stateWord, type Value, type ValueState } from "./data";

const glyph = { ok: "done", wait: "waiting", failed: "failed" } as const;
const tone = (s: ValueState) => (s === "missing" || s === "lost" ? token("wait") : s === "wrong" ? token("destructive") : token("foreground-secondary"));

/** One value in one place: its state in words, and what can be done with it there. */
function Line(p: { label: string; sub?: boolean; v: Value; at: string; open?: boolean }) {
  const s = () => p.v.at[p.at]!;
  const editing = signal(!!p.open);
  const typed = signal("");
  return (
    <View class="gap-2" style={{ paddingVertical: 6, paddingLeft: p.sub ? 16 : 0, borderTopWidth: p.sub ? 0 : 1, borderColor: token("border") }}>
      <View class="flex-row items-center gap-3">
        <Text style={{ ...type.body, color: p.sub ? token("foreground-secondary") : token("foreground"), fontFamily: p.sub ? undefined : token("font-mono"), width: 150, numberOfLines: 1 }}>{p.label}</Text>
        <View class="flex-1 flex-row items-center gap-2" style={{ minWidth: 0 }}>
          <If when={s().state === "missing" || s().state === "lost" || s().state === "wrong"}>
            <Glyph status={s().state === "wrong" ? "failed" : "waiting"} size={10} />
          </If>
          <Text style={{ ...type.caption, color: tone(s().state), fontWeight: s().state === "kept" || s().state === "usual" ? "400" : "600" }}>
            {s().state === "kept" && !p.v.secret && s().shown ? s().shown! : s().state === "kept" && p.v.secret ? "存着 ••••" : stateWord[s().state]}
          </Text>
          <If when={s().detail}>
            <Meta one>{s().detail}</Meta>
          </If>
        </View>
        <If when={!editing()}>
          <Actions>
            <If when={s().state === "missing" || s().state === "lost" || s().state === "usual"} else={<Action label={s().state === "wrong" ? "换一个" : p.v.secret ? "换一个" : "改"} onPress={() => editing.set(true)} />}>
              <Action label={s().state === "usual" ? "单独给" : "填上"} tone={s().state === "usual" ? "plain" : "strong"} onPress={() => editing.set(true)} />
            </If>
            <If when={s().state === "kept" || s().state === "wrong"}>
              <Action label={p.sub ? "用平时的" : "清掉"} onPress={() => undefined} />
            </If>
          </Actions>
        </If>
      </View>
      <If when={editing()}>
        <View class="flex-row items-center gap-2" style={{ paddingLeft: p.sub ? 0 : 150 + 12 }}>
          <TextField small grow secret={p.v.secret} placeholder={p.v.secret ? "新的值，存下以后不再显示" : "值"} label={`${p.v.name}的新值`} value={typed()} onChange={(v) => typed.set(v)} />
          <Button small kind="primary" label="存下" onPress={() => editing.set(false)} />
          <Button small label="取消" onPress={() => editing.set(false)} />
        </View>
      </If>
    </View>
  );
}

function Values(p: { x: Plugin; open?: string }) {
  return (
    <View>
      <Each of={p.x.values}>
        {(v) => (
          <>
            <Line label={v().name} v={v()} at="" open={p.open === `${v().name}@`} />
            <Each of={p.x.hangs.filter((h) => h.id !== "home" && v().at[h.id])}>{(h) => <Line sub label={`在「${h().name}」`} v={v()} at={h().id} open={p.open === `${v().name}@${h().id}`} />}</Each>
          </>
        )}
      </Each>
    </View>
  );
}

function Use(p: { x: Plugin }) {
  const ask = signal<string>(p.x.ask);
  const priv = signal<Record<string, boolean>>(Object.fromEntries(p.x.hangs.map((h) => [h.id, !!h.private])));
  return (
    <View class="gap-3" style={{ paddingTop: 4 }}>
      <View class="gap-2">
        <Meta>用它的工具之前 · 选了就生效</Meta>
        <Choices label="用它的工具之前" items={(["writes", "always", "never"] as const).map((id) => ({ id, label: askWord[id] }))} value={ask()} onChange={(id) => ask.set(id)} />
      </View>
      <If when={p.x.hangs.length}>
        <View class="gap-1">
          <Meta>挂在哪 · 私密的地方，agent 读过外来的内容以后要往里写会先问你</Meta>
          <View class="flex-row flex-wrap items-center" style={{ gap: 20 }}>
            <Each of={p.x.hangs}>{(h: () => Place) => <Switch label={`${h().name}私密`} on={!!priv()[h().id]} onChange={(on) => priv.set({ ...priv(), [h().id]: on })} />}</Each>
          </View>
        </View>
      </If>
    </View>
  );
}

function PluginRow(p: { x: Plugin; first?: boolean; open?: string }) {
  return (
    <Row first={p.first} top>
      <View style={{ paddingTop: 4 }}>
        <Glyph status={glyph[p.x.status]} />
      </View>
      <View class="flex-1 gap-3" style={{ minWidth: 0 }}>
        <View class="flex-row items-start gap-3">
          <View class="flex-1" style={{ minWidth: 0 }}>
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{p.x.name}</Text>
            <Meta>{[p.x.kind === "package" ? "插件" : "MCP 服务器", p.x.line].join(" · ")}</Meta>
            <If when={p.x.at}>
              <Meta one>{p.x.at}</Meta>
            </If>
          </View>
          <Actions>
            <If when={p.x.kind === "server"}>
              <Action label="改连接" />
            </If>
            <Action label="停用" />
            <Action label="移除" tone="danger" />
          </Actions>
        </View>
        <Each of={p.x.parts}>
          {(pt) => (
            <View class="flex-row items-center gap-2">
              <Glyph status={glyph[pt().status]} size={10} />
              <Text class="flex-1" style={{ ...type.caption, color: token("foreground-secondary") }}>{`${pt().name}：${pt().line}`}</Text>
              <If when={pt().act}>{(a) => <Button small label={a()} />}</If>
            </View>
          )}
        </Each>
        <If when={p.x.values.length}>
          <Values x={p.x} open={p.open} />
        </If>
        <Use x={p.x} />
      </View>
    </Row>
  );
}

/** The agent's card on 插件, every value in view. `open`: the value being changed, as `NAME@place`. */
export function AList(p: { open?: string }) {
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
          <Each of={plugins}>{(x, i) => <PluginRow x={x()} first={i() === 0} open={p.open} />}</Each>
        </Card>
      </View>
    </View>
  );
}

/** Changing where a server is: what it will cost is said as it is typed, before 存下. */
export function AConnection() {
  const url = signal("https://mcp.example.com/tracker-v2");
  const moved = () => url() !== "https://mcp.example.com/tracker";
  return (
    <View class="flex-1" style={{ backgroundColor: token("background"), padding: 32 }}>
      <View style={{ width: "100%", maxWidth: 760 }}>
        <Card>
          <CardHead title="tracker 的连接" />
          <Field label="命令或网址" hint="它的说明里给的那条；给的是一段 JSON 也可以直接贴进来">
            <TextField grow placeholder="https://…" label="命令或网址" value={url()} onChange={(v) => url.set(v)} />
          </Field>
          <If when={moved()}>
            <View class="flex-row items-start gap-2" style={{ padding: 12, borderRadius: token("radius-row"), backgroundColor: token("muted") }}>
              <View style={{ paddingTop: 3 }}>
                <Glyph status="waiting" size={10} />
              </View>
              <View class="flex-1 gap-1">
                <Text style={{ ...type.body, color: token("foreground") }}>换了地址，存着的值不会带过去</Text>
                <Meta>X-Key（平时，和「供应商年审」里单独给的）、X-Team 存下以后都要重新填，填上之前它不能用。登录也要重新登。</Meta>
              </View>
            </View>
          </If>
          <Field label="登录用的客户端" hint="这个服务器要先在它的网站上登记一个应用，回调地址填 http://127.0.0.1:4319/signed-in">
            <View class="flex-row flex-wrap items-center gap-2">
              <TextField width={240} placeholder="客户端 ID" label="客户端 ID" value="" onChange={() => undefined} />
              <TextField width={240} secret placeholder="客户端密钥" label="客户端密钥" value="" onChange={() => undefined} />
            </View>
          </Field>
          <View class="flex-row items-center gap-3">
            <Button kind="primary" label={moved() ? "换地址，值重新填" : "存下"} />
            <Button label="取消" />
          </View>
        </Card>
      </View>
    </View>
  );
}
