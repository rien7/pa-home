// What extensions add: a page of their own in the sidebar, a card on 现在. Each
// is drawn inside a boundary: one that breaks says so in its place, and the
// rest of the app goes on. Also the components extensions are given, and the
// list of the extensions there are, on the 插件 page.
import { ErrorBoundary, Scroll, Text, token, View } from "nsh";

import type { Overview, Section, Ui } from "../../protocol/src/extension.ts";
import { Button, Card, CardHead, Choices, Entry, Field, Glyph, Icon, ListRow, Meter, narrow, Notice, PageHead, padX, Row, Tag, TextField, TextLink, Toggles, type } from "../components";
import type { Added, Extended, ExtensionState } from "../data/extensions";
import { extensionLine, extensionStatus } from "../data/words";
import { HeldBar, heldChange } from "./hold";
import { Quiet, type Scope } from "./parts";

function Page(props: { children?: any }) {
  return (
    <Scroll class="flex-1" contentClass="gap-6 pt-8 pb-10" contentStyle={{ paddingHorizontal: padX() }}>
      {props.children}
    </Scroll>
  );
}

/** Checked against what extensions are written against: a component that no longer takes what is said there does not compile here. */
export const ui: Ui = { Page, PageHead, Card: (p) => <Card pad={p.pad} gap={p.gap}>{p.children}</Card>, CardHead, Row: (p) => <Row first={p.first} top={p.top} onPress={p.onPress}>{p.children}</Row>, Entry, ListRow: (p) => <ListRow selected={p.selected} inCard={p.inCard} onPress={p.onPress}>{p.children}</ListRow>, Notice, Quiet, Tag, Glyph, Icon, Meter, Button, TextLink, Field, TextField, Choices, Toggles, HeldBar, heldChange, type, narrow: () => narrow() };

const said = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

function Broken(props: { name: string; error: unknown; again: () => void }) {
  return (
    <View class="gap-2">
      <Notice status="failed" text={`「${props.name}」出错了，这里先空着`} act={{ label: "再试一次", press: props.again }} />
      <View selectable>
        <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 6 }}>{said(props.error)}</Text>
      </View>
    </View>
  );
}

/** What an extension counts, for a label; nothing when it cannot. */
export function counted<T>(f: (() => T) | undefined): T | undefined {
  try {
    return f?.();
  } catch {
    return undefined;
  }
}

export function ExtensionPage(props: { section: Added<Section>; scope: Scope }) {
  const V = props.section.view;
  return (
    <ErrorBoundary
      fallback={(error: unknown, reset: () => void) => (
        <Page>
          <Broken name={props.section.label} error={error} again={reset} />
        </Page>
      )}
    >
      <V scope={props.scope} />
    </ErrorBoundary>
  );
}

/** The cards on 现在 that have something to say. */
export function Overviews(props: { extended?: Extended; scope: Scope; onOpen: (section: string) => void }) {
  const shown = () => (props.extended?.overviews() ?? []).filter((o) => counted(o.show && (() => o.show!(props.scope))) !== false);
  return <Each of={shown()} key={(o) => o.n}>{(o) => <OverviewCard o={o()} scope={props.scope} onOpen={props.onOpen} />}</Each>;
}

function OverviewCard(props: { o: Added<Overview>; scope: Scope; onOpen: (section: string) => void }) {
  const V = props.o.view;
  return (
    <Card gap={0}>
      <CardHead title={props.o.title} count={counted(props.o.count && (() => props.o.count!(props.scope)))} more={props.o.more?.label} onMore={() => props.o.more && props.onOpen(props.o.more.section)} />
      <ErrorBoundary fallback={(error: unknown, reset: () => void) => <View style={{ paddingTop: 8 }}><Broken name={props.o.title} error={error} again={reset} /></View>}>
        <V scope={props.scope} />
      </ErrorBoundary>
    </Card>
  );
}

/** The extensions of this app and how they stand; nothing when there are none. */
export function ExtensionList(props: { all: ExtensionState[] }) {
  return (
    <If when={props.all.length}>
      <Card gap={0}>
        <CardHead title="扩展" count={props.all.length} />
        <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: 4, paddingBottom: 6 }}>给这个应用加页面的代码，跟着应用一起装的，能做的和应用一样多</Text>
        <Each of={props.all} key={(x) => x.id}>
          {(x, i) => (
            <Row first={i() === 0} top>
              <View style={{ paddingTop: 4 }}>
                <Glyph status={extensionStatus(x())} />
              </View>
              <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
                <Text style={{ ...type.body, fontWeight: "600", color: token("foreground") }}>{`${x().id}${x().version ? ` ${x().version}` : ""}`}</Text>
                <Text style={{ ...type.caption, color: x().state === "failed" ? token("destructive") : token("foreground-secondary") }}>{extensionLine(x())}</Text>
                <If when={x().error}>
                  <View selectable>
                    <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 6 }}>{x().error}</Text>
                  </View>
                </If>
              </View>
            </Row>
          )}
        </Each>
      </Card>
    </If>
  );
}
