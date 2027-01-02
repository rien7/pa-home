// 联系人: where an agent can be reached outside this app, who it knows there,
// and who wrote to it without being known. Your own chat in a messenger is the
// same conversation as the one here. Each agent has its own messengers and
// contacts, so with several agents the page repeats per agent.
import { Clipboard, openUrl, signal, Text, token, View } from "nsh";

import { Meta, Button, Card, CardHead, Choices, Face, Field, Glyph, ItemRow, itemScreens, Mark, Meter, Notice, num, Page, PageHead, QrCode, Row, TextField, Action, Actions, type } from "../components";
import type { AgentView, BridgeKind, BridgeView, Command, CommandResult, ContactSpec, ContactView, GroupView, IdentityView, LarkRegion, Snapshot, StrangerView } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { agentOf, bridgeLine, bridgeName, bridgeStatus, budgetWord, dayWord, deafBridges, deafWord, hm, loginWord, nameThen, outOfReach, refusalWord, unsentWord } from "../data/words";
import { ContactNote } from "./ContactNote";
import { type Held, HeldBar, heldChange } from "./hold";
import { Failed, inScope, Quiet, type Scope } from "./parts";

type Send = (c: Command, not: string) => Promise<boolean>;
type Form = { agent: string; /** Changing one: its name stays. */ was?: string; /** Someone who wrote in: filled in where they are shown. */ from?: string; name: string; description: string; kind: "person" | "agent"; telegram: string; /** Where else they are; the form leaves it alone. */ rest: IdentityView[] };

const bare = (id: string) => id.slice(id.indexOf(":") + 1);
const panel = () => ({ padding: 12, gap: 12, borderRadius: token("radius-row"), backgroundColor: token("muted") });

export function ContactsPage(props: { desk: Desk; scope: Scope; /** What is open at first (a design frame). */ open?: { bridge?: BridgeKind; form?: Form; note?: string } }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const agents = () => s().agents.filter((a) => inScope(props.scope, a.id));
  const strangers = () => s().strangers.filter((x) => inScope(props.scope, x.agent));
  const failed = signal<string | null>(null);
  const form = signal<Form | null>(props.open?.form ?? null);
  const held = heldChange();
  const send: Send = async (c, not) => {
    failed.set(null);
    const r = await props.desk.command(c);
    if (!r.ok) failed.set(`${not}：${refusalWord(r)}`);
    return r.ok;
  };
  const hold = (what: string, c: Command, done: string, not: string) => {
    const { desk } = props;
    held.start(what, async () => {
      const r = await desk.command(c);
      return r.ok ? done : { failed: `${not}：${refusalWord(r)}` };
    });
  };
  return (
    <Page>
      <PageHead title="联系人" sub="在别处也能找到 agent，那边和这里是同一段对话；它只和你加过的人说话" />
      <HeldBar held={held} />
      <Failed text={failed()} />
      <View class="gap-6" style={{ width: "100%", maxWidth: 760 }}>
        <If when={strangers().length}>
          <Card gap={0}>
            <CardHead title="有人写过来" count={strangers().length} />
            <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: 4, paddingBottom: 4 }}>你没加过他们，所以 agent 没收到</Text>
            <Each of={strangers()} key={(x) => `${x.agent}/${x.id}`}>
              {(x, i) => (
                <StrangerRow
                  s={s()}
                  x={x()}
                  first={i() === 0}
                  many={agents().length > 1}
                  desk={props.desk}
                  form={form()?.from === x().id && form()?.agent === x().agent ? form() : null}
                  onForm={(f) => form.set(f)}
                  onAdd={() => form.set({ agent: x().agent, from: x().id, name: x().name ?? "", description: "", kind: "person", telegram: x().bridge === "telegram" ? bare(x().id) : "", rest: x().bridge === "telegram" ? [] : [{ bridge: x().bridge, id: x().id }] })}
                  onForget={() => void send({ kind: "stranger_forget", agent: x().agent, bridge: x().bridge, id: x().id }, "没去掉")}
                />
              )}
            </Each>
          </Card>
        </If>
        <Each of={agents()} key={(a) => a.id}>
          {(a) => (
            <View class="gap-4">
              <If when={agents().length > 1}>
                <View class="flex-row items-center gap-2">
                  <Face tone={a().tone} look={a().look} mood={a().up ? "idle" : "offline"} size={24} />
                  <Text style={{ ...type.read, fontWeight: "600", color: token("foreground") }}>{a().name}</Text>
                </View>
              </If>
              <Messengers s={s()} agent={a()} send={send} hold={hold} desk={props.desk} open={props.open?.bridge} />
              <People s={s()} agent={a()} desk={props.desk} form={form()?.agent === a().id && !form()?.from ? form() : null} onForm={(f) => form.set(f)} send={send} hold={hold} held={held} open={props.open?.note} />
              <Groups s={s()} agent={a()} send={send} hold={hold} />
            </View>
          )}
        </Each>
      </View>
    </Page>
  );
}

