// A day's head in a week: the date in a circle (filled for today) and the weekday.
import { Text, token, View } from "nsh";

import { num, type } from "../theme";

export function DayBadge(props: { date: string; day: string; today?: boolean }) {
  return (
    <View class="flex-row items-center gap-2" style={{ minWidth: 0, maxWidth: "100%" }}>
      <View class="items-center justify-center" style={{ minWidth: 24, maxWidth: 56, flexShrink: 0, height: 24, borderRadius: 12, paddingHorizontal: 4, backgroundColor: props.today ? token("foreground") : "transparent" }}>
        <Text style={{ ...type.body, ...num, fontWeight: "600", color: props.today ? token("primary-foreground") : token("foreground"), numberOfLines: 1, maxWidth: "100%" }}>{props.date}</Text>
      </View>
      <Text style={{ ...type.caption, color: props.today ? token("foreground") : token("muted-foreground"), fontWeight: props.today ? "600" : "400", numberOfLines: 1, flexShrink: 1 }}>{props.day}</Text>
    </View>
  );
}
