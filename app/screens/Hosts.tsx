// 电脑 (a page of 设置): the daemons this app follows, and the other devices
// that may follow the one on this machine. A device gets in with a code that
// is read off one screen and typed on the other, once.
import { signal, Scroll, Text, token, View } from "nsh";

import { Button, Card, CardHead, Field, Glyph, num, PageHead, padX, Row, type Status, TextField, TextLink, type } from "../components";
import type { DeviceView, Snapshot } from "../../protocol/src/index.ts";
import type { Desk, Link } from "../data/desk";
import type { HostState, Hosts, NotAdded } from "../data/hosts";
import { dayWord, farWord, hm, linkWord, refusalWord } from "../data/words";
import { HeldBar, heldChange } from "./hold";
import { Failed, Quiet } from "./parts";

const linkStatus: Record<Link, Status> = { live: "done", connecting: "planned", down: "held", refused: "failed", daemon_old: "failed", app_old: "failed" };

export function HostsPage(props: { hosts: Hosts; onBack: () => void }) {
  const here = () => props.hosts.all()[0]!;
  return (
    <Scroll class="flex-1" contentClass="gap-6 pt-8 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
      <PageHead title="电脑" sub="几台电脑上的 agent，放在一个应用里看">
        <Button label="回设置" onPress={props.onBack} />
      </PageHead>
      <View class="gap-4" style={{ width: "100%", maxWidth: 760 }}>
        <Followed hosts={props.hosts} />
        <If when={here().desk.snapshot()}>{(s) => <LetIn desk={here().desk} s={s()} />}</If>
      </View>
    </Scroll>
  );
}

const notAdded: Record<NotAdded, { field: "at" | "code"; text: string }> = {
  far: { field: "at", text: "要写这台电脑上的端口，比如 4320。daemon 不对外开口，得先用通道把它接过来" },
  known: { field: "at", text: "这个地址已经连着了。通道要用一个没用过的端口" },
  unreachable: { field: "at", text: "那里没有 daemon 应答。看看通道是不是还开着，那边的 daemon 在不在运行" },
  old: { field: "at", text: "那边的 daemon 太旧，还不认码。先升级它" },
  invalid: { field: "code", text: "码不对，再看一眼那边的屏幕" },
  expired: { field: "code", text: "这个码过期了，或者用过了。在那边再要一个" },
};

function Followed(props: { hosts: Hosts }) {
  const held = heldChange();
  const adding = signal(false);
  const others = () => props.hosts.all().filter((h) => h.key);
  const remove = (h: HostState) =>
    held.start(`不再看「${h.name}」`, async () => {
      props.hosts.remove(h.key);
      return `不看「${h.name}」了。那边的 agent 照常运行；要彻底关上，在那台的「电脑」页里收回`;
    });
  return (
    <Card pad={20} gap={12}>
      <CardHead title="这个应用看着的" count={props.hosts.all().length} />
      <HeldBar held={held} />
      <View>
        <Each of={props.hosts.all()} key={(h) => h.key}>
          {(h, i) => <Followee first={i() === 0} h={h()} onName={(n) => props.hosts.rename(h().key, n)} onRemove={() => remove(h())} />}
        </Each>
      </View>
      <If when={adding()} else={<View class="flex-row"><Button label={others().length ? "再加一台" : "加一台电脑"} onPress={() => adding.set(true)} /></View>}>
        <AddHost hosts={props.hosts} onDone={() => adding.set(false)} />
      </If>
    </Card>
  );
}