function StrangerRow(props: { s: Snapshot; x: StrangerView; first: boolean; many: boolean; desk: Desk; form: Form | null; onForm: (f: Form | null) => void; onAdd: () => void; onForget: () => void }) {
  const x = () => props.x;
  const where = () => [bridgeName[x().bridge], props.many ? `写给 ${agentOf(props.s, x().agent)?.name ?? x().agent}` : "", x().times > 1 ? `${x().times} 次` : "", `${dayWord(x().at, props.s.now)} ${hm(x().at)}`].filter(Boolean).join(" · ");
  const screens = itemScreens();
  const name = () => x().name ?? bare(x().id);
  return (
    <ItemRow
      title={name()}
      first={props.first}
      acts={props.form ? [] : [{ label: "加为联系人", tone: "strong", onPress: props.onAdd, stay: true }, { label: "不理", onPress: props.onForget }]}
      brief={() => (
        <>
          <Mark name={x().name ?? "?"} size={24} />
          <View class="flex-1" style={{ minWidth: 0 }}>
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{name()}</Text>
            <Meta one>{where()}</Meta>
          </View>
        </>
      )}
    >
      <Row first={props.first || !!screens} top>
        <Mark name={x().name ?? "?"} size={24} />
        <View class="flex-1 gap-2" style={{ minWidth: 0 }}>
          <View>
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{name()}</Text>
            <Meta>{where()}</Meta>
          </View>
          <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 3 }}>{x().text || "（没有文字）"}</Text>
          <If
            when={props.form}
            else={
              screens ? null : <View class="flex-row items-center gap-3">
                <Button small label="加为联系人" onPress={props.onAdd} />
                <Action label="不理" onPress={props.onForget} />
              </View>
            }
          >
            <ContactForm desk={props.desk} form={props.form!} onForm={props.onForm} />
          </If>
        </View>
      </Row>
    </ItemRow>
  );
}

/** Said on 现在 while a messenger is deaf: without it, silence there reads as nobody writing. */
export function BridgeNotice(props: { s: Snapshot; scope: Scope; onContacts?: () => void }) {
  const deaf = () => deafBridges(props.s, (a) => inScope(props.scope, a));
  return (
    <If when={deaf().length}>
      <View class="gap-2">
        <Each of={deaf()} key={(b) => `${b.agent}/${b.bridge}`}>
          {(b) => <Notice status={bridgeStatus(b())} text={deafWord(b(), props.s)} act={props.onContacts && { label: "看联系人", press: () => props.onContacts?.() }} />}
        </Each>
      </View>
    </If>
  );
}

type Hold = (what: string, c: Command, done: string, not: string) => void;

