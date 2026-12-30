// 运行时: the programs that run the agents, as they are on the daemon's
// machine. What is installed comes first, what needs you on top; each says
// its version and who is signed in, and takes its own installer, sign-in and
// updater from here. An agent that cannot run opens this page at its runtime.
import { Clipboard, effect, openUrl, signal, Text, token, View } from "nsh";

import { Button, Card, CardHead, Face, Glyph, ItemRow, itemScreens, Meter, num, Page, PageHead, Row, Segmented, TextField, TextLink, type } from "../components";
import type { Command, InstallPlanView, RuntimeView, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { fixWord, jobWord, planWord, ready, refusalWord, runtimeLine, runtimeStatus, usable } from "../data/words";
import { HeldBar, heldChange } from "./hold";
import { Failed, Quiet } from "./parts";

/** How long the end of something that went well stays said. */
const SAID_MS = 10 * 60_000;

export function RuntimesPage(props: { desk: Desk; first?: string; /** Back to what led here. */ back?: { label: string; press: () => void } }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const failed = signal<string | null>(null);
  const checking = signal(false);
  const check = async () => {
    if (checking()) return;
    checking.set(true);
    const r = await props.desk.command({ kind: "runtime_check" });
    failed.set(r.ok ? null : `没检查成：${refusalWord(r)}`);
    checking.set(false);
  };
  const sub = () => {
    const n = s().runtimes.filter(ready).length;
    return n ? `agent 靠它们思考和动手；daemon 这台电脑上现在有 ${n} 个能用` : "agent 靠它们思考和动手；装好一个、登录上，就能用了";
  };
  return (
    <Page>
      <PageHead title="运行时" sub={sub()}>
        <Button label={checking() ? "正在检查" : "重新检查"} onPress={() => void check()} />
        <If when={props.back}>{(b) => <Button label={b().label} onPress={() => b().press()} />}</If>
      </PageHead>
      <Failed text={failed()} />
      <RuntimeList desk={props.desk} first={props.first} />
    </Page>
  );
}

/** Every runtime with what can be done to it, for a page that holds more. */
export function RuntimeList(props: { desk: Desk; first?: string; /** Nothing said where there is none. */ brief?: boolean }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const failed = signal<string | null>(null);
  /** The one whose install is being looked at. */
  const planned = signal<string | null>(props.first ?? null);
  const held = heldChange();

  const users = (r: RuntimeView) => s().agents.filter((a) => a.runtime === r.id);
  // One nobody uses can stay as it is, unless there is none to use at all.
  const needs = (r: RuntimeView) => users(r).some((a) => fixWord(a)) || (!usable(r) && (users(r).length > 0 || r.job?.state === "running" || !s().runtimes.some(ready)));
  // The one that was asked for, then those that need you, then those in use.
  const rank = (r: RuntimeView) => (r.id === props.first ? 0 : 1) * 4 + (needs(r) ? 0 : 2) + (users(r).length ? 0 : 1);
  const sorted = (rs: RuntimeView[]) => rs.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r);
  // One an agent waits for belongs on top, installed or not.
  const missing = (r: RuntimeView) => r.install?.state === "not_found" && !users(r).length && r.job?.state !== "running";
  const here = () => sorted(s().runtimes.filter((r) => !missing(r)));
  const more = () => sorted(s().runtimes.filter(missing));

  const send = async (c: Command, not: string) => {
    failed.set(null);
    const r = await props.desk.command(c);
    if (!r.ok) failed.set(`${not}：${refusalWord(r)}`);
    return r.ok;
  };
  const logout = ({ id, name }: RuntimeView) => {
    const { desk } = props;
    held.start(`退出 ${name} 的登录`, async () => {
      const got = await desk.command({ kind: "runtime_logout", runtime: id });
      return got.ok ? `在退出 ${name} 的登录` : { failed: `没退出：${refusalWord(got)}` };
    });
  };

  const row = (r: () => RuntimeView, first: () => boolean) => (
    <RuntimeRow
      desk={props.desk}
      s={s()}
      r={r()}
      first={first()}
      lead={r().id === here().find(needs)?.id}
      users={users(r())}
      plan={planned() === r().id}
      onPlan={(on) => planned.set(on ? r().id : null)}
      send={send}
      onLogout={() => logout(r())}
    />
  );
  return (
    <>
      <HeldBar held={held} />
      <Failed text={failed()} />
      <If when={here().length || !props.brief}>
        <Card gap={0}>
          <CardHead icon="runtimes" title="装了的" count={here().length} />
          <If when={here().length} else={<Quiet text="一个都没有。从下面选一个装上" />}>
            <Each of={here()} key={(r) => r.id}>
              {(r, i) => row(r, () => i() === 0)}
            </Each>
          </If>
        </Card>
      </If>
      <If when={more().length}>
        <Card gap={0}>
          <CardHead title="还能装" count={more().length} />
          <Each of={more()} key={(r) => r.id}>
            {(r, i) => row(r, () => i() === 0)}
          </Each>
        </Card>
      </If>
    </>
  );
}

