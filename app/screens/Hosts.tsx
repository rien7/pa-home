// 电脑 (a page of 设置): the daemons this app follows, and the other devices
// that may follow the one on this machine. A device gets in with a code that
// is read off one screen and typed on the other, once; where the daemon is at
// a relay, the code comes in a line with where to go.
import { Clipboard, safeArea, signal, type Signal, Scroll, Text, token, View } from "nsh";

import { Button, Card, CardHead, Field, Glyph, num, PageHead, padX, Row, Segmented, type Status, TextField, TextLink, type } from "../components";
import { lineOf } from "../../sealed/src/index.ts";
import type { DeviceView, RelayView, Snapshot } from "../../protocol/src/index.ts";
import type { Desk, Link } from "../data/desk";
import type { HostState, Hosts, NotAdded } from "../data/hosts";
import { dayWord, farWord, hm, linkWord, refusalWord, relayWord, troubleWord } from "../data/words";
import { HeldBar, heldChange } from "./hold";
import { Failed, Quiet } from "./parts";

const linkStatus: Record<Link, Status> = { live: "done", connecting: "planned", down: "held", refused: "failed", daemon_old: "failed", app_old: "failed" };

/** `back`: what the way back says, when it is not to 设置. */
export function HostsPage(props: { hosts: Hosts; onBack: () => void; back?: string }) {
  /** None on a phone: it runs no daemon, so nobody comes to it. */
  const here = () => props.hosts.all().find((h) => !h.key);
  return (
    <Scroll class="flex-1" contentClass="gap-6 pt-8 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
      <PageHead title="电脑" sub="几台电脑上的 agent，放在一个应用里看">
        <Button label={props.back ?? "回设置"} onPress={props.onBack} />
      </PageHead>
      <View class="gap-4" style={{ width: "100%", maxWidth: 760 }}>
        <Followed hosts={props.hosts} />
        <If when={here()?.desk.snapshot()}>
          {(s) => (
            <>
              <LetIn desk={here()!.desk} s={s()} />
              <AtRelay desk={here()!.desk} s={s()} />
            </>
          )}
        </If>
      </View>
    </Scroll>
  );
}

const notAdded: Record<NotAdded, { field: "at" | "code" | "line"; text: string }> = {
  far: { field: "at", text: "要写这台电脑上的端口，比如 4320。daemon 不对外开口，得先用通道把它接过来" },
  known: { field: "at", text: "这个地址已经连着了。通道要用一个没用过的端口" },
  unreachable: { field: "at", text: "那里没有 daemon 应答。看看通道是不是还开着，那边的 daemon 在不在运行" },
  old: { field: "at", text: "那边的 daemon 太旧，还不认码。先升级它" },
  invalid: { field: "code", text: "码不对，再看一眼那边的屏幕" },
  expired: { field: "code", text: "这个码过期了，或者用过了。在那边再要一个" },
  line: { field: "line", text: "这不是完整的一行。它以 wss:// 开头，中间有个 #，末尾是码" },
  relay: { field: "line", text: "连不上这一行里写的中继。看看它开着没有，这里上不上得了网" },
  away: { field: "line", text: "中继连上了，那台不在。看看那边的 daemon 开着没有，它的「中继」是不是连着" },
};

function Followed(props: { hosts: Hosts }) {
  const held = heldChange();
  const adding = signal(false);
  const others = () => props.hosts.all().filter((h) => h.key);
  const remove = ({ key, name }: HostState) => {
    const { hosts } = props;
    held.start(`不再看「${name}」`, async () => {
      hosts.remove(key);
      return `不看「${name}」了。那边的 agent 照常运行；要彻底关上，在那台的「电脑」页里收回`;
    });
  };
  return (
    <Card gap={12}>
      <CardHead title="这个应用看着的" count={props.hosts.all().length} />
      <HeldBar held={held} />
      <View>
        <Each of={props.hosts.all()} key={(h) => h.key}>
          {(h, i) => <Followee first={i() === 0} h={h()} onName={(n) => props.hosts.rename(h().key, n)} onRemove={() => remove(h())} />}
        </Each>
      </View>
      <If when={adding()} else={<View class="flex-row"><Button label={others().length ? "再加一台" : "加一台电脑"} onPress={() => adding.set(true)} /></View>}>
        <AddHost hosts={props.hosts} relayed={!!props.hosts.all()[0]?.desk.snapshot()?.relay} alone={!props.hosts.all().some((h) => !h.key)} onDone={() => adding.set(false)} />
      </If>
    </Card>
  );
}