/** The messengers of one agent, each with what it takes to be reached there. */
function Messengers(props: { s: Snapshot; agent: AgentView; desk: Desk; send: Send; hold: Hold; open?: BridgeKind }) {
  const mine = () => props.s.bridges.filter((b) => b.agent === props.agent.id);
  const opened = signal<BridgeKind | null>(props.open ?? null);
  const screens = itemScreens();
  const row = (b: () => BridgeView, first: () => boolean) => {
    const connected = () => b().state !== "none";
    const act = (): { label: string; press: () => void } | null => {
      if (opened() === b().bridge && b().bridge !== "wechat") return null;
      if (b().bridge === "wechat" && b().login) return null;
      const begin = b().bridge === "wechat" ? () => void props.send({ kind: "wechat_login", agent: props.agent.id }, "没拿到二维码") : () => opened.set(b().bridge);
      if (!connected()) return { label: "接上", press: begin };
      if (b().state === "expired") return { label: { telegram: "换口令", wechat: "重新扫码", lark: "重新接" }[b().bridge], press: begin };
      if (outOfReach(b())) return { label: "马上重试", press: () => void props.send({ kind: "bridge_retry", agent: props.agent.id, bridge: b().bridge }, "没重试") };
      return null;
    };
    const name = () => bridgeName[b().bridge];
    const grant = () => (connected() ? b().setup : undefined);
    const cut = () => props.hold(`断开「${props.agent.name}」的 ${name()}`, { kind: "bridge_disconnect", agent: props.agent.id, bridge: b().bridge }, `断开了 ${name()}，${b().bridge === "lark" ? "应用的密钥" : "口令"}也忘掉了`, "没断开");
    return (
      <ItemRow
        title={name()}
        first={first()}
        acts={[
          act() && { label: act()!.label, tone: "strong", onPress: () => act()?.press(), stay: true },
          grant() ? { label: "开通权限", onPress: () => void openUrl(grant()!).catch(() => undefined), stay: true } : null,
          connected() && { label: "断开", tone: "danger", onPress: cut },
        ]}
        brief={() => (
          <>
            <View style={{ paddingTop: 4 }}>
              <Glyph status={bridgeStatus(b())} />
            </View>
            <View class="flex-1" style={{ minWidth: 0 }}>
              <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{name()}</Text>
              <Text style={{ ...type.caption, color: b().state === "expired" ? token("destructive") : token("muted-foreground"), numberOfLines: 2 }}>{bridgeLine(b(), props.s.now)}</Text>
            </View>
          </>
        )}
      >
        <Row first={first() || !!screens} top>
          <View style={{ paddingTop: 4 }}>
            <Glyph status={bridgeStatus(b())} />
          </View>
          <View class="flex-1 gap-3" style={{ minWidth: 0 }}>
            <View class="flex-row flex-wrap items-center gap-3">
              <View style={{ flexGrow: 1, flexBasis: 200, minWidth: 0 }} accessibilityLiveRegion="polite">
                <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{name()}</Text>
                <Text style={{ ...type.caption, color: b().state === "expired" ? token("destructive") : token("muted-foreground") }}>{bridgeLine(b(), props.s.now)}</Text>
                <If when={outOfReach(b()) && b().connection?.error}>
                  <View selectable>
                    <Text style={{ ...type.caption, ...num, color: token("foreground-secondary"), numberOfLines: 3 }}>{b().connection!.error}</Text>
                  </View>
                </If>
                <If when={b().unsent}>
                  <Text style={{ ...type.caption, color: token("wait") }}>{unsentWord(b())}</Text>
                  <If when={b().unsent!.said}>
                    <View selectable>
                      <Text style={{ ...type.caption, ...num, color: token("foreground-secondary"), numberOfLines: 4 }}>{b().unsent!.said}</Text>
                    </View>
                  </If>
                </If>
              </View>
              <If when={screens ? undefined : grant()}>{(url) => <Action go label="开通权限" onPress={() => void openUrl(url()).catch(() => undefined)} />}</If>
              <If when={!screens && connected()}>
                <Action label="断开" onPress={cut} />
              </If>
              <If when={screens ? null : act()}>{(a) => <Button small label={a().label} onPress={() => a().press()} />}</If>
            </View>
            <If when={b().bridge === "telegram" && opened() === "telegram"}>
              <TelegramForm desk={props.desk} agent={props.agent} onClose={() => opened.set(null)} />
            </If>
            <If when={b().bridge === "lark" && opened() === "lark"}>
              <LarkForm desk={props.desk} agent={props.agent} region={b().account?.region} onClose={() => opened.set(null)} />
            </If>
            <If when={b().state === "open" && opened() !== b().bridge ? b().link : undefined}>{(link) => (b().code ? <CodeStep link={link()} code={b().code!} setup={b().setup} /> : <LinkStep link={link()} />)}</If>
            <If when={b().bridge === "wechat" && b().login}>
              <WechatStep b={b()} send={props.send} />
            </If>
          </View>
        </Row>
      </ItemRow>
    );
  };
  return (
    <Card gap={0}>
      <CardHead icon="bridges" title="在哪能找到它" />
      <Each of={mine()} key={(b) => b.bridge}>
        {(b, i) => row(b, () => i() === 0)}
      </Each>
    </Card>
  );
}

