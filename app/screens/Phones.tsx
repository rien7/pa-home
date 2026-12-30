// 手机提醒: a phone that rings while no app is open. The daemon tells a hub
// how many things wait, and that sends the number to a topic at an ntfy server;
// the phone's ntfy listens there. The topic is made here, and is shown again
// for as long as it is there: a new phone has to come to it too.
import { Clipboard, signal, Text, token, View } from "nsh";

import { ActRow, Button, Card, CardHead, Field, num, phone, QrCode, Segmented, TextField, type } from "../components";
import type { PushTargetView, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { newTopic, NTFY, type Phone, serverOf, subscribeLink, topicOf } from "../data/phone";
import { dayWord, hm, PHONE_TEXT, phonesSilent, phoneWord, refusalWord } from "../data/words";
import { HeldBar, heldChange } from "./hold";
import { Failed, Quiet } from "./parts";

const PHONES: Phone[] = ["android", "iphone"];

export function Phones(props: { desk: Desk; s: Snapshot; onHosts?: () => void; /** What is open at first (a design frame). */ open?: { form?: true; shown?: number; phone?: Phone } }) {
  const held = heldChange();
  const editing = signal(props.open?.form ?? false);
  const server = signal(NTFY);
  const wrong = signal<{ field: boolean; text: string } | null>(null);
  /** The one whose code is shown, by its address: that is known before it has a number. */
  const shown = signal<string | null>(props.s.pushTargets.find((t) => t.id === props.open?.shown)?.address ?? null);
  const all = () => props.s.pushTargets;
  const may = () => props.s.relay?.by === "hub";
  const edit = () => {
    server.set(NTFY);
    wrong.set(null);
    shown.set(null);
    editing.set(true);
  };
  const add = async () => {
    wrong.set(null);
    const address = `${serverOf(server())}/${newTopic()}`;
    const r = await props.desk.command({ kind: "push_target_add", address, text: PHONE_TEXT });
    if (!r.ok) return wrong.set(r.field === "address" ? { field: true, text: "要一个 https:// 开头的地址，后面不带别的路径" } : { field: false, text: `没加上：${refusalWord(r)}` });
    editing.set(false);
    // As the daemon keeps it: a host's letters are small.
    const { topic } = topicOf(address);
    shown.set(all().find((t) => topicOf(t.address).topic === topic)?.address ?? null);
  };
  const remove = (t: PushTargetView) => {
    const { desk } = props;
    const what = phoneWord(t);
    held.start(`移除「${what}」`, async () => {
      const r = await desk.command({ kind: "push_target_remove", id: t.id });
      return r.ok ? "移除了，不会再往那里发。手机上的 ntfy 里还留着这个订阅，可以删掉" : { failed: `没移除：${refusalWord(r)}` };
    });
  };
  const from = (t: PushTargetView) => {
    const d = props.s.devices.find((x) => x.id === t.device);
    return `${dayWord(t.at, props.s.now)} ${hm(t.at)} 加的${d ? ` · 从${d.name === "?" ? "没说名字的设备" : `「${d.name}」`}加的，收回它时一起移除` : ""}`;
  };
  return (
    <Card gap={12}>
      <CardHead title="手机提醒" count={all().length || ""} />
      <HeldBar held={held} />
      <If when={all().length || props.s.pushRefused ? phonesSilent(props.s) : null}>{(why) => <Text style={{ ...type.caption, color: token("foreground-secondary") }} accessibilityLiveRegion="polite">{why()}</Text>}</If>
      <If when={all().length} else={<If when={may()}><Quiet text="应用没开着时，有事等你就让手机响一下。手机上用 ntfy 收，它只知道有几件事在等你，不知道是什么事" /></If>}>
        <View>
          <Each of={all()} key={(t) => t.id}>
            {(t, i) => (
              <View>
                <ActRow
                  title={phoneWord(t())}
                  first={i() === 0}
                  gap={16}
                  acts={[
                    { label: shown() === t().address ? "收起" : "怎么订阅", name: `${shown() === t().address ? "收起" : "怎么订阅"} ${phoneWord(t())}`, onPress: () => shown.set(shown() === t().address ? null : t().address) },
                    { label: "移除", name: `移除 ${phoneWord(t())}`, tone: phone() ? "danger" : "plain", onPress: () => remove(t()) },
                  ]}
                >
                  <View class="flex-1" style={{ minWidth: 0 }}>
                    <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{phoneWord(t())}</Text>
                    <Text style={{ ...type.caption, color: token("muted-foreground") }}>{from(t())}</Text>
                  </View>
                </ActRow>
                <If when={shown() === t().address}>
                  <Subscribe address={t().address} phone={props.open?.phone} />
                </If>
              </View>
            )}
          </Each>
        </View>
      </If>
      <If
        when={may()}
        else={
          <View class="gap-3">
            <Quiet text="要先接上 pa-hub，才能让手机响。在「电脑」那一页的「中继」里填它的地址和给这台的令牌" />
            <If when={props.onHosts}>
              <View class="flex-row">
                <Button label="去接 pa-hub" onPress={() => props.onHosts!()} />
              </View>
            </If>
          </View>
        }
      >
        <If when={editing()} else={<View class="flex-row"><Button label="加一个手机提醒" onPress={edit} /></View>}>
          <View class="gap-5" style={{ paddingTop: 16, borderTopWidth: 1, borderColor: token("border") }}>
            <Field label="ntfy 服务器" error={wrong()?.field ? wrong()!.text : null} hint="ntfy.sh 是别人开的，看得到主题、这句提醒和时间。自己架一个更稳妥，见项目里的 docs/hub.md">
              <TextField label="ntfy 服务器" placeholder={NTFY} width={320} value={server()} onChange={(v) => server.set(v)} onSubmit={() => void add()} />
            </Field>
            <Failed text={wrong() && !wrong()!.field ? wrong()!.text : null} />
            <View class="flex-row items-center gap-3">
              <Button kind="primary" label="加上" onPress={() => void add()} />
              <Button kind="quiet" label="取消" onPress={() => editing.set(false)} />
            </View>
          </View>
        </If>
      </If>
    </Card>
  );
}

/** How a phone comes to the topic. */
function Subscribe(props: { address: string; phone?: Phone }) {
  const phone = signal<Phone>(props.phone ?? "android");
  const copied = signal(false);
  const of = () => topicOf(props.address);
  const copy = () => void Clipboard.writeText(of().topic).then((w) => copied.set(w !== "failed"), () => undefined);
  const steps = () =>
    phone() === "android"
      ? "先在手机上装好 ntfy，再用相机扫。它会打开 ntfy，直接订阅上"
      : `先在手机上装好 ntfy。iPhone 上的 ntfy 不能扫码订阅，要填主题名：用相机扫开这个主题的网页，从网址末尾拷贝它，再到 ntfy 里添加订阅${of().server === NTFY ? "" : `，服务器填 ${of().server}`}`;
  return (
    <View class="gap-3" style={{ paddingTop: 4, paddingBottom: 20 }}>
      <View class="flex-row">
        <Segmented items={["Android", "iPhone"]} on={PHONES.indexOf(phone())} onChange={(i) => phone.set(PHONES[i]!)} />
      </View>
      <Text style={{ ...type.body, color: token("foreground") }} accessibilityLiveRegion="polite">{steps()}</Text>
      <QrCode text={subscribeLink(props.address, phone())} label="订阅这个主题的二维码" />
      <View selectable>
        <Text style={{ ...type.caption, ...num, color: token("foreground") }}>{props.address}</Text>
      </View>
      <View class="flex-row">
        <Button small label={copied() ? "拷贝好了" : "拷贝主题名"} onPress={copy} />
      </View>
      <Text style={{ ...type.caption, color: token("foreground-secondary") }}>主题名就是钥匙：知道它的人看得到有几件事在等你，也能冒充它发提醒。别发给别人</Text>
    </View>
  );
}
