// The extensions of this app, on the 插件 page: those that are in, and what the
// sources the owner gave have. Before one goes in, the page says where it comes
// from and that it may do whatever the app may.
import { effect, signal, Text, token, untracked, View } from "nsh";

import { Button, Card, CardHead, Field, Glyph, ItemRow, itemScreens, Row, Tag, TextField, TextLink, type } from "../components";
import type { OfferView, Settings, Snapshot } from "../../protocol/src/index.ts";
import type { Desk } from "../data/desk";
import { API, type Extended, type ExtensionState } from "../data/extensions";
import type { Shop, Shown } from "../data/shop";
import { extensionLine, extensionStatus, notInWord, refusalWord, sourceWord } from "../data/words";
import { HeldBar, heldChange } from "./hold";
import { Quiet } from "./parts";
import { panel } from "./SignIn";

/** `open`: the one whose question is open at first, `typed`: what is in the field (design frames). */
export function Extensions(props: { desk: Desk; s: Snapshot; extended: Extended; open?: string; typed?: string }) {
  const shop = () => props.extended.shop?.();
  // Its own: the page is long, and these are at its end.
  const held = heldChange();
  const given = () => props.s.settings.sources ?? [];
  // Read when the page opens, and when the owner changes what is looked at.
  let last: string | undefined;
  effect(() => {
    const now = given().join("\n");
    const at = shop();
    if (!at || now === last) return;
    last = now;
    untracked(() => void at.look());
  });
  /** What came of the last one, under it. */
  const failed = signal<{ id: string; text: string; detail?: string } | null>(null);
  const put = async (source: string, o: Pick<OfferView, "id" | "name">, again = false) => {
    failed.set(null);
    const r = await shop()!.put(source, o.id);
    if (!r.ok) failed.set({ id: o.id, text: `${again ? "没更新" : "没装上"}：${notInWord(r.why)}`, ...(r.why === "failed" ? { detail: r.error } : {}) });
    return r.ok;
  };
  const nameOf = (id: string) => (shop()?.sources() ?? []).flatMap((s) => s.offers).find((o) => o.id === id)?.name ?? id;
  const takeOut = (id: string) => {
    const name = nameOf(id);
    const from = shop()!;
    held.start(`卸载「${name}」`, async () => {
      const why = await from.takeOut(id);
      return why === null ? `卸载了「${name}」` : { failed: `没卸载「${name}」：${why}` };
    });
  };
  const change = (sources: string[]) => props.desk.command({ kind: "settings_update", settings: { sources } satisfies Partial<Settings> });
  const drop = (source: string) => {
    const { desk } = props;
    held.start(`去掉来源「${source}」`, async () => {
      // As they are by then: another may have been added meanwhile.
      const sources = (desk.snapshot()?.settings.sources ?? []).filter((x) => x !== source);
      const r = await desk.command({ kind: "settings_update", settings: { sources } });
      return r.ok ? "去掉了这个来源，从它装的扩展还在" : { failed: `没去掉：${refusalWord(r)}` };
    });
  };
  return (
    <>
      <HeldBar held={held} />
      <Card gap={0}>
        <CardHead title="扩展" count={props.extended.all().length || ""} />
        <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: 4, paddingBottom: 6 }}>给这个应用加页面的代码，装在应用里，跟 agent 的插件是两回事</Text>
        <If when={!props.extended.all().length}>
          <Quiet text="还没装。在下面加一个来源，挑要装的" />
        </If>
        <Each of={props.extended.all()} key={(x) => x.id}>
          {(x, i) => (
            <Installed
              x={x()}
              first={i() === 0}
              name={nameOf(x().id)}
              from={shop()?.from(x().id)}
              newer={shop()?.newer(x().id, x().version)}
              busy={shop()?.busy() === x().id}
              failed={failed()?.id === x().id ? failed() : null}
              onUpdate={() => void put(shop()!.from(x().id)!, { id: x().id, name: x().id }, true)}
              onRemove={shop() ? () => takeOut(x().id) : undefined}
            />
          )}
        </Each>
      </Card>
      <If when={shop()}>
        {(at) => <Sources shop={at()} given={given()} all={props.extended.all()} open={props.open} typed={props.typed} failed={failed()} onPut={put} onDrop={drop} onAdd={(x) => change([...given(), x])} />}
      </If>
    </>
  );
}

type Failed = { id: string; text: string; detail?: string } | null;

function Why(props: { failed: Failed }) {
  return (
    <If when={props.failed}>
      {(f) => (
        <View class="gap-1">
          <Text accessibilityLiveRegion="polite" style={{ ...type.caption, color: token("destructive") }}>{f().text}</Text>
          <If when={f().detail}>
            <View selectable>
              <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 6 }}>{f().detail}</Text>
            </View>
          </If>
        </View>
      )}
    </If>
  );
}