/** The bot's token, from Telegram's own bot for making bots. */
function TelegramForm(props: { desk: Desk; agent: AgentView; onClose: () => void }) {
  const draft = signal("");
  const error = signal<string | null>(null);
  const busy = signal(false);
  const go = async () => {
    if (busy() || !draft().trim()) return;
    busy.set(true);
    const r = await props.desk.command({ kind: "telegram_connect", agent: props.agent.id, token: draft().trim() });
    busy.set(false);
    if (r.ok) {
      draft.set("");
      return props.onClose();
    }
    error.set(r.code === "taken" ? "另一个 agent 在用这个机器人，给它单独建一个" : r.code === "invalid" ? "Telegram 不认这个口令，检查一下有没有少粘" : refusalWord(r));
  };
  return (
    <View style={panel()}>
      <Text style={{ ...type.body, color: token("foreground") }}>{`给「${props.agent.name}」建一个机器人：在 Telegram 里找 @BotFather，发 /newbot，照它说的起好名字，它会给你一串口令。`}</Text>
      <Field label="口令" error={error()} hint="只存在它所在的电脑上，加了密">
        <View class="flex-row items-center gap-2">
          <TextField grow secret placeholder="粘贴口令" label="机器人的口令" value={draft()} onChange={(v) => (draft.set(v), error.set(null))} onSubmit={() => void go()} />
          <Button kind="primary" label={busy() ? "正在接" : "接上"} onPress={() => void go()} />
        </View>
      </Field>
      <View class="flex-row items-center gap-4">
        <Action go edge="start" label="打开 BotFather" onPress={() => void openUrl("https://t.me/BotFather").catch(() => undefined)} />
        <Action label="先不接" onPress={props.onClose} />
      </View>
    </View>
  );
}

/** A Feishu or Lark app of one's own, with its bot: its id and secret, from the developer console. */
function LarkForm(props: { desk: Desk; agent: AgentView; region?: LarkRegion | undefined; onClose: () => void }) {
  const id = signal("");
  const secret = signal("");
  const region = signal<LarkRegion>(props.region ?? "feishu");
  const error = signal<{ at: "app" | "secret" | "all"; text: string } | null>(null);
  const at = (x: string) => (error()?.at === x ? error()!.text : null);
  const busy = signal(false);
  const platform = () => (region() === "lark" ? "Lark" : "飞书");
  const go = async () => {
    if (busy()) return;
    if (!id().trim()) return error.set({ at: "app", text: "先粘上 App ID" });
    if (!secret().trim()) return error.set({ at: "secret", text: "先粘上 App Secret" });
    busy.set(true);
    const r = await props.desk.command({ kind: "lark_connect", agent: props.agent.id, appId: id().trim(), appSecret: secret().trim(), region: region() });
    busy.set(false);
    if (r.ok) {
      id.set("");
      secret.set("");
      return props.onClose();
    }
    if (r.code === "taken") return error.set({ at: "app", text: "另一个 agent 在用这个应用，给它单独建一个" });
    if (r.code === "invalid" && r.field === "app") return error.set({ at: "app", text: "App ID 是 cli_ 开头的那一串" });
    if (r.code === "invalid" && r.field === "bot") return error.set({ at: "all", text: "这个应用还没有机器人：在「添加应用能力」里加上机器人，发布一个版本再接" });
    if (r.code === "invalid") return error.set({ at: "secret", text: `${platform()}不认这对 ID 和密钥，检查一下有没有少粘，平台选对了没有` });
    error.set({ at: "all", text: refusalWord(r) });
  };
  const set = (to: () => void) => (to(), error.set(null));
  return (
    <View style={{ ...panel(), gap: 16 }}>
      <Text style={{ ...type.body, color: token("foreground") }}>{`给「${props.agent.name}」建一个应用：在${platform()}开放平台创建企业自建应用，加上机器人；事件和回调都选「长连接」，事件添加「接收消息」「撤回消息」，回调添加「卡片回传交互」；开通读取、发送、更新、撤回消息和表情回复的权限，发布一个版本。然后把凭证里的 App ID 和 App Secret 粘到这里。`}</Text>
      <Field label="在哪个平台">
        <Choices label="在哪个平台" items={[{ id: "feishu", label: "飞书" }, { id: "lark", label: "Lark" }]} value={region()} onChange={(v) => set(() => region.set(v as LarkRegion))} />
      </Field>
      <Field label="App ID" error={at("app")}>
        <TextField grow placeholder="cli_…" label="App ID" value={id()} onChange={(v) => set(() => id.set(v))} />
      </Field>
      <Field label="App Secret" error={at("secret")} hint="只存在它所在的电脑上，加了密">
        <View class="flex-row items-center gap-2">
          <TextField grow secret placeholder="粘贴 App Secret" label="App Secret" value={secret()} onChange={(v) => set(() => secret.set(v))} onSubmit={() => void go()} />
          <Button kind="primary" label={busy() ? "正在接" : "接上"} onPress={() => void go()} />
        </View>
      </Field>
      <If when={at("all")}>
        <Text style={{ ...type.caption, color: token("destructive") }} accessibilityLiveRegion="polite">
          {at("all")}
        </Text>
      </If>
      <View class="flex-row items-center gap-4">
        <Action go edge="start" label="打开开放平台" onPress={() => void openUrl(region() === "lark" ? "https://open.larksuite.com/app" : "https://open.feishu.cn/app").catch(() => undefined)} />
        <Action label="先不接" onPress={props.onClose} />
      </View>
    </View>
  );
}

