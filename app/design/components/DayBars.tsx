import { signal } from "nsh";

import { DayBars, type DayBar } from "../../components/status/DayBars";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

const days = (values: number[]): DayBar[] => values.map((value, i) => ({ id: String(i), label: `12/${16 + i}`, tick: i % 3 === 1 ? `12/${16 + i}` : undefined, value, said: `12 月 ${16 + i} 日，${value}` }));
const Bars = (props: { values: number[] }) => {
  const picked = signal("13");
  return <DayBars label="每天" days={days(props.values)} picked={picked()} onPick={(id) => picked.set(id)} />;
};

export default definePage({
  title: "DayBars",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [480, 140], render: () => <Stage card><Bars values={[12, 30, 18, 0, 4, 40, 33, 28, 51, 47, 0, 2, 38, 22]} /></Stage> },
    { id: "empty", title: "Nothing yet", titleZh: "还没有", category: "state", size: [480, 140], render: () => <Stage card><Bars values={Array(14).fill(0)} /></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [300, 140], render: () => <Stage card><Bars values={[1, 90000, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 3]} /></Stage> },
  ],
});