type Send = (c: Command, not: string) => Promise<boolean>;

function RuntimeRow(props: { desk: Desk; s: Snapshot; r: RuntimeView; first: boolean; lead: boolean; users: Snapshot["agents"]; plan: boolean; onPlan: (on: boolean) => void; send: Send; onLogout: () => void }) {
  const r = () => props.r;
  const busy = () => r().job?.state === "running";
  const job = () => {
    const j = r().job;
    return j && (j.state === "running" || j.state === "failed" || props.s.now - (j.endedAt ?? 0) < SAID_MS) ? j : null;
  };
  /** There is a line to say under its name: more than that it could be installed. */
  const said = () => r().install?.state !== "not_found" || props.users.length > 0;
  /** The one thing to do about it. */
  const act = (): { label: string; press: () => void } | null => {
    const id = r().id;
    if (busy()) return null;
    if (r().can.install) return props.plan ? null : { label: "安装", press: () => props.onPlan(true) };
    if (r().install?.state === "unsupported" && r().can.upgrade) return { label: "升级", press: () => void props.send({ kind: "runtime_upgrade", runtime: id }, "没升级") };
    if (r().can.login && r().auth?.state !== "logged_in") return { label: "登录", press: () => void props.send({ kind: "runtime_login", runtime: id }, "没登录") };
    return null;
  };
  /** Signed out, with no sign-in to run from here. */
  const byHand = () => r().auth?.state === "logged_out" && !r().can.login;
  const screens = itemScreens();
  const newer = () => (r().update && r().can.upgrade && r().install?.state === "available" && !busy() ? `升级到 ${r().update!.latest}` : null);
  const upgrade = () => void props.send({ kind: "runtime_upgrade", runtime: r().id }, "没升级");
  return (
    <ItemRow
      title={r().name}
      first={props.first}
      acts={[act() && { label: act()!.label, tone: "strong", onPress: () => act()?.press(), stay: true }, newer() ? { label: newer()!, onPress: upgrade, stay: true } : null, r().can.logout && !busy() && { label: "退出登录", tone: "danger", onPress: props.onLogout }]}
      brief={() => (
        <>
          <View style={{ paddingTop: 4 }}>
            <Glyph status={runtimeStatus(r(), props.users.length > 0)} />
          </View>
          <View class="flex-1" style={{ minWidth: 0 }}>
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{r().name}</Text>
            <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1 }}>{said() ? runtimeLine(r()) : "还没装"}</Text>
          </View>
          <Each of={props.users} key={(a) => a.id}>
            {(a) => <Face tone={a().tone} mood={a().up ? "idle" : "offline"} size={20} />}
          </Each>
        </>
      )}
    >
      <Row first={props.first || !!screens} top>
        <View style={{ paddingTop: said() ? 4 : 8 }}>
          <Glyph status={runtimeStatus(r(), props.users.length > 0)} />
        </View>
        <View class="flex-1 gap-3" style={{ minWidth: 0 }}>
          <View class="flex-row flex-wrap items-center gap-3">
            <View style={{ flexGrow: 1, flexBasis: 200, minWidth: 0 }}>
              <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{r().name}</Text>
              <If when={said()}>
                <Text style={{ ...type.caption, color: token("muted-foreground") }}>{runtimeLine(r())}</Text>
              </If>
            </View>
            <If when={props.users.length}>
              <View class="flex-row items-center gap-1" accessibilityLabel={`${props.users.map((a) => a.name).join("、")}在用`}>
                <Each of={props.users} key={(a) => a.id}>
                  {(a) => <Face tone={a().tone} mood={a().up ? "idle" : "offline"} size={20} />}
                </Each>
              </View>
            </If>
            <If when={!screens && r().can.logout && !busy()}>
              <TextLink label="退出登录" onPress={props.onLogout} />
            </If>
            <If when={!screens && newer()}>
              <Button small label={newer()!} onPress={upgrade} />
            </If>
            <If when={screens ? null : act()}>{(a) => <Button small kind={props.lead ? "primary" : "secondary"} label={a().label} onPress={() => a().press()} />}</If>
          </View>
          <If when={byHand()}>
            <Text style={{ ...type.caption, color: token("foreground-secondary") }}>{r().install?.state === "available" && (r().install as { bundled?: true }).bundled ? "它要一个模型服务的 API key，写在 daemon 的环境变量里" : `登录要在 ${r().name} 自己的程序里做，做完点「重新检查」`}</Text>
          </If>
          <If when={props.plan && r().can.install && !busy()}>
            <Plan desk={props.desk} r={r()} send={props.send} onClose={() => props.onPlan(false)} />
          </If>
          <If when={job()}>
            <Job r={r()} send={props.send} />
          </If>
        </View>
      </Row>
    </ItemRow>
  );
}