/** The bot works and does not know its owner yet: they send it this, in a chat of their own with it. */
function CodeStep(props: { link: string; code: string; /** The console's page that turns on what the bot uses. */ setup?: string | undefined }) {
  const unopened = signal(false);
  const copied = signal(false);
  const open = () =>
    void openUrl(props.link)
      .then((o) => unopened.set(!o.opened))
      .catch(() => unopened.set(true));
  const copy = () => void Clipboard.writeText(props.code).then((w) => copied.set(w !== "failed"), () => undefined);
  return (
    <View style={panel()}>
      <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{props.setup ? "还差两步：开通权限，再让它知道哪个是你" : "还差一步：让它知道哪个是你"}</Text>
      <If when={props.setup}>
        {(url) => (
          <View class="gap-1">
            <Text style={{ ...type.body, color: token("foreground-secondary") }}>先在开放平台给应用开通它要用的权限、事件和回调，确认后发布一个版本。没开通的，它就收不到或回不了。</Text>
            <View class="flex-row">
              <Action edge="start" go label="一键开通" onPress={() => void openUrl(url()).catch(() => undefined)} />
            </View>
          </View>
        )}
      </If>
      <Text style={{ ...type.body, color: token("foreground-secondary") }}>{`${props.setup ? "然后" : ""}打开和机器人的单聊，把下面这串发给它。谁发这串，它就认谁是你；只能用一次，别发给别人。`}</Text>
      <View class="flex-row items-center gap-3">
        <View selectable>
          <Text style={{ ...type.read, ...num, color: token("foreground") }}>{props.code}</Text>
        </View>
        <Action label={copied() ? "拷贝好了" : "拷贝"} onPress={copy} />
      </View>
      <QrCode text={props.link} label="打开机器人的二维码" />
      <View class="flex-row items-center gap-3">
        <Button small kind="primary" label="在飞书里打开" onPress={open} />
        <If when={unopened()}>
          <Meta wrong>打不开，用手机扫上面的码</Meta>
        </If>
      </View>
    </View>
  );
}

/** The bot works and does not know its owner yet. */
function LinkStep(props: { link: string }) {
  const unopened = signal(false);
  const open = () =>
    void openUrl(props.link)
      .then((o) => unopened.set(!o.opened))
      .catch(() => unopened.set(true));
  return (
    <View style={panel()}>
      <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>还差一步：让它知道哪个是你</Text>
      <Text style={{ ...type.body, color: token("foreground-secondary") }}>用手机扫，或在这台电脑上打开，然后点「开始」。这个链接认定点它的人是你，只能用一次，别发给别人。</Text>
      <QrCode text={props.link} label="打开机器人的二维码" />
      <View class="flex-row items-center gap-3">
        <Button small kind="primary" label="在 Telegram 里打开" onPress={open} />
        <If when={unopened()}>
          <Meta wrong>打不开，用手机扫上面的码</Meta>
        </If>
      </View>
    </View>
  );
}

/** A sign-in to WeChat: the code to scan, the number the phone shows, how it ended. */
function WechatStep(props: { b: BridgeView; send: Send }) {
  const l = () => props.b.login!;
  const draft = signal("");
  const over = () => l().state === "expired" || l().state === "failed" || l().state === "cancelled";
  const enter = () => {
    const code = draft().trim();
    if (!code) return;
    draft.set("");
    void props.send({ kind: "wechat_code", agent: props.b.agent, code }, "没填上");
  };
  return (
    <View style={panel()}>
      <Text style={{ ...type.body, color: over() ? token("destructive") : token("foreground") }} accessibilityLiveRegion="polite">
        {loginWord(l())}
      </Text>
      <If when={l().state === "waiting" && !l().code}>
        <QrCode text={l().qr} label="用微信扫的二维码" />
      </If>
      <If when={!over() && l().code}>
        <View class="flex-row items-center gap-2">
          <TextField small width={120} placeholder="手机上的数字" label="手机上显示的数字" value={draft()} onChange={(v) => draft.set(v)} onSubmit={enter} />
          <Button small kind="primary" label="继续" onPress={enter} />
        </View>
      </If>
      <View class="flex-row items-center gap-3">
        <If when={over()}>
          <Button small kind="primary" label="换一个码" onPress={() => void props.send({ kind: "wechat_login", agent: props.b.agent }, "没拿到二维码")} />
        </If>
        <Action label="先不接" onPress={() => void props.send({ kind: "wechat_cancel", agent: props.b.agent }, "没停下")} />
      </View>
    </View>
  );
}

