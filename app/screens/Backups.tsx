// 备份 (a page of 设置): copies of everything, by themselves or now; how long
// old things are kept; what there is to go back to, everything or one agent or
// project; and one agent as a file.
// Going back is held five seconds, and what it replaces is kept.
import { Clipboard, effect, signal, Text, token, untracked, View } from "nsh";

import { ActRow, Button, Card, CardHead, Choices, Face, Field, Glyph, Icon, itemScreens, num, Page, PageHead, Row, Segmented, TextField, TextLink, type } from "../components";
import type { BackupView, Command, Settings, Snapshot } from "../../protocol/src/index.ts";
import { bytesWord, keepWord } from "../data/actions";
import type { Desk } from "../data/desk";
import { dayWord, hm, refusalWord } from "../data/words";
import { HeldBar, heldChange, type Sent } from "./hold";
import { Failed, Quiet } from "./parts";

type Change = Extract<Command, { kind: "settings_update" }>["settings"];
const when = (at: number, now: number) => `${dayWord(at, now)} ${hm(at)}`;

export function BackupsPage(props: { desk: Desk; onBack?: () => void }) {
  const s = () => props.desk.snapshot() as Snapshot;
  const got = signal<BackupView[] | null | undefined>(undefined);
  const failed = signal<string | null>(null);
  const read = async () => {
    const all = await props.desk.backups();
    if (all || !got()) got.set(all);
  };
  let at = "";
  effect(() => {
    const now = `${s().backup.making}/${s().backup.last?.path}/${s().removed.length}/${props.desk.link()}`;
    if (now === at) return;
    at = now;
    untracked(() => void read());
  });
  const change = async (settings: Change) => {
    failed.set(null);
    const r = await props.desk.command({ kind: "settings_update", settings });
    if (!r.ok) failed.set(`没改成：${refusalWord(r)}`);
    return r;
  };
  return (
    <Page>
      <PageHead title="备份" sub="留一份底，删错了、坏了能找回来；太旧的到时候清掉">
        <If when={props.onBack}>
          <Button label="回设置" onPress={() => props.onBack?.()} />
        </If>
      </PageHead>
      <Failed text={failed()} />
      <View class="gap-4" style={{ width: "100%", maxWidth: 760 }}>
        <Auto s={s()} change={change} onMake={() => void props.desk.command({ kind: "backup_make" })} />
        <Archives desk={props.desk} s={s()} all={got()} onChanged={() => void read()} />
        <Keep desk={props.desk} s={s()} change={change} />
        <Single desk={props.desk} s={s()} onMade={() => void read()} />
      </View>
    </Page>
  );
}

const EVERY = [undefined, "day", "week"] as const;
const COPIES = [3, 7, 14, 30];

function Auto(props: { s: Snapshot; change: (c: Change) => Promise<unknown>; onMake: () => void }) {
  const set = () => props.s.settings.backup;
  const b = () => props.s.backup;
  const copies = () => [...new Set([...COPIES, ...(set() ? [set()!.keep] : [])])].sort((x, y) => x - y);
  const said = () =>
    b().making ? { status: "live" as const, text: "正在备份" }
      : b().problem ? { status: "failed" as const, text: `${when(b().problem!.at, props.s.now)} 没备份成：${b().problem!.detail}` }
        : b().last ? { status: "done" as const, text: `上次：${when(b().last!.at, props.s.now)}` }
          : { status: "held" as const, text: "还没备份过" };
  return (
    <Card gap={20}>
      <CardHead title="全部备份" />
      <Field label="自动备份" hint="所有 agent 的对话、记忆、任务、文件，加上项目和你的设置。存在 daemon 那台电脑上，和原件在同一块盘：要紧的话，自己再拷一份到别处">
        <View class="flex-row">
          <Segmented items={["不备份", "每天", "每周"]} on={EVERY.indexOf(set()?.every)} onChange={(i) => void props.change({ backup: EVERY[i] ? { every: EVERY[i]!, keep: set()?.keep ?? 7 } : null })} />
        </View>
      </Field>
      <If when={set()}>
        {(v) => (
          <Field label="自动的留几份" hint="多了就从最旧的删起。你自己点的那些不算，也不会被删">
            <Choices label="自动的留几份" items={copies().map((n) => ({ id: String(n), label: `${n} 份` }))} value={String(v().keep)} onChange={(n) => void props.change({ backup: { every: v().every, keep: Number(n) } })} />
          </Field>
        )}
      </If>
      <View class="flex-row flex-wrap items-center gap-3">
        <Button kind="primary" label={b().making ? "正在备份" : "现在备份"} onPress={() => !b().making && props.onMake()} />
        <View class="flex-row items-center gap-2" style={{ flexShrink: 1 }} accessibilityLiveRegion="polite">
          <Glyph status={said().status} size={10} />
          <Text style={{ ...type.caption, color: token("foreground-secondary"), flexShrink: 1 }}>{said().text}</Text>
        </View>
      </View>
    </Card>
  );
}