function Followee(props: { h: HostState; first: boolean; onName: (name: string) => void; onRemove: () => void }) {
  const name = signal<string | null>(null);
  const link = () => props.h.desk.link();
  const agents = () => props.h.desk.snapshot()?.agents.length;
  const gone = () => (link() === "down" && props.h.relay ? props.h.desk.trouble?.() : null);
  const said = () => (gone() ? troubleWord[gone()!] : props.h.key || link() === "live" ? farWord[link()] : linkWord(link(), props.h.desk.protocol()).title);
  const save = () => {
    props.onName(name() ?? "");
    name.set(null);
  };
  return (
    <Row first={props.first} top>
      <View style={{ paddingTop: 4 }}>
        <Glyph status={linkStatus[link()]} size={10} />
      </View>
      <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
        <If when={name() !== null} else={<Text style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{props.h.name}</Text>}>
          <View class="flex-row flex-wrap items-center gap-2">
            <TextField label="这台叫什么" placeholder="家里的 Mac" width={200} value={name() ?? ""} onChange={(v) => name.set(v)} onSubmit={save} />
            <Button small label="存下" onPress={save} />
          </View>
        </If>
        <Text style={{ ...type.caption, color: token("muted-foreground") }}>{[said(), agents() !== undefined ? `${agents()} 个 agent` : "", props.h.relay ? `经中继 ${props.h.relay}` : props.h.desk.url()].filter(Boolean).join(" · ")}</Text>
      </View>
      <If when={props.h.key && name() === null}>
        <View class="flex-row gap-4">
          <TextLink label="改名" onPress={() => name.set(props.h.name)} />
          <TextLink label="移除" onPress={props.onRemove} />
        </View>
      </If>
    </Row>
  );
}

const command = (port: string) => `ssh -N -L 4320:127.0.0.1:${port} 你的账号@那台电脑`;

/** A phone's first screen: it runs no daemon, so there is nothing to see before it follows a computer, which it reaches through a relay. */
export function FirstHost(props: { hosts: Hosts }) {
  return (
    <Scroll class="flex-1" contentClass="gap-6" contentStyle={{ paddingHorizontal: padX(), paddingTop: safeArea().top + 32, paddingBottom: safeArea().bottom + 40 }}>
      <PageHead title="连上你的电脑" sub="agent 跑在电脑上的 daemon 里，这里看着它们、回它们的话。那台电脑要接着中继" />
      <View style={{ width: "100%", maxWidth: 640 }}>
        <Card gap={12}>
          <AddHost hosts={props.hosts} relayed alone first onDone={() => {}} />
        </Card>
      </View>
    </Scroll>
  );
}

