// Rows with things to do with what they show. On a desktop those are in the
// row. On a phone nothing small is pressed: the whole row opens the item on a
// screen of its own, and they are there, whole-width at the foot.
import { View } from "nsh";

import { type Act, type Item, Screens } from "../shell/Stack";
import { phone } from "../theme";
import { Card } from "./Card";
import { Row } from "./Row";
import { TextLink } from "./TextLink";

type Acts = (Act | false | null | undefined)[];
const some = (acts: Acts) => acts.filter((a): a is Act => !!a);
/** Where an item opens as a screen; none on a desktop. */
export const itemScreens = () => (phone() ? Screens() : null);

/** Its actions end the row, as words. */
export function ActRow(props: { /** What the item's screen is called. */ title: string; acts: Acts; first?: boolean; top?: boolean; dense?: boolean; /** Between its words. */ gap?: number; /** What its screen shows, when that is not the row. */ detail?: () => any; children: any }) {
  const screens = itemScreens();
  const acts = () => some(props.acts);
  const item = (): Item => ({
    title: props.title,
    body: () => (
      <Card gap={0}>
        <If when={props.detail} else={<Row first top={props.top}>{props.children}</Row>}>
          {props.detail?.()}
        </If>
      </Card>
    ),
    acts,
  });
  return (
    <If
      when={screens}
      else={
        <Row first={props.first} top={props.top} dense={props.dense}>
          {props.children}
          <If when={acts().length}>
            <View class="flex-row items-center" style={{ gap: props.gap ?? 12 }}>
              <Each of={acts()} key={(a) => a.label}>
                {(a) => <TextLink label={a().label} name={a().name} tone={a().tone} onPress={() => a().onPress()} />}
              </Each>
            </View>
          </If>
        </Row>
      }
    >
      <Row first={props.first} top={props.top} onPress={acts().length || props.detail ? () => screens!.open(item()) : undefined}>
        {props.children}
      </Row>
    </If>
  );
}

/** Its actions are among what it shows (`children`, whole, with none of them when `itemScreens()` is there): on a phone the list has it in brief. */
export function ItemRow(props: { title: string; brief: () => any; acts: Acts; first?: boolean; children: any }) {
  const screens = itemScreens();
  return (
    <If when={screens} else={props.children}>
      <Row first={props.first} top onPress={() => screens!.open({ title: props.title, body: () => <Card gap={0}>{props.children}</Card>, acts: () => some(props.acts) })}>
        {props.brief()}
      </Row>
    </If>
  );
}