const MESSAGES = [0, 365, 180, 90, 30];
const REMOVED = [1, 7, 30, 90];
const EXPORTS = [0, 365, 90, 30];
const older = (days: number) => `${/^\d/.test(keepWord(days)) ? " " : ""}${keepWord(days)}以前`;

function Keep(props: { desk: Desk; s: Snapshot; change: (c: Change) => ReturnType<Desk["command"]> }) {
  const held = heldChange();
  const items = (list: number[], now: number) => [...new Set([...list, now])].sort((a, b) => (a || 1e9) - (b || 1e9)).map((n) => ({ id: String(n), label: keepWord(n || undefined) }));
  const now = (k: "keepMessages" | "keepExports" | "keepRemoved") => props.s.settings[k] ?? 0;
  /** What makes something go is held; what keeps more is not. */
  const pick = (k: keyof Settings & ("keepMessages" | "keepExports"), what: string) => (id: string) => {
    const n = Number(id);
    if (n === now(k)) return;
    if (!n || (now(k) && n > now(k))) return void props.change({ [k]: n || null });
    const { desk } = props;
    held.start(`清掉${older(n)}的${what}`, async () => {
      const r = await desk.command({ kind: "settings_update", settings: { [k]: n } });
      return r.ok ? `改好了，过一会就清掉${older(n)}的${what}` : { failed: `没改成：${refusalWord(r)}` };
    });
  };
  return (
    <Card gap={20}>
      <CardHead title="留多久" />
      <HeldBar held={held} />
      <Field label="对话里说过的话" hint="连同收到的文件。还在等你答的、它还没看的不会清，记忆和任务也不动。运行时自己存的记录不归这里管">
        <Choices label="对话里说过的话留多久" items={items(MESSAGES, now("keepMessages"))} value={String(now("keepMessages"))} onChange={pick("keepMessages", "对话")} />
      </Field>
      <Field label="移除的 agent" hint="这段时间里能原样拿回来。从下一次移除算起">
        <Choices label="移除的 agent 留多久" items={items(REMOVED, now("keepRemoved"))} value={String(now("keepRemoved"))} onChange={(id) => void props.change({ keepRemoved: Number(id) })} />
      </Field>
      <Field label="单个 agent 和项目的存档" hint="移除时、恢复前和你导出时留下的。还能拿回来的 agent，它的那份不会清">
        <Choices label="单个 agent 和项目的存档留多久" items={items(EXPORTS, now("keepExports"))} value={String(now("keepExports"))} onChange={pick("keepExports", "存档")} />
      </Field>
    </Card>
  );
}

const SHOWN = 8;

/** What one is of, when it is not everything. */
const ofWord = (b: BackupView) => (b.project ? (b.project.kind === "owner" ? "项目「我」" : `项目「${b.project.name}」`) : (b.agents[0]?.name ?? ""));

