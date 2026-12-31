import { Action } from "../../components/base/Button";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

export default definePage({
  title: "Action",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [360, 100], render: () => <Stage row card><Action label="修改" /><Action label="移除" tone="danger" /><Action label="撤回" tone="strong" /></Stage> },
    { id: "marks", title: "Go, back, new", titleZh: "去别处、回去、新建", category: "usage", size: [420, 100], render: () => <Stage row card><Action go label="看对话" /><Action lead="back" label="任务" /><Action lead="plus" label="加一项" /></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [320, 100], render: () => <Stage card><Action go label="去看看「供应商年审和第二季度的报价对比」" /></Stage> },
  ],
});