function People(props: { s: Snapshot; agent: AgentView; desk: Desk; form: Form | null; onForm: (f: Form | null) => void; send: Send; hold: Hold; held: Held; /** Whose note is open at first (a design frame). */ open?: string }) {
  const mine = () => props.s.contacts.filter((c) => c.agent === props.agent.id);
  const blank = (): Form => ({ agent: props.agent.id, name: "", description: "", kind: "person", telegram: "", rest: [] });
  const edit = (c: ContactView): Form => {
    const tg = c.identities.find((i) => i.bridge === "telegram");
    return { agent: c.agent, was: c.name, name: c.name, description: c.description, kind: c.kind, telegram: bare(tg?.id ?? ""), rest: c.identities.filter((i) => i !== tg) };
  };
  return (
    <Card gap={0}>
      <View class="flex-row items-center gap-3">
        <View class="flex-1">
          <CardHead icon="contacts" title="它认识的人" count={mine().length} />
        </View>
        <If when={!props.form}>
          <Action lead="plus" label="添加" onPress={() => props.onForm(blank())} />
        </If>
      </View>
      <If when={props.form && !props.form.was}>
        <View style={{ paddingTop: 12 }}>
          <ContactForm desk={props.desk} form={props.form!} onForm={props.onForm} />
        </View>
      </If>
      <If when={!mine().length && !props.form}>
        <Quiet text="除了你，还没有别人" />
      </If>
      <Each of={mine()} key={(c) => c.name}>
        {(c, i) => (
          <If
            when={props.form?.was === c().name}
            else={
              <ContactRow
                c={c()}
                s={props.s}
                desk={props.desk}
                held={props.held}
                open={props.open === c().name}
                first={i() === 0}
                onEdit={() => props.onForm(edit(c()))}
                onRemove={() => props.hold(`移除「${c().name}」和记下的关于对方的事`, { kind: "contact_remove", agent: c().agent, name: c().name }, `移除了「${c().name}」，以后收不到对方的消息；记下的关于对方的事也删了，在日志里能一起撤销`, `没移除「${c().name}」`)}
                onContinue={() => void props.send({ kind: "peer_continue", agent: c().agent, name: c().name }, "没能继续")}
              />
            }
          >
            <View style={{ paddingVertical: 10 }}>
              <ContactForm desk={props.desk} form={props.form!} onForm={props.onForm} />
            </View>
          </If>
        )}
      </Each>
    </Card>
  );
}

/** The groups it reads, and how it is with each: shown once there is one. */
function Groups(props: { s: Snapshot; agent: AgentView; send: Send; hold: Hold }) {
  const mine = () => props.s.groups.filter((g) => g.agent === props.agent.id);
  return (
    <If when={mine().length}>
      <Card gap={0}>
        <CardHead icon="streams" title="它在的群" count={mine().length} />
        <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: 4, paddingBottom: 4 }}>你拉它进的群、有人叫过它的群，它会读那里的每句话。你在群里叫它，由和你的这段对话来回，群里的人都看得到</Text>
        <Each of={mine()} key={(g) => g.stream}>
          {(g, i) => (
            <GroupRow
              g={g()}
              s={props.s}
              first={i() === 0}
              onMode={(mode) => void props.send({ kind: "group_mode", agent: g().agent, stream: g().stream, mode }, "没改成")}
              onStop={() => props.hold(`不再读「${groupName(g())}」`, { kind: "group_mode", agent: g().agent, stream: g().stream, mode: "off" }, `不再读「${groupName(g())}」了；你在那里叫它一声，它就又开始读`, `还在读「${groupName(g())}」`)}
            />
          )}
        </Each>
      </Card>
    </If>
  );
}

const groupName = (g: GroupView) => g.name ?? (g.topic ? "一个话题" : "一个群");