function Archives(props: { desk: Desk; s: Snapshot; all: BackupView[] | null | undefined; onChanged: () => void }) {
  const open = signal<string | null>(null);
  const more = signal(false);
  const path = signal("");
  const other = signal<BackupView | null>(null);
  const wrong = signal<string | null>(null);
  const held = heldChange();
  const shown = () => (more() ? (props.all ?? []) : (props.all ?? []).slice(0, SHOWN));
  const look = async () => {
    wrong.set(null);
    other.set(null);
    const v = path().trim() ? await props.desk.backup(path().trim()) : null;
    if (v) other.set(v);
    else wrong.set("那里没有备份，或者不是这里做的。要写 daemon 那台电脑上的完整路径");
  };
  const back = (b: BackupView, only?: BackupView["agents"][number]) => {
    const what = only ? `「${only.name}」` : b.of === "all" ? "全部，连项目、你的名字和设置" : b.project ? ofWord(b) : `「${ofWord(b)}」`;
    const { desk } = props;
    const send = async (): Promise<Sent> => {
      const r = await desk.command({ kind: "backup_restore", path: b.path, ...(only ? { agents: [only.id] } : b.of === "all" ? { settings: true } : {}) });
      if (!r.ok) return { failed: `没恢复成：${r.code === "taken" ? "这里另有一个 agent 占着它的位置，先移除那个" : r.code === "invalid" ? "这份备份坏了，或者不全" : refusalWord(r)}` };
      return `恢复了${what}。换下来的样子也存着，在「日志 · 你做的」里能撤销`;
    };
    held.start(`恢复${what}到${when(b.at, props.s.now)} 的样子`, send, () => props.onChanged());
  };
  const remove = (b: BackupView) => {
    const { desk } = props;
    const send = async (): Promise<Sent> => {
      const r = await desk.command({ kind: "backup_delete", path: b.path });
      return r.ok ? "删掉了" : { failed: `没删成：${r.code === "busy" ? "它的 agent 还能拿回来，到期之后再删" : refusalWord(r)}` };
    };
    held.start(`删掉${when(b.at, props.s.now)} 的这份`, send, () => props.onChanged());
  };
  return (
    <Card gap={12}>
      <CardHead title="能恢复的" count={props.all?.length || ""} />
      <HeldBar held={held} />
      <If when={shown().length} else={<Quiet text={props.all === undefined ? "正在读" : props.all === null ? "没读到。连上 daemon 就会再读" : "还没有。备份一次，或者移除、导出一个 agent，就会在这里"} />}>
        <View>
          <Each of={shown()} key={(b) => b.path}>
            {(b, i) => <Archive first={i() === 0} b={b()} now={props.s.now} open={open() === b().path} onOpen={() => open.set(open() === b().path ? null : b().path)} onBack={(a) => back(b(), a)} onRemove={() => remove(b())} />}
          </Each>
        </View>
        <If when={(props.all?.length ?? 0) > shown().length}>
          <View class="flex-row">
            <TextLink label={`再看 ${props.all!.length - shown().length} 份`} onPress={() => more.set(true)} />
          </View>
        </If>
      </If>
      <Field label="别处的备份" hint="从另一台电脑拷来的也行。密钥不在备份里：换了电脑，消息平台和插件要重新接上" error={wrong()}>
        <View class="flex-row flex-wrap items-center gap-2">
          <TextField label="备份文件的路径" placeholder="/home/you/pa-home-….tar" width={400} value={path()} onChange={(v) => path.set(v)} onSubmit={() => void look()} />
          <Button label="看看里面" onPress={() => void look()} />
        </View>
      </Field>
      <If when={other()}>{(b) => <Archive first b={b()} now={props.s.now} open onOpen={() => other.set(null)} onBack={(a) => back(b(), a)} />}</If>
    </Card>
  );
}