const panel = () => ({ padding: 12, gap: 10, borderRadius: token("radius-row"), backgroundColor: token("muted") });

/** What installing would run, before it runs. */
function Plan(props: { desk: Desk; r: RuntimeView; send: Send; onClose: () => void }) {
  const lines = () => props.r.lines ?? [];
  const on = signal(0);
  const line = () => lines()[on()]?.line;
  const plan = signal<InstallPlanView | null | undefined>(undefined);
  effect(() => {
    const [id, l] = [props.r.id, line()];
    plan.set(undefined);
    void props.desk.installPlan(id, l).then((p) => {
      if (id === props.r.id && l === line()) plan.set(p);
    });
  });
  const start = () => void props.send({ kind: "runtime_install", runtime: props.r.id, ...(line() ? { line: line()! } : {}) }, "没开始装").then((ok) => ok && props.onClose());
  return (
    <View style={panel()}>
      <If when={lines().length > 1}>
        <View class="gap-1" style={{ alignItems: "flex-start" }}>
          <Segmented items={lines().map((l) => l.line)} on={on()} onChange={(i) => on.set(i)} />
          <Text style={{ ...type.caption, color: token("muted-foreground") }}>{lines()[on()]!.description}</Text>
        </View>
      </If>
      <If when={plan()} else={<Text style={{ ...type.caption, color: token("foreground-secondary") }}>{plan() === null ? "问不到怎么装，等 daemon 连上再试" : "正在看怎么装"}</Text>}>
        {(p) => (
          <>
            <Text style={{ ...type.caption, color: token("foreground-secondary") }}>{planWord(p())}</Text>
            <View selectable class="gap-1">
              <Each of={p().steps ?? []}>{(x) => <Text style={{ ...type.caption, fontFamily: num.fontFamily, color: token("foreground") }}>{x()}</Text>}</Each>
            </View>
          </>
        )}
      </If>
      <View class="flex-row flex-wrap items-center gap-3">
        <If when={plan()?.ok}>
          <Button small kind="primary" label="开始安装" onPress={start} />
        </If>
        <If when={plan()?.source}>
          <TextLink label="官方说明" onPress={() => void openUrl(plan()!.source!).catch(() => undefined)} />
        </If>
        <TextLink label="先不装" onPress={props.onClose} />
      </View>
    </View>
  );
}