/** `relayed`: this machine is at a relay itself, so the owner has one. `alone`: nothing here runs a daemon (a phone), so a tunnel to this machine leads nowhere: only a relay. `first`: the first there is, with nothing to go back to. */
export function AddHost(props: { hosts: Hosts; relayed: boolean; alone?: boolean; first?: boolean; onDone: () => void }) {
  const way = signal(props.relayed || props.alone ? 1 : 0);
  const line = signal("");
  const name = signal("");
  const at = signal("4320");
  const code = signal("");
  const device = signal("");
  const wrong = signal<NotAdded | null>(null);
  const busy = signal(false);
  /** With a relay there is one field for all of it. */
  const said = (f: "at" | "code" | "line") => (wrong() && (f === "line" || notAdded[wrong()!].field === f) ? (f === "line" && wrong() === "known" ? "这台已经连着了" : notAdded[wrong()!].text) : null);
  const add = async () => {
    if (busy()) return;
    wrong.set(null);
    busy.set(true);
    const r = await (way() ? props.hosts.addByLine({ name: name(), line: line(), device: device() }) : props.hosts.add({ name: name(), at: at(), code: code(), device: device() }));
    busy.set(false);
    if (r.ok) props.onDone();
    else wrong.set(r.why);
  };
  return (
    <View class="gap-5" style={props.first ? {} : { paddingTop: 16, borderTopWidth: 1, borderColor: token("border") }}>
      <If when={!props.alone}>
        <View class="flex-row">
          <Segmented items={["用 SSH 通道", "经中继"]} on={way()} onChange={(i) => (way.set(i), wrong.set(null))} />
        </View>
      </If>
      <If when={way()} else={<ByTunnel at={at} code={code} said={said} onSubmit={() => void add()} />}>
        <Field label="那台电脑给的一行" hint="在那边的应用里：设置 → 电脑 → 给一个码，把以 wss:// 开头的一整行复制过来。没有应用就在那边的终端里运行 pa-homed pair" error={said("line")}>
          <TextField label="那台电脑给的一行" placeholder="wss://…/#…" width={560} value={line()} onChange={(v) => line.set(v)} onSubmit={() => void add()} />
        </Field>
      </If>
      <View class="flex-row flex-wrap gap-5">
        <Field label="叫它什么">
          <TextField label="叫它什么" placeholder="家里的 Mac" width={200} value={name()} onChange={(v) => name.set(v)} />
        </Field>
        <Field label={props.alone ? "它叫这台手机什么" : "它叫这台什么"}>
          <TextField label={props.alone ? "它叫这台手机什么" : "它叫这台什么"} placeholder={props.alone ? "我的手机" : "公司笔记本"} width={200} value={device()} onChange={(v) => device.set(v)} />
        </Field>
      </View>
      <View class="flex-row items-center gap-3">
        <Button kind="primary" label={busy() ? "正在连" : "连上它"} onPress={() => void add()} />
        <If when={!props.first}>
          <Button kind="quiet" label="取消" onPress={props.onDone} />
        </If>
      </View>
    </View>
  );
}

function ByTunnel(props: { at: Signal<string>; code: Signal<string>; said: (f: "at" | "code") => string | null; onSubmit: () => void }) {
  return (
    <>
      <Field label="1. 在这台电脑的终端里开一条通道" hint="daemon 只听它自己那台电脑，不对外开口，所以要用 SSH 接过来。看着它的时候，这条命令要一直开着">
        <View selectable style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: token("radius-row"), backgroundColor: token("muted") }}>
          <Text style={{ ...type.caption, ...num, color: token("foreground") }}>{command("4319")}</Text>
        </View>
      </Field>
      <Field label="2. 通道在这台电脑上的端口" hint="上面命令里 -L 后面的第一个数" error={props.said("at")}>
        <TextField label="通道在这台电脑上的端口" placeholder="4320" width={120} value={props.at()} onChange={(v) => props.at.set(v)} />
      </Field>
      <Field label="3. 那台电脑给的码" hint="在那边的应用里：设置 → 电脑 → 给一个码。没有应用就在那边的终端里运行 pa-homed pair" error={props.said("code")}>
        <TextField label="那台电脑给的码" placeholder="ABCD-2345" width={160} value={props.code()} onChange={(v) => props.code.set(v)} onSubmit={props.onSubmit} />
      </Field>
    </>
  );
}