function Archive(props: { b: BackupView; now: number; first: boolean; open: boolean; onOpen: () => void; onBack: (only?: BackupView["agents"][number]) => void; onRemove?: () => void }) {
  const b = () => props.b;
  const all = () => b().of === "all";
  const title = () => (all() ? `全部 · ${b().agents.length} 个 agent` : ofWord(b()));
  const lead = () => <If when={all() ? undefined : b().agents[0]} else={<View style={{ width: 20 }} class="items-center"><If when={b().project} else={<Glyph status="done" size={10} />}><Icon name="projects" /></If></View>}>{(a) => <Face tone={a().tone} mood="idle" size={20} />}</If>;
  const words = () => (
    <View class="flex-1" style={{ minWidth: 0 }}>
      <Text style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{title()}</Text>
      <Text style={{ ...type.caption, color: token("muted-foreground") }}>{[when(b().at, props.now), bytesWord(b().bytes), b().auto ? "自动的" : ""].filter(Boolean).join(" · ")}</Text>
    </View>
  );
  /** The agents in it, each to take alone. */
  const each = (dense: boolean) => (
    <If when={all()}>
      <View>
        <Each of={b().agents} key={(a) => a.id}>
          {(a, i) => (
            <ActRow title={a().name} first={i() === 0 && dense} dense={dense} acts={[{ label: a().here ? "只恢复它" : "只要它", onPress: () => props.onBack(a()) }]}>
              <Face tone={a().tone} mood="idle" size={16} />
              <Text class="flex-1" style={{ ...type.body, color: token("foreground"), minWidth: 0, numberOfLines: 1 }}>{a().name}</Text>
            </ActRow>
          )}
        </Each>
      </View>
    </If>
  );
  const path = () => (
    <View selectable>
      <Text style={{ ...type.micro, ...num, color: token("muted-foreground") }}>{b().path}</Text>
    </View>
  );
  const whole = () => (all() ? "全部恢复" : "恢复它");
  if (itemScreens())
    return (
      <ActRow
        title="一份备份"
        first={props.first}
        acts={[{ label: whole(), tone: "strong", onPress: () => props.onBack() }, !!props.onRemove && { label: "删掉这份", tone: "danger", onPress: () => props.onRemove?.() }]}
        detail={() => (
          <View class="gap-3">
            <Row first>
              {lead()}
              {words()}
            </Row>
            {each(false)}
            {path()}
          </View>
        )}
      >
        {lead()}
        {words()}
      </ActRow>
    );
  return (
    <View>
      <Row first={props.first} onPress={props.onOpen}>
        {lead()}
        {words()}
        <Text style={{ ...type.caption, color: token("foreground-secondary"), flexShrink: 0 }}>{props.open ? "收起来" : "打开"}</Text>
      </Row>
      <If when={props.open}>
        <View class="gap-3" style={{ paddingLeft: 32, paddingBottom: 12 }}>
          {each(true)}
          <View class="flex-row flex-wrap items-center gap-3">
            <Button small label={whole()} onPress={() => props.onBack()} />
            <If when={props.onRemove}>
              <TextLink label="删掉这份" onPress={() => props.onRemove!()} />
            </If>
          </View>
          {path()}
        </View>
      </If>
    </View>
  );
}

/** One agent as a file, to keep or to take to another machine. */
function Single(props: { desk: Desk; s: Snapshot; onMade: () => void }) {
  const busy = signal<string | null>(null);
  const made = signal<{ name: string; path: string } | null>(null);
  const failed = signal<string | null>(null);
  const copied = signal(false);
  const go = async (id: string, name: string) => {
    if (busy()) return;
    busy.set(id);
    failed.set(null);
    made.set(null);
    copied.set(false);
    const r = await props.desk.command({ kind: "agent_export", agent: id });
    busy.set(null);
    if (r.ok) made.set({ name, path: r.path ?? "" });
    else failed.set(`「${name}」没导出成：${refusalWord(r)}`);
    props.onMade();
  };
  const copy = (path: string) => void Clipboard.writeText(path).then((w) => copied.set(w !== "failed"), () => undefined);
  return (
    <If when={props.s.agents.length}>
      <Card gap={12}>
        <CardHead title="只导出一个 agent" />
        <Text style={{ ...type.caption, color: token("muted-foreground") }}>自己留着，或者带到另一台电脑：在那边的「别处的备份」里打开它。你给它指定的工作目录不在里面</Text>
        <View>
          <Each of={props.s.agents} key={(a) => a.id}>
            {(a, i) => (
              <ActRow title={a().name} first={i() === 0} dense acts={[{ label: busy() === a().id ? "正在导出" : "导出", onPress: () => void go(a().id, a().name) }]}>
                <Face tone={a().tone} mood="idle" size={20} />
                <Text class="flex-1" style={{ ...type.body, color: token("foreground"), minWidth: 0, numberOfLines: 1 }}>{a().name}</Text>
              </ActRow>
            )}
          </Each>
        </View>
        <Failed text={failed()} />
        <If when={made()}>
          {(m) => (
            <View class="flex-row items-center gap-3" style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: token("radius-row"), backgroundColor: token("muted") }} accessibilityLiveRegion="polite">
              <View selectable class="flex-1" style={{ minWidth: 0 }}>
                <Text style={{ ...type.caption, ...num, color: token("foreground") }}>{m().path}</Text>
              </View>
              <TextLink label={copied() ? "拷贝好了" : "拷贝"} onPress={() => copy(m().path)} />
            </View>
          )}
        </If>
      </Card>
    </If>
  );
}
