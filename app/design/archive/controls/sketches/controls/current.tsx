// Direction 0: the base controls as they are, each the real component.
import { Text, token, View } from "nsh";

import { Button } from "../../../../../components/base/Button";
import { CardHead } from "../../../../../components/base/CardHead";
import { Choices } from "../../../../../components/base/Choices";
import { Row } from "../../../../../components/base/Row";
import { Views } from "../../../../../components/base/Views";
import { Tag } from "../../../../../components/base/Tag";
import { TextField } from "../../../../../components/base/TextField";
import { Action } from "../../../../../components/base/Button";
import { Toggles } from "../../../../../components/base/Toggles";
import { type } from "../../../../../components/theme";
import type { Kit } from "./kit";

const meta = (s: string) => <Text style={{ ...type.caption, color: token("muted-foreground") }}>{s}</Text>;

export const current: Kit = {
  Button: (p) => <Button small={p.small} label={p.label} kind={p.kind ?? "secondary"} />,
  Link: (p) => <Action label={p.label} tone={p.danger ? "danger" : "plain"} onPress={() => {}} />,
  Choices: (p) => <Choices label="x" items={p.items} value={p.value} onChange={() => {}} />,
  Pick2: (p) => <Views items={p.items} on={p.on} />,
  Toggles: (p) => <Toggles label="x" items={p.items} on={p.on} onChange={() => {}} />,
  Views: (p) => <Views items={p.items} on={p.on} />,
  Field: (p) => <TextField small={p.small} grow={!p.width} width={p.width} placeholder={p.placeholder} />,
  Tag: (p) => <Tag text={p.text} tone={p.tone} />,
  Row: (p) => (
    <Row first={p.first} top onPress={p.press ? () => {} : undefined}>
      {p.children}
    </Row>
  ),
  Head: (p) => (
    <View class="flex-row items-center gap-2">
      <View class="flex-1" style={{ minWidth: 0 }}>
        <CardHead title={p.title} count={p.count} more={p.more} onMore={() => {}} />
      </View>
      {p.right}
    </View>
  ),
  // Today the state and the actions share one line, all of it small grey words.
  ActLine: (p) => (
    <View class="flex-row flex-wrap items-center gap-4">
      {meta(p.meta)}
      <Each of={p.acts}>{(a) => <Action label={a().label} tone={a().danger ? "danger" : "plain"} onPress={() => {}} />}</Each>
    </View>
  ),
  PageActs: (p) => (
    <View class="flex-row items-center gap-4">
      <Each of={p.acts}>{(a) => <Action label={a().label} tone={a().danger ? "danger" : "plain"} onPress={() => {}} />}</Each>
    </View>
  ),
  FormEnd: (p) => (
    <View class="flex-row items-center gap-2">
      <Button kind="primary" label={p.save} />
      <Button kind="secondary" label={p.cancel} />
    </View>
  ),
};