function Installed(props: { x: ExtensionState; first: boolean; name: string; from?: string; newer?: OfferView; busy: boolean; failed: Failed; onUpdate: () => void; onRemove?: () => void }) {
  const x = () => props.x;
  const screens = itemScreens();
  const update = () => (props.busy ? "正在更新" : `更新到 ${props.newer!.version}`);
  return (
    <ItemRow
      title={props.name}
      first={props.first}
      acts={[!!props.newer && { label: update(), tone: "strong", onPress: props.onUpdate, stay: true }, !!props.onRemove && { label: "卸载", tone: "danger", onPress: () => props.onRemove?.() }]}
      brief={() => (
        <>
          <View style={{ paddingTop: 4 }}>
            <Glyph status={extensionStatus(x())} />
          </View>
          <View class="flex-1" style={{ minWidth: 0 }}>
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{`${props.name}${x().version ? ` ${x().version}` : ""}`}</Text>
            <Text style={{ ...type.caption, color: x().state === "failed" ? token("destructive") : token("muted-foreground"), numberOfLines: 1 }}>{props.newer ? `有新的：${props.newer.version}` : extensionLine(x())}</Text>
          </View>
        </>
      )}
    >
      <Row first={props.first || !!screens} top>
        <View style={{ paddingTop: 4 }}>
          <Glyph status={extensionStatus(x())} />
        </View>
        <View class="flex-1 gap-2" style={{ minWidth: 0 }}>
          <View class="flex-row flex-wrap items-center gap-3">
            <View style={{ flexGrow: 1, flexBasis: 240, minWidth: 0 }}>
              <Text style={{ ...type.body, fontWeight: "600", color: token("foreground"), numberOfLines: 1 }}>{`${props.name}${x().version ? ` ${x().version}` : ""}`}</Text>
              <Text accessibilityLiveRegion="polite" style={{ ...type.caption, color: x().state === "failed" ? token("destructive") : token("foreground-secondary") }}>{extensionLine(x())}</Text>
              <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 2 }}>{props.from ? `来自 ${props.from}` : "不是从来源装的"}</Text>
            </View>
            <If when={!screens && props.newer}>
              <Button small label={update()} onPress={props.onUpdate} />
            </If>
          </View>
          <If when={x().error}>
            <View selectable>
              <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 6 }}>{x().error}</Text>
            </View>
          </If>
          <Why failed={props.failed} />
          <If when={!screens && props.onRemove}>
            <View class="flex-row">
              <TextLink label="卸载" tone="danger" onPress={() => props.onRemove!()} />
            </View>
          </If>
        </View>
      </Row>
    </ItemRow>
  );
}

function Sources(props: { shop: Shop; given: string[]; all: ExtensionState[]; open?: string; typed?: string; failed: Failed; onPut: (source: string, o: OfferView) => Promise<boolean>; onDrop: (source: string) => void; onAdd: (x: string) => ReturnType<Desk["command"]> }) {
  const typed = signal(props.typed ?? "");
  const wrong = signal<string | null>(null);
  /** The offer whose question is open: `source id`. */
  const open = signal<string | null>(props.open ?? null);
  const add = async () => {
    if (!typed().trim()) return;
    const r = await props.onAdd(typed().trim());
    if (r.ok) typed.set("");
    else wrong.set(r.field === "sources" ? "要一个 https:// 开头的网址" : `没加上：${refusalWord(r)}`);
  };
  /** As the owner gave them, with what is there once it was read. */
  const shown = () => props.given.map((source) => ({ source, view: props.shop.sources()?.find((v) => v.source === source) }));
  return (
    <Card gap={0}>
      <View class="flex-row items-center gap-3">
        <View class="flex-1">
          <CardHead title="可以装的" />
        </View>
        <If when={props.given.length}>
          <TextLink label={props.shop.looking() ? "正在看" : "再看一次"} onPress={() => void props.shop.look()} />
        </If>
      </View>
      <If when={!props.given.length}>
        <Quiet text="还没有来源。来源是一个网址，那里的 index.json 列着有哪些扩展" />
      </If>
      <Each of={shown()} key={(x) => x.source}>
        {(x, i) => (
          <View style={{ paddingTop: 12, paddingBottom: 4, marginTop: 8, borderTopWidth: i() ? 1 : 0, borderColor: token("border") }}>
            <View class="flex-row items-center gap-3">
              <View class="flex-1" style={{ minWidth: 0 }}>
                <If when={x().view?.name}>
                  <Text style={{ ...type.caption, fontWeight: "600", color: token("foreground-secondary"), numberOfLines: 1 }}>{x().view!.name}</Text>
                </If>
                <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 2 }}>{x().source}</Text>
              </View>
              <TextLink label="去掉来源" tone="danger" onPress={() => props.onDrop(x().source)} />
            </View>
            <SourceLine view={x().view} looking={props.shop.looking()} />
            <Each of={x().view?.offers ?? []} key={(o) => o.id}>
              {(o, j) => {
                const key = () => `${x().source} ${o().id}`;
                return (
                  <Offer
                    o={o()}
                    first={j() === 0}
                    source={x().source}
                    has={props.all.find((e) => e.id === o().id)}
                    from={props.shop.from(o().id)}
                    busy={props.shop.busy() === o().id}
                    open={open() === key()}
                    failed={props.failed?.id === o().id && !props.all.some((e) => e.id === o().id) ? props.failed : null}
                    onOpen={(on) => open.set(on ? key() : null)}
                    onPut={async () => {
                      if (await props.onPut(x().source, o())) open.set(null);
                    }}
                  />
                );
              }}
            </Each>
          </View>
        )}
      </Each>
      <View style={{ paddingTop: 12, marginTop: 12, borderTopWidth: 1, borderColor: token("border") }}>
        <Field label="加一个来源" error={wrong()} hint="一个 index.json 的网址，或者它所在的目录。只会去读列表，装的时候才下载">
          <View class="flex-row items-center gap-2">
            <TextField grow placeholder="https://example.com/extensions" label="来源的网址" value={typed()} onChange={(v) => (typed.set(v), wrong.set(null))} onSubmit={() => void add()} />
            <Button label="加上" onPress={() => void add()} />
          </View>
        </Field>
      </View>
    </Card>
  );
}