function GroupRow(props: { g: GroupView; s: Snapshot; first: boolean; onMode: (mode: GroupView["mode"]) => void; onStop: () => void }) {
  const g = () => props.g;
  const where = () => [bridgeName[g().bridge], g().topic ? "话题" : "", g().people.length ? g().people.join("、") : "还只有你", g().at === undefined ? "" : `${dayWord(g().at!, props.s.now)} ${hm(g().at!)}`].filter(Boolean).join(" · ");
  const screens = itemScreens();
  return (
    <ItemRow
      title={groupName(g())}
      first={props.first}
      acts={[{ label: "不再读", tone: "danger", onPress: props.onStop }]}
      brief={() => (
        <>
          <Mark name={groupName(g())} size={24} />
          <View class="flex-1" style={{ minWidth: 0 }}>
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{groupName(g())}</Text>
            <Meta one>{[where(), g().mode === "self" ? "自己看着回" : "被叫到才回"].join(" · ")}</Meta>
          </View>
        </>
      )}
    >
      <Row first={props.first || !!screens} top>
        <Mark name={groupName(g())} size={24} />
        <View class="flex-1 gap-2" style={{ minWidth: 0 }}>
          <View>
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{groupName(g())}</Text>
            <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 2 }}>{where()}</Text>
          </View>
          <Choices
            label={`在「${groupName(g())}」里怎么回`}
            items={[
              { id: "called", label: "被叫到才回" },
              { id: "self", label: "自己看着回", note: "每小时最多几次" },
            ]}
            value={g().mode}
            onChange={(id) => props.onMode(id as GroupView["mode"])}
          />
          <If when={!screens}>
            <View class="flex-row">
              <Action edge="start" label="不再读" onPress={props.onStop} />
            </View>
          </If>
        </View>
      </Row>
    </ItemRow>
  );
}

function ContactRow(props: { c: ContactView; s: Snapshot; desk: Desk; held: Held; /** Its note is open at first (a design frame). */ open?: boolean; first: boolean; onEdit: () => void; onRemove: () => void; onContinue: () => void }) {
  const c = () => props.c;
  const reading = signal(props.open ?? false);
  const ways = () => c().identities.map((i) => `${bridgeName[i.bridge]} ${bare(i.id)}`).join(" · ") || "还没有能找到对方的地方";
  const screens = itemScreens();
  const title = () => (c().kind === "agent" ? `${c().name} · 也是 agent` : c().name);
  return (
    <ItemRow
      title={c().name}
      first={props.first}
      acts={[{ label: "修改", onPress: props.onEdit }, { label: "移除", tone: "danger", onPress: props.onRemove }]}
      brief={() => (
        <>
          <Mark name={c().name} size={24} />
          <View class="flex-1" style={{ minWidth: 0 }}>
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{title()}</Text>
            <Text style={{ ...type.caption, color: c().budget?.parked ? token("wait") : token("muted-foreground"), numberOfLines: 1 }}>{c().budget?.parked ? budgetWord(c().budget!) : c().description || ways()}</Text>
          </View>
        </>
      )}
    >
      <Row first={props.first || !!screens} top>
        <Mark name={c().name} size={24} />
        <View class="flex-1 gap-2" style={{ minWidth: 0 }}>
          <View class="flex-row flex-wrap items-center gap-3">
            <View style={{ flexGrow: 1, flexBasis: 200, minWidth: 0 }}>
              <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{title()}</Text>
              <If when={c().description}>
                <Text style={{ ...type.body, color: token("foreground-secondary") }}>{c().description}</Text>
              </If>
              <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{ways()}</Text>
            </View>
            <If when={!screens}>
              <Actions>
                <Action label={reading() ? "收起记忆" : "记忆"} name={nameThen(c().name, reading() ? "收起记忆" : "的记忆")} onPress={() => reading.set(!reading())} />
                <Action label="修改" onPress={props.onEdit} />
                <Action label="移除" tone="danger" onPress={props.onRemove} />
              </Actions>
            </If>
          </View>
          {/* On a phone its screen is where it is read. */}
          <If when={reading() || screens}>
            <ContactNote c={c()} s={props.s} desk={props.desk} held={props.held} />
          </If>
          <If when={c().budget && c().budget!.turns > 0 ? c().budget : undefined}>
            {(b) => (
              <View class="flex-row flex-wrap items-center gap-3">
                <Meter value={Math.min(1, b().turns / b().limit)} width={96} tone={b().parked ? "wait" : "plain"} track label={budgetWord(b())} />
                <Text style={{ ...type.caption, color: b().parked ? token("wait") : token("muted-foreground") }}>{budgetWord(b())}</Text>
                <If when={b().parked}>
                  <Button small label="让它们继续" onPress={props.onContinue} />
                </If>
              </View>
            )}
          </If>
        </View>
      </Row>
    </ItemRow>
  );
}

