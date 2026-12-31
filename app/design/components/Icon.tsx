import { token } from "nsh";
import { Icon, type IconName } from "../../components/base/Icon";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const names: IconName[] = ["now", "tasks", "reminders", "memory", "projects", "contacts", "grants", "streams", "journal", "runtimes", "bridges", "plugins", "usage", "settings", "add", "todos", "more", "chevron", "back", "check", "plus", "up", "down"];
const params = defineParams({
  name: { type: "select", default: "now", options: names },
  size: { type: "number", default: 16, min: 12, max: 48 },
});

export default definePage({
  title: "Icon",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [200, 100], ...params.frame((p) => <Stage row><Icon name={p.name as IconName} size={p.size} /></Stage>) },
    {
      id: "family",
      title: "The family at 16 and 24",
      titleZh: "全部图标：16 和 24",
      category: "style",
      size: [640, 200],
      render: () => (
        <Stage gap={16}>
          <Stage row gap={14}><Each of={names}>{(n) => <Icon name={n()} />}</Each></Stage>
          <Stage row gap={14}><Each of={names}>{(n) => <Icon name={n()} size={24} color={token("foreground")} />}</Each></Stage>
        </Stage>
      ),
    },
    {
      id: "motion",
      title: "Their motion, a moment at a time",
      titleZh: "悬停动效：逐个时刻",
      category: "state",
      size: [960, 360],
      render: () => (
        <Stage gap={12}>
          <Each of={[0, 120, 250, 400, 600]}>{(ms) => <Stage row gap={14}><Each of={names}>{(n) => <Icon name={n()} size={24} color={token("foreground")} at={ms()} />}</Each></Stage>}</Each>
        </Stage>
      ),
    },
  ],
});
