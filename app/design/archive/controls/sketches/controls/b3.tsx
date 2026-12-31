// B′ as nsh's guide has it: the scene's controls drawn from the `ui` sketch
// (ui.tsx). Commands are ghost buttons in a toolbar, a place to go is a ghost
// button with a drawn chevron, a setting that takes effect at once is a switch,
// views are tabs.
import { View } from "nsh";

import { CardHead } from "../../../../../components/base/CardHead";
import type { Kit } from "./kit";
import { Meta, UiActions, UiButton, UiChoices, UiField, UiRow, UiSwitch, UiTabs, UiTag, UiToggles } from "./ui";

export const b3: Kit = {
  Button: (p) => <UiButton label={p.label} variant={p.kind ?? "secondary"} size={p.small ? "sm" : "md"} />,
  Link: (p) => <UiActions label={p.label} acts={[p]} />,
  Choices: (p) => <UiChoices label="选一个" items={p.items} value={p.value} />,
  // Two values of a setting that takes effect at once: a switch, named by its first.
  Pick2: (p) => <UiSwitch label={p.items[0]} on={p.on === 0} />,
  Toggles: (p) => <UiToggles label="给谁用" items={p.items} on={p.on} />,
  Views: (p) => <UiTabs label="看哪些" items={p.items} on={p.on} />,
  Field: (p) => <UiField placeholder={p.placeholder} small={p.small} width={p.width} />,
  Tag: (p) => <UiTag text={p.text} tone={p.tone} />,
  Row: (p) => (
    <UiRow first={p.first} press={p.press} state={p.hover ? "hover" : undefined}>
      {p.children}
    </UiRow>
  ),
  Head: (p) => (
    <View class="flex-row items-center gap-2" style={{ minHeight: 24 }}>
      <View class="flex-1" style={{ minWidth: 0 }}>
        <CardHead title={p.title} count={p.count} />
      </View>
      <If when={p.more}>
        <View style={{ marginRight: -8 }}>
          <UiButton variant="ghost" size="row" label={p.more!} go={p.moreGo} lead={p.moreGo ? undefined : "plus"} />
        </View>
      </If>
      {p.right}
    </View>
  ),
  ActLine: (p) => (
    <View class="flex-row flex-wrap items-center gap-2" style={{ paddingTop: 2 }}>
      <View class="flex-1" style={{ minWidth: 120 }}>
        <Meta>{p.meta}</Meta>
      </View>
      <UiActions label="操作" acts={p.acts} />
    </View>
  ),
  PageActs: (p) => (
    <View class="flex-row items-center gap-2">
      <Each of={p.acts.filter((a) => a.go)}>{(a) => <UiButton variant="ghost" size="sm" label={a().label} go />}</Each>
      <Each of={p.acts.filter((a) => !a.go)}>{(a) => <UiButton size="sm" label={a().label} variant={a().danger ? "danger" : "secondary"} />}</Each>
    </View>
  ),
  FormEnd: (p) => (
    <View class="flex-row items-center gap-2">
      <UiButton variant="primary" label={p.save} />
      <UiButton label={p.cancel} />
    </View>
  ),
};
