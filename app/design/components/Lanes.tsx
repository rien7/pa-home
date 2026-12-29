import { Face } from "../../components/agent/Face";
import { Lanes, type LaneRow } from "../../components/status/Lanes";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

const rows: LaneRow[] = [
  { id: "a", title: "整理今年的账单", start: "11:40", status: "live", lead: <Face tone="green" mood="idle" size={16} /> },
  { id: "b", title: "供应商资质核查", start: "14:08", waitFrom: "14:14", status: "waiting", lead: <Face tone="blue" mood="idle" size={16} /> },
  { id: "c", title: "报价对比", start: "14:08", status: "live", lead: <Face tone="blue" mood="idle" size={16} /> },
  { id: "d", title: "查维修师傅评价", start: "13:40", end: "13:52", status: "done", lead: <Face tone="violet" mood="idle" size={16} /> },
  { id: "e", title: "整理发票", start: "13:35", end: "13:58", status: "failed", lead: <Face tone="green" mood="idle" size={16} /> },
  { id: "f", title: "年终总结初稿", start: "15:30", end: "16:30", status: "planned", lead: <Face tone="blue" mood="idle" size={16} /> },
];

export default definePage({
  title: "Lanes",
  frames: [
    { id: "default", title: "Default: every status", titleZh: "默认：每种状态", category: "state", size: [880, 300], render: () => <Stage card><Lanes rows={rows} now="14:20" from={13.5} to={16.5} /></Stage> },
    { id: "narrow", title: "Narrow", titleZh: "窄屏", category: "state", size: [390, 300], render: () => <Stage card><Lanes rows={rows} now="14:20" from={13.5} to={16.5} /></Stage> },
    { id: "empty", title: "Nothing in the window", titleZh: "窗口里什么都没有", category: "state", size: [880, 80], render: () => <Stage card><Lanes rows={[]} now="14:20" from={13.5} to={16.5} /></Stage> },
    {
      id: "worst-case",
      title: "Worst case",
      titleZh: "极端内容",
      category: "content",
      size: [880, 120],
      render: () => <Stage card><Lanes rows={[{ id: "x", title: "把和房东、物业、维修师傅三方的往来整理成一份时间线", start: "06:10", status: "live", lead: <Face tone="violet" mood="idle" size={16} /> }, { id: "y", title: "一分钟就完成的事", start: "14:00", end: "14:01", status: "done" }]} now="14:20" from={13.5} to={16.5} /></Stage>,
    },
  ],
});
