// Seven days of reminders. Wide: one column per day, weekends on the page tint.
// Given less than `gridFrom` (840pt) seven columns would squeeze, so the same
// week reads as a list by day, and the empty days are named once at the end.
import { Text, token, View } from "nsh";

import { Face } from "../agent/Face";
import { Card } from "../base/Card";
import { Fitted } from "../base/Fitted";
import { Row } from "../base/Row";
import { Glyph } from "../status/Glyph";
import { num, type } from "../theme";
import { DayBadge } from "./DayBadge";
import { ReminderChip, type WeekItem } from "./ReminderChip";

export type WeekDay = { day: string; date: string; today?: boolean; weekend?: boolean; items: WeekItem[] };

function Grid(props: { days: WeekDay[] }) {
  return (
    <View class="flex-row">
      <Each of={props.days}>
        {(d, i) => (
          <View class="flex-1 gap-2" style={{ minWidth: 0, padding: 12, minHeight: 260, borderLeftWidth: i() ? 1 : 0, borderColor: token("border"), backgroundColor: d().weekend ? token("background") : "transparent" }}>
            <View style={{ paddingBottom: 4 }}>
              <DayBadge date={d().date} day={d().day} today={d().today} />
            </View>
            <Each of={d().items}>{(x) => <ReminderChip {...x()} />}</Each>
          </View>
        )}
      </Each>
    </View>
  );
}

function List(props: { days: WeekDay[] }) {
  const busy = () => props.days.filter((d) => d.items.length);
  const empty = () => props.days.filter((d) => !d.items.length).map((d) => d.day);
  return (
    <View style={{ padding: 16 }}>
      <Each of={busy()}>
        {(d, i) => (
          <Row top gap={16} first={!i()}>
            <View style={{ width: 88, paddingTop: 2 }}>
              <DayBadge date={d().date} day={d().day} today={d().today} />
            </View>
            <View class="flex-1 gap-2" style={{ minWidth: 0 }}>
              <Each of={d().items}>
                {(x) => (
                  <View class="flex-row items-center gap-3" style={{ minHeight: 28 }}>
                    <Text style={{ ...type.body, ...num, color: x().done ? token("muted-foreground") : token("foreground"), width: 44 }}>{x().at}</Text>
                    <Face tone={x().tone} mood="idle" size={16} />
                    <Text class="flex-1" style={{ ...type.body, color: x().done ? token("muted-foreground") : token("foreground") }}>
                      {x().title}
                    </Text>
                    <If when={x().project}>
                      <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1, maxWidth: "35%" }}>{x().project}</Text>
                    </If>
                    <If when={x().repeat}>
                      <Text style={{ ...type.caption, color: token("muted-foreground"), numberOfLines: 1, maxWidth: "35%" }}>{x().repeat}</Text>
                    </If>
                    <If when={x().done}>
                      <Glyph status="done" size={10} />
                    </If>
                  </View>
                )}
              </Each>
            </View>
          </Row>
        )}
      </Each>
      <If when={empty().length}>
        <Text style={{ ...type.caption, color: token("muted-foreground"), paddingTop: busy().length ? 8 : 0 }}>{busy().length ? `${empty().join("、")} 没有提醒` : `这 ${props.days.length} 天没有提醒`}</Text>
      </If>
    </View>
  );
}

/** Seven columns of 120. */
const GRID = 840;

export function Week(props: { days: WeekDay[]; layout?: "auto" | "grid" | "list"; gridFrom?: number }) {
  return (
    <Fitted from={props.gridFrom ?? GRID}>
      {(wide) => (
        <Card pad={0} gap={0} clip>
          <If when={props.layout === "grid" || (props.layout !== "list" && wide())} else={<List days={props.days} />}>
            <Grid days={props.days} />
          </If>
        </Card>
      )}
    </Fitted>
  );
}
