// A newer app: the card in 设置, the line on 现在, and what stands where the
// daemon is newer than this app.
import { appInfo, openUrl, Text, token, View } from "nsh";

import { Button, Card, CardHead, Glyph, Meter, Notice, type Status, TextLink, type } from "../components";
import type { Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import type { Updates, UpdateState } from "../data/update";
import { hm, replacingSaid } from "../data/words";

const status: Record<UpdateState["at"], Status> = { unknown: "planned", looking: "planned", latest: "done", found: "waiting", getting: "live", got: "waiting", restarting: "live", onquit: "planned", failed: "failed" };
const failedWord = { look: "没查成", get: "没下载下来", put: "没换成，还是现在这个" } as const;

function line(s: UpdateState): string {
  switch (s.at) {
    case "unknown":
      return "还没查过有没有新的";
    case "looking":
      return "正在查有没有新的";
    case "latest":
      return `是最新的，${hm(s.when)} 查过`;
    case "found":
      return s.to.canInstall ? `有新的：${s.to.version}` : `有新的：${s.to.version}。应用所在的地方它自己写不了，要你下载来换`;
    case "getting":
      return `正在下载 ${s.to.version}${s.share === undefined ? "" : `，${Math.floor(s.share * 100)}%`}`;
    case "got":
      return `${s.to.version} 下载好了，重启应用就换上`;
    case "restarting":
      return `正在换成 ${s.to.version}，马上重启`;
    case "onquit":
      return `${s.to.version} 会在你退出应用时换上`;
    case "failed":
      return failedWord[s.doing];
  }
}

/** How it stands, and the next thing to do about it. */
export function UpdateLine(props: { updates: Updates }) {
  const s = () => props.updates.state();
  const notes = () => {
    const x = s();
    return "to" in x ? x.to?.notes?.trim() : undefined;
  };
  const act = (): { label: string; press: () => void; primary?: boolean } | null => {
    const x = s();
    const u = props.updates;
    switch (x.at) {
      case "unknown":
      case "latest":
        return { label: "查一下", press: () => void u.look() };
      case "found":
        return x.to.canInstall ? { label: "更新", press: () => void u.get(), primary: true } : { label: "去下载", press: () => void openUrl(x.to.url).catch(() => {}), primary: true };
      case "got":
        return { label: "重启换上", press: () => void u.restart(), primary: true };
      case "failed":
        return { label: "再试一次", press: () => void (x.doing === "look" ? u.look() : x.doing === "get" ? u.get() : u.restart()) };
      default:
        return null;
    }
  };
  return (
    <View class="gap-3">
      <View class="flex-row flex-wrap items-center gap-3">
        <Glyph status={status[s().at]} />
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0 }}>
          <Text accessibilityLiveRegion="polite" style={{ ...type.body, color: s().at === "failed" ? token("destructive") : token("foreground") }}>{line(s())}</Text>
        </View>
        <If when={s().at === "getting"}>
          <Meter value={(s() as { share?: number }).share ?? 0} width={96} tone="live" label="下载了多少" track />
          <TextLink label="不下了" onPress={() => props.updates.stop()} />
        </If>
        <If when={s().at === "got"}>
          <TextLink label="退出时再换" onPress={() => void props.updates.onQuit()} />
        </If>
        <If when={act()}>{(a) => <Button small kind={a().primary ? "primary" : "secondary"} label={a().label} onPress={() => a().press()} />}</If>
      </View>
      <If when={s().at === "failed" ? (s() as { detail: string }).detail : undefined}>
        {(d) => (
          <View selectable>
            <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 4 }}>{d()}</Text>
          </View>
        )}
      </If>
      <If when={notes()}>
        {(n) => (
          <View selectable>
            <Text style={{ ...type.caption, color: token("foreground-secondary"), numberOfLines: 16 }}>{n()}</Text>
          </View>
        )}
      </If>
    </View>
  );
}

export function UpdateCard(props: { updates: Updates }) {
  return (
    <Card pad={20} gap={12}>
      <CardHead title="应用更新" />
      <If when={props.updates.on} else={<Text style={{ ...type.body, color: token("muted-foreground") }}>这一份应用没写从哪里更新，有新的要自己装</Text>}>
        <UpdateLine updates={props.updates} />
      </If>
    </Card>
  );
}

/** On 现在: the daemon being replaced after an update, or that it was not; a newer app; an app of another version than the daemon. */
export function UpdateNotice(props: { updates?: Updates; desk: Desk; s: Snapshot; onSettings?: () => void }) {
  const text = () => {
    const x = props.updates?.state();
    if (x?.at === "found") return `应用有新的：${x.to.version}`;
    if (x?.at === "got") return `应用 ${x.to.version} 下载好了，重启就换上`;
    const [mine, runs] = [appInfo().version, props.s.host.versions.daemon];
    return props.updates?.on && mine && runs !== mine && props.desk.replace() ? `应用是 ${mine}，在运行的 daemon 是 ${runs}` : null;
  };
  const other = () => replacingSaid(props.desk, props.s);
  const act = () => {
    const x = other();
    const again = props.desk.replace();
    // A past end: whatever still runs goes on after.
    if (x?.hurry) return { label: "现在就换", press: () => void props.desk.command({ kind: "restart_prepare", by: 0 }) };
    return x?.failed && again ? { label: "再试一次", press: again } : undefined;
  };
  return (
    <If when={other()} else={<If when={text()}>{(t) => <Notice status="planned" text={t()} act={props.onSettings && { label: "去设置", press: () => props.onSettings?.() }} />}</If>}>
      {(x) => <Notice status={x().failed ? "failed" : "live"} text={x().text} act={act()} />}
    </If>
  );
}
