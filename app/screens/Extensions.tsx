// What extensions add: a page of their own in the sidebar, a card on 现在. Each
// is drawn inside a boundary: one that breaks says so in its place, and the
// rest of the app goes on. Also the components extensions are given.
import { ErrorBoundary, Scroll, Text, token, View } from "nsh";

import type { Overview, Section, Ui } from "../../protocol/src/extension.ts";
import { Button, Card, CardHead, Choices, Entry, Field, Glyph, Icon, ListRow, Meter, narrow, Notice, PageHead, padX, Row, Tag, TextField, TextLink, Toggles, type } from "../components";
import type { Added, Extended } from "../data/extensions";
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
export const ui: Ui = { Page, PageHead, Card: (p) => <Card pad={p.pad} gap={p.gap}>{p.children}</Card>, CardHead, Row: (p) => <Row first={p.first} top={p.top} onPress={p.onPress}>{p.children}</Row>, Entry, ListRow: (p) => <ListRow selected={p.selected} inCard={p.inCard} onPress={p.onPress}>{p.children}</ListRow>, Notice, Quiet, Tag, Glyph, Icon, Meter, Button, TextLink, Field, TextField, Choices, Toggles, HeldBar, heldChange: (hold) => heldChange(hold, false), type, narrow: () => narrow() };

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