/** Codes and the devices they let in, of this machine's daemon. */
function LetIn(props: { desk: Desk; s: Snapshot }) {
  const held = heldChange();
  const failed = signal<string | null>(null);
  const send = async (kind: "pair_begin" | "pair_cancel") => {
    const r = await props.desk.command({ kind });
    failed.set(r.ok ? null : `没成：${refusalWord(r)}`);
  };
  const remove = (d: DeviceView) => {
    const { desk } = props;
    held.start(`不让「${d.name}」再连`, async () => {
      const r = await desk.command({ kind: "device_remove", id: d.id });
      return r.ok ? `「${d.name}」已经连不上了` : { failed: `没收回：${refusalWord(r)}` };
    });
  };
  const left = () => Math.max(1, Math.ceil(((props.s.pairing?.expiresAt ?? 0) - props.s.now) / 60_000));
  const name = (d: DeviceView) => (d.name === "?" ? "没说名字的设备" : d.name);
  return (
    <Card gap={12}>
      <CardHead title="能连到这台的" count={props.s.devices.length || ""} />
      <HeldBar held={held} />
      <If when={props.s.devices.length} else={<Quiet text="没有别的设备。只有这台电脑上的应用连得上它" />}>
        <View>
          <Each of={props.s.devices} key={(d) => d.id}>
            {(d, i) => (
              <Row first={i() === 0}>
                <View class="flex-1" style={{ minWidth: 0 }}>
                  <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{name(d())}</Text>
                  <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`${dayWord(d().at, props.s.now)}加的 · ${d().lastAt ? `上次来是${dayWord(d().lastAt!, props.s.now)} ${hm(d().lastAt!)}` : "还没来过"}${d().relay ? " · 经中继" : ""}`}</Text>
                </View>
                <TextLink label="收回" onPress={() => remove({ ...d(), name: name(d()) })} />
              </Row>
            )}
          </Each>
        </View>
      </If>
      <If when={props.s.pairing} else={<View class="flex-row"><Button label="给一个码" onPress={() => void send("pair_begin")} /></View>}>
        {(p) => (
          <View class="gap-2" style={{ padding: 16, borderRadius: token("radius-row"), backgroundColor: token("muted") }} accessibilityLiveRegion="polite">
            <View selectable>
              <Text style={{ ...type.display, ...num, color: token("foreground"), letterSpacing: 2 }}>{p().code}</Text>
            </View>
            <Text style={{ ...type.caption, color: token("foreground-secondary") }}>{`还能用 ${left()} 分钟，只能用一次。在另一台电脑的应用里：设置 → 电脑 → 加一台电脑。它连上以后，能做的和你在这里一样，所以只给自己的设备`}</Text>
            <If when={props.s.relay?.state === "open"}>
              <Line line={lineOf(props.s.relay!.url, props.s.relay!.key, p().code)} />
            </If>
            <View class="flex-row gap-4">
              <TextLink label="换一个" onPress={() => void send("pair_begin")} />
              <TextLink label="不用了" onPress={() => void send("pair_cancel")} />
            </View>
          </View>
        )}
      </If>
      <Failed text={failed()} />
    </Card>
  );
}

/** What another device pastes to come through the relay: where it is, who answers there, and the code. */
function Line(props: { line: string }) {
  const copied = signal(false);
  const copy = () => void Clipboard.writeText(props.line).then((w) => copied.set(w !== "failed"), () => undefined);
  return (
    <View class="gap-2" style={{ paddingTop: 12, marginTop: 4, borderTopWidth: 1, borderColor: token("border") }}>
      <Text style={{ ...type.caption, color: token("foreground-secondary") }}>不在一个网络里，就在那边选「经中继」，贴这一整行。码在里面，别发给别人</Text>
      <View selectable>
        <Text style={{ ...type.caption, ...num, color: token("foreground") }}>{props.line}</Text>
      </View>
      <View class="flex-row">
        <Button small label={copied() ? "复制了" : "复制这一行"} onPress={copy} />
      </View>
    </View>
  );
}

const relayStatus: Record<RelayView["state"], Status> = { open: "done", connecting: "planned", unreachable: "held", busy: "held", key: "failed", replaced: "failed", taken: "failed", hub_old: "failed", hub_new: "failed" };

