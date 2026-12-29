import { Versions, type Version } from "../../components/status/Versions";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

const items: Version[] = [
  { text: "妈妈生日 3 月 12 日", by: "你改的", at: "昨天" },
  { text: "妈妈生日 3 月 21 日", by: "从微信记下", at: "11 月 3 日" },
  { text: "妈妈生日在春天", by: "它记下的", at: "9 月 14 日" },
];

export default definePage({
  title: "Versions",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [360, 220], render: () => <Stage card><Versions items={items} /></Stage> },
    { id: "single", title: "Never changed", titleZh: "没改过", category: "state", size: [360, 100], render: () => <Stage card><Versions items={items.slice(0, 1)} /></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [280, 260], render: () => <Stage card><Versions items={[{ text: "房东只在 Telegram 上联系，工作日 9:00–18:00 之外不接电话，紧急的事找物业", by: "从 Telegram 记下", at: "12 月 20 日" }, ...items.slice(1)]} /></Stage> },
  ],
});
