import { DayBadge } from "../../components/calendar/DayBadge";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  date: { type: "text", default: "29" },
  day: { type: "text", default: "今天" },
  today: { type: "boolean", default: true },
});

export default definePage({
  title: "DayBadge",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [200, 80], ...params.frame((p) => <Stage row card><DayBadge date={p.date} day={p.day} today={p.today} /></Stage>) },
    {
      id: "states",
      title: "Today and other days",
      titleZh: "今天和其他日子",
      category: "state",
      size: [360, 80],
      render: () => (
        <Stage row card gap={20}>
          <DayBadge date="29" day="今天" today />
          <DayBadge date="30" day="周三" />
          <DayBadge date="1" day="周五" />
          <DayBadge date="31" day="周四" />
        </Stage>
      ),
    },
  ],
});
