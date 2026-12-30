import { type WeekDay, Week } from "../../components/calendar/Week";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const days: WeekDay[] = [
  { day: "今天", date: "29", today: true, items: [{ at: "12:00", title: "交房租", tone: "green", done: true, repeat: "每月 29 日" }, { at: "18:30", title: "取干洗的衣服", tone: "green" }] },
  { day: "周三", date: "30", items: [{ at: "09:00", title: "周会：带上报价对比", tone: "blue" }, { at: "19:00", title: "健身", tone: "green", repeat: "每周三、六" }] },
  { day: "周四", date: "31", items: [{ at: "17:00", title: "年终总结交给 Ann", tone: "blue" }] },
  { day: "周五", date: "1", items: [{ at: "20:00", title: "给妈妈打电话", tone: "green" }] },
  { day: "周六", date: "2", weekend: true, items: [{ at: "10:00", title: "物业上门修热水器", tone: "violet" }] },
  { day: "周日", date: "3", weekend: true, items: [] },
  { day: "周一", date: "4", items: [] },
];
const params = defineParams({ layout: { type: "select", default: "auto", options: ["auto", "grid", "list"] } });

export default definePage({
  title: "Week",
  frames: [
    { id: "default", title: "Default (wide: columns)", titleZh: "默认（宽：七列）", category: "state", size: [1240, 460], ...params.frame((p) => <Stage><Week days={days} layout={p.layout as any} /></Stage>) },
    { id: "list", title: "Given less than 840pt: a list by day", titleZh: "自己不到 840pt：按天列表", category: "state", size: [720, 440], render: () => <Stage><Week days={days} /></Stage> },
    { id: "empty", title: "An empty week", titleZh: "这周没有提醒", category: "state", size: [720, 120], render: () => <Stage><Week days={days.map((d) => ({ ...d, items: [] }))} layout="list" /></Stage> },
    {
      id: "worst-case",
      title: "Worst case: a crowded day",
      titleZh: "极端内容：挤满的一天",
      category: "content",
      size: [1240, 640],
      render: () => <Stage><Week days={days.map((d, i) => (i === 1 ? { ...d, items: Array.from({ length: 6 }, (_, k) => ({ at: `${9 + k}:00`, title: k === 2 ? "把年终总结交给 Ann，附上三家供应商的报价对比表" : `第 ${k + 1} 件事`, tone: (["green", "blue", "violet"] as const)[k % 3], repeat: k === 0 ? "每个工作日，节假日顺延" : undefined })) } : d))} layout="grid" /></Stage>,
    },
  ],
});