function Followee(props: { h: HostState; first: boolean; onName: (name: string) => void; onRemove: () => void }) {
  const name = signal<string | null>(null);
  const link = () => props.h.desk.link();
  const agents = () => props.h.desk.snapshot()?.agents.length;
  const said = () => (props.h.key || link() === "live" ? farWord[link()] : linkWord(link(), props.h.desk.protocol()).title);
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
        <Text style={{ ...type.caption, color: token("muted-foreground") }}>{[said(), agents() !== undefined ? `${agents()} 个 agent` : "", props.h.desk.url()].filter(Boolean).join(" · ")}</Text>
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

function AddHost(props: { hosts: Hosts; onDone: () => void }) {
  const name = signal("");
  const at = signal("4320");
  const code = signal("");
  const device = signal("");
  const wrong = signal<NotAdded | null>(null);
  const busy = signal(false);
  const said = (f: "at" | "code") => (wrong() && notAdded[wrong()!].field === f ? notAdded[wrong()!].text : null);
  const add = async () => {
    if (busy()) return;
    wrong.set(null);
    busy.set(true);
    const r = await props.hosts.add({ name: name(), at: at(), code: code(), device: device() });
    busy.set(false);
    if (r.ok) props.onDone();
    else wrong.set(r.why);
  };
  return (
    <View class="gap-5" style={{ paddingTop: 16, borderTopWidth: 1, borderColor: token("border") }}>
      <Field label="1. 在这台电脑的终端里开一条通道" hint="daemon 只听它自己那台电脑，不对外开口，所以要用 SSH 接过来。看着它的时候，这条命令要一直开着">
        <View selectable style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: token("radius-row"), backgroundColor: token("muted") }}>
          <Text style={{ ...type.caption, ...num, color: token("foreground") }}>{command("4319")}</Text>
        </View>
      </Field>
      <Field label="2. 通道在这台电脑上的端口" hint="上面命令里 -L 后面的第一个数" error={said("at")}>
        <TextField label="通道在这台电脑上的端口" placeholder="4320" width={120} value={at()} onChange={(v) => at.set(v)} />
      </Field>
      <Field label="3. 那台电脑给的码" hint="在那边的应用里：设置 → 电脑 → 给一个码。没有应用就在那边的终端里运行 pa-homed pair" error={said("code")}>
        <TextField label="那台电脑给的码" placeholder="ABCD-2345" width={160} value={code()} onChange={(v) => code.set(v)} onSubmit={() => void add()} />
      </Field>
      <View class="flex-row flex-wrap gap-5">
        <Field label="叫它什么">
          <TextField label="叫它什么" placeholder="家里的 Mac" width={200} value={name()} onChange={(v) => name.set(v)} />
        </Field>
        <Field label="它叫这台什么">
          <TextField label="它叫这台什么" placeholder="公司笔记本" width={200} value={device()} onChange={(v) => device.set(v)} />
        </Field>
      </View>
      <View class="flex-row items-center gap-3">
        <Button kind="primary" label={busy() ? "正在连" : "连上它"} onPress={() => void add()} />
        <Button kind="quiet" label="取消" onPress={props.onDone} />
      </View>
    </View>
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
  const remove = (d: DeviceView) =>
    held.start(`不让「${d.name}」再连`, async () => {
      const r = await props.desk.command({ kind: "device_remove", id: d.id });
      return r.ok ? `「${d.name}」已经连不上了` : `没收回：${refusalWord(r)}`;
    });
  const left = () => Math.max(1, Math.ceil(((props.s.pairing?.expiresAt ?? 0) - props.s.now) / 60_000));
  const name = (d: DeviceView) => (d.name === "?" ? "没说名字的设备" : d.name);
  return (
    <Card pad={20} gap={12}>
      <CardHead title="能连到这台的" count={props.s.devices.length || ""} />
      <HeldBar held={held} />
      <If when={props.s.devices.length} else={<Quiet text="没有别的设备。只有这台电脑上的应用连得上它" />}>
        <View>
          <Each of={props.s.devices} key={(d) => d.id}>
            {(d, i) => (
              <Row first={i() === 0}>
                <View class="flex-1" style={{ minWidth: 0 }}>
                  <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{name(d())}</Text>
                  <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`${dayWord(d().at, props.s.now)}加的 · ${d().lastAt ? `上次来是${dayWord(d().lastAt!, props.s.now)} ${hm(d().lastAt!)}` : "还没来过"}`}</Text>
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