/** Why another agent's bot was not found by its @username. */
function botRefusal(r: Extract<CommandResult, { ok: false }>): string {
  switch (r.code) {
    case "unsupported":
      return "先接上这个 agent 的 Telegram 机器人，才能按用户名找";
    case "not_found":
      return "Telegram 上没有这个用户名";
    case "invalid":
      return "这个用户名不是别人的 bot";
    default:
      return `没找到：${refusalWord(r)}`;
  }
}

function ContactForm(props: { desk: Desk; form: Form; onForm: (f: Form | null) => void }) {
  const f = () => props.form;
  const set = (more: Partial<Form>) => {
    error.set(null);
    props.onForm({ ...f(), ...more });
  };
  const error = signal<{ at: "name" | "telegram" | "all"; text: string } | null>(null);
  const at = (x: string) => (error()?.at === x ? error()!.text : null);
  const save = async () => {
    const name = f().name.trim();
    const id = f().telegram.trim();
    if (!name) return error.set({ at: "name", text: "要有个名字" });
    // Another agent's bot is found by its @username; a person, only by the number.
    const bot = f().kind === "agent" && /^@?[A-Za-z]\w{3,31}$/.test(id);
    if (id && !bot && !/^\d+$/.test(id)) return error.set({ at: "telegram", text: f().kind === "agent" ? "是一串数字，或者对方 bot 的 @用户名" : "是一串数字，不是 @用户名" });
    if (!f().was && props.desk.snapshot()?.contacts.some((c) => c.agent === f().agent && c.name === name)) return error.set({ at: "name", text: "已经有人叫这个名字了" });
    const contact: ContactSpec = { name, description: f().description.trim(), kind: f().kind, identities: [...(id ? [{ bridge: "telegram" as const, id: `telegram:${bot ? `@${id.replace(/^@/, "")}` : id}` }] : []), ...f().rest] };
    const r = await props.desk.command({ kind: "contact_save", agent: f().agent, contact });
    if (r.ok) return props.onForm(null);
    if (r.field === "bot") return error.set({ at: "telegram", text: botRefusal(r) });
    error.set({ at: "all", text: r.code === "invalid" ? "没存上：这个名字或 ID 已经是别人的了" : `没存上：${refusalWord(r)}` });
  };
  return (
    <View style={{ ...panel(), gap: 16 }}>
      <Field label="名字" error={at("name")} hint={f().was ? "名字是 agent 认人用的，改不了；要换就移除再加" : "agent 就这么叫对方"}>
        <If when={!f().was} else={<Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{f().name}</Text>}>
          <TextField grow placeholder="比如 房东" label="名字" value={f().name} onChange={(v) => set({ name: v })} />
        </If>
      </Field>
      <Field label="是谁、为什么事" hint="agent 靠这句决定什么时候找对方">
        <TextField grow placeholder="比如 房子的事，报修和交租" label="是谁、为什么事" value={f().description} onChange={(v) => set({ description: v })} />
      </Field>
      <Field label="对方是">
        <Choices label="对方是" items={[{ id: "person", label: "人" }, { id: "agent", label: "别人的 agent" }]} value={f().kind} onChange={(id) => set({ kind: id as Form["kind"] })} />
      </Field>
      <Field
        label="Telegram ID"
        error={at("telegram")}
        hint={f().kind === "agent" ? "对方 bot 的 @用户名，或一串数字。两边的 bot 都要在 @BotFather 打开 Bot-to-Bot Communication Mode" : "一串数字。不知道的话，让对方先给机器人发条消息，会出现在「有人写过来」里"}
      >
        <TextField width={200} placeholder="可以先空着" label="Telegram ID" value={f().telegram} onChange={(v) => set({ telegram: v })} />
      </Field>
      <If when={at("all")}>
        <Text style={{ ...type.caption, color: token("destructive") }} accessibilityLiveRegion="polite">
          {at("all")}
        </Text>
      </If>
      <View class="flex-row items-center gap-4">
        <Button kind="primary" label={f().was ? "存下" : "加上"} onPress={() => void save()} />
        <Button kind="secondary" label="取消" onPress={() => props.onForm(null)} />
      </View>
    </View>
  );
}