/** Something being done to a runtime: how far it is, what it waits for from you, how it ended. */
function Job(props: { r: RuntimeView; send: Send }) {
  const j = () => props.r.job!;
  const running = () => j().state === "running";
  const draft = signal("");
  const copied = signal(false);
  const unopened = signal(false);
  const reply = (text: string) => {
    const ask = j().ask;
    if (!ask || !text.trim()) return;
    draft.set("");
    void props.send({ kind: "runtime_reply", runtime: props.r.id, ask: ask.id, text }, "没填上");
  };
  const open = () =>
    void openUrl(j().url!)
      .then((o) => unopened.set(!o.opened))
      .catch(() => unopened.set(true));
  const copy = () => void Clipboard.writeText(j().code!).then((w) => copied.set(w !== "failed"), () => undefined);
  return (
    <If
      when={running() || j().state === "failed"}
      else={
        <Text style={{ ...type.caption, color: token("foreground-secondary") }} accessibilityLiveRegion="polite">
          {jobWord(j())}
        </Text>
      }
    >
      <View style={panel()}>
        <Text style={{ ...type.body, color: running() ? token("foreground") : token("destructive") }} accessibilityLiveRegion="polite">
          {jobWord(j())}
        </Text>
        <If when={running() ? j().step : undefined}>
          {(st) => (
            <View class="flex-row flex-wrap items-center gap-3">
              <If when={st().total}>
                <Meter value={(st().done ?? 0) / st().total!} width={120} tone="live" track label="这一步的进度" />
              </If>
              <Text style={{ ...type.caption, color: token("muted-foreground"), flexShrink: 1 }}>{st().label}</Text>
            </View>
          )}
        </If>
        <If when={running() && j().code}>
          <View class="flex-row items-center gap-3">
            <View selectable>
              <Text style={{ ...type.title, fontFamily: num.fontFamily, color: token("foreground") }}>{j().code}</Text>
            </View>
            <TextLink label={copied() ? "复制了" : "复制"} onPress={copy} />
          </View>
        </If>
        <If when={(running() && j().info) || j().detail}>
          <View selectable>
            <Text style={{ ...type.caption, color: token("muted-foreground") }}>{j().detail ?? j().info}</Text>
          </View>
        </If>
        <If when={j().ask}>
          {(a) => (
            <View class="gap-2">
              <Text style={{ ...type.caption, color: token("foreground-secondary") }}>{a().message}</Text>
              <If
                when={a().options}
                else={
                  <View class="flex-row items-center gap-2">
                    <TextField grow small secret={a().kind === "secret"} placeholder={a().kind === "secret" ? "粘贴密钥" : a().kind === "manual_code" ? "粘贴页面给的码" : "填在这里"} label={a().message} value={draft()} onChange={(v) => draft.set(v)} onSubmit={reply} />
                    <Button small label="继续" kind={j().url ? "secondary" : "primary"} onPress={() => reply(draft())} />
                  </View>
                }
              >
                <View class="flex-row flex-wrap gap-2">
                  <Each of={a().options!} key={(o) => o.id}>
                    {(o) => <Button small label={o().label} onPress={() => reply(o().id)} />}
                  </Each>
                </View>
              </If>
            </View>
          )}
        </If>
        <If when={unopened() && j().url}>
          <View selectable class="gap-1">
            <Text style={{ ...type.caption, color: token("destructive") }}>打不开浏览器，把这个地址粘贴过去：</Text>
            <Text style={{ ...type.caption, fontFamily: num.fontFamily, color: token("foreground") }}>{j().url}</Text>
          </View>
        </If>
        <If when={running() && j().kind === "login"}>
          <View class="flex-row flex-wrap items-center gap-3">
            <If when={j().url}>
              <Button small kind="primary" label="打开登录页" onPress={open} />
            </If>
            <TextLink label="停下" onPress={() => void props.send({ kind: "runtime_cancel", runtime: props.r.id }, "没停下")} />
          </View>
        </If>
      </View>
    </If>
  );
}