/** The relay this machine's daemon is reached through, where the owner runs one. */
export function AtRelay(props: { desk: Desk; s: Snapshot; /** Its form is open, with this typed for a key. */ open?: string }) {
  const held = heldChange();
  const editing = signal(props.open !== undefined);
  const url = signal("");
  const key = signal(props.open ?? "");
  const hub = signal("");
  /** What is typed is a hub's token, not a relay's key. */
  const byHub = () => key().trim().startsWith("pac_");
  const wrong = signal<{ field: "url" | "key" | "hub" | null; text: string } | null>(null);
  const at = () => props.s.relay;
  const host = () => at()?.url.replace(/^wss?:\/\//, "") ?? "";
  const edit = () => {
    url.set(at()?.url ?? "");
    key.set("");
    hub.set(at()?.hub ?? "");
    wrong.set(null);
    editing.set(true);
  };
  const save = async () => {
    wrong.set(null);
    const r = await props.desk.command({ kind: "relay_set", url: url(), key: key(), ...(byHub() && hub().trim() ? { hub: hub() } : {}) });
    if (r.ok) return editing.set(false);
    const field = r.field === "url" || r.field === "key" || r.field === "hub" ? r.field : null;
    wrong.set({ field, text: field === "url" ? "要一个 wss:// 开头的地址" : field === "key" ? "至少 32 个字符，中间没有空格" : field === "hub" ? "要一个 https:// 开头的地址" : `没接上：${refusalWord(r)}` });
  };
  const off = () => {
    const { desk } = props;
    held.start(`不再用中继「${host()}」`, async () => {
      const r = await desk.command({ kind: "relay_off" });
      return r.ok ? "不用中继了，经它来的设备都断开了" : { failed: `没停下：${refusalWord(r)}` };
    });
  };
  const said = (f: "url" | "key" | "hub") => (wrong()?.field === f ? wrong()!.text : null);
  return (
    <Card gap={12}>
      <CardHead title="中继" />
      <HeldBar held={held} />
      <If
        when={at()}
        else={
          <If when={!editing()}>
            <Quiet text="没用中继。别的设备要经 SSH 通道才连得到这台。自己架一个中继，两边都去连它，就不用开通道；说的话两头加密，中继看不到" />
          </If>
        }
      >
        {(r) => (
          <Row first top>
            <View style={{ paddingTop: 4 }}>
              <Glyph status={relayStatus[r().state]} size={10} />
            </View>
            <View class="flex-1 gap-1" style={{ minWidth: 0 }} accessibilityLiveRegion="polite">
              <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{host()}</Text>
              <Text style={{ ...type.caption, color: token("muted-foreground") }}>{relayWord(r())}</Text>
            </View>
            <If when={!editing()}>
              <View class="flex-row gap-4">
                <TextLink label="换中继" onPress={edit} />
                <TextLink label="不用了" onPress={off} />
              </View>
            </If>
          </Row>
        )}
      </If>
      <If when={editing()} else={<If when={!at()}><View class="flex-row"><Button label="接上中继" onPress={edit} /></View></If>}>
        <View class="gap-5" style={{ paddingTop: 16, borderTopWidth: 1, borderColor: token("border") }}>
          <Field label="中继的地址" error={said("url")} hint="怎么架一个，见项目里的 docs/relay.md。换了地址，经原来那个连进来的设备要重新加">
            <TextField label="中继的地址" placeholder="wss://relay.example.com" width={320} value={url()} onChange={(v) => url.set(v)} />
          </Field>
          <Field label="钥匙或令牌" error={said("key")} hint="架中继时设的 RELAY_KEY；中继听 pa-hub 的，就填 pa-hub 给这台的令牌，pac_ 开头。只存在这台的 daemon 里">
            <TextField secret label="钥匙或令牌" placeholder="粘贴到这里" width={320} value={key()} onChange={(v) => key.set(v)} onSubmit={() => void save()} />
          </Field>
          <If when={byHub()}>
            <Field label="pa-hub 的地址" error={said("hub")} hint="和中继同一个域名就不用填">
              <TextField label="pa-hub 的地址" placeholder="https://hub.example.com" width={320} value={hub()} onChange={(v) => hub.set(v)} onSubmit={() => void save()} />
            </Field>
          </If>
          <Failed text={wrong() && !wrong()!.field ? wrong()!.text : null} />
          <View class="flex-row items-center gap-3">
            <Button kind="primary" label="接上" onPress={() => void save()} />
            <Button kind="quiet" label="取消" onPress={() => editing.set(false)} />
          </View>
        </View>
      </If>
    </Card>
  );
}