function SourceLine(props: { view?: Shown; looking: boolean }) {
  const line = () => {
    const v = props.view;
    if (!v) return props.looking ? "正在看有什么" : "没读到，daemon 没回话";
    if (v.problem) return sourceWord(v.problem);
    if (!v.offers.length) return v.skipped ? `${v.skipped} 个都读不懂，没列出来` : v.elsewhere ? `这里的 ${v.elsewhere} 个扩展都是给别的 app 的` : "这个来源里还没有扩展";
    return v.skipped ? `还有 ${v.skipped} 个读不懂，没列出来` : null;
  };
  return (
    <If when={line()}>
      {(t) => (
        <Text accessibilityLiveRegion="polite" style={{ ...type.caption, color: props.view?.problem ? token("destructive") : token("muted-foreground"), paddingVertical: 6 }}>
          {t()}
        </Text>
      )}
    </If>
  );
}

function Offer(props: { o: OfferView; first: boolean; source: string; has?: ExtensionState; from?: string; busy: boolean; open: boolean; failed: Failed; onOpen: (on: boolean) => void; onPut: () => void }) {
  const o = () => props.o;
  /** Its major is another, or it wants more than there is. */
  const unfit = () => {
    const [major, minor] = (o().api ?? API).split(".").map(Number);
    const [M, m] = API.split(".").map(Number);
    return major !== M || (minor ?? 0) > m!;
  };
  return (
    <Row first={props.first} top>
      <View class="flex-1 gap-2" style={{ minWidth: 0 }}>
        <View class="flex-row flex-wrap items-center gap-3">
          <View style={{ flexGrow: 1, flexBasis: 240, minWidth: 0 }}>
            <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{`${o().name} ${o().version}`}</Text>
            <If when={o().description}>
              <Text style={{ ...type.caption, color: token("foreground-secondary"), numberOfLines: 3 }}>{o().description}</Text>
            </If>
            <If when={unfit()}>
              <Text style={{ ...type.caption, color: token("muted-foreground") }}>{`装不了：它是给 ${o().api} 版的扩展接口做的，这里是 ${API} 版`}</Text>
            </If>
          </View>
          <If when={props.has} else={
            <If when={!unfit() && !props.open}>
              <Button small label="装上" onPress={() => props.onOpen(true)} />
            </If>
          }>
            <Tag text={props.from === props.source ? "装着" : "装着别处的"} />
          </If>
        </View>
        <If when={props.open && !props.has}>
          <View style={panel()} accessibilityLiveRegion="polite">
            <Text style={{ ...type.body, color: token("foreground") }}>它会在这个应用里运行，应用能做的它都能：看所有 agent 的对话和记忆，替你回答和批准，在这台电脑上运行程序</Text>
            <View selectable>
              <Text style={{ ...type.micro, color: token("muted-foreground") }}>来源</Text>
              <Text style={{ ...type.caption, color: token("foreground") }}>{props.source}</Text>
              <Text style={{ ...type.micro, color: token("muted-foreground"), paddingTop: 6 }}>从这里下载</Text>
              <Text style={{ ...type.caption, color: token("foreground") }}>{o().url}</Text>
            </View>
            <Text style={{ ...type.caption, color: token("muted-foreground") }}>没有人核对过它是谁写的。只装你信得过的来源里的</Text>
            <Why failed={props.failed} />
            <View class="flex-row items-center gap-4">
              <Button kind="primary" small label={props.busy ? "正在装" : "装进应用"} onPress={props.onPut} />
              <TextLink label="先不" onPress={() => props.onOpen(false)} />
            </View>
          </View>
        </If>
      </View>
    </Row>
  );
}
