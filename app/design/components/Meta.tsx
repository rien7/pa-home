import { Label, Meta } from "../../components/base/Words";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

export default definePage({
  title: "Meta & Label",
  frames: [
    { id: "default", title: "Meta and Label", titleZh: "说明和名目", category: "style", size: [380, 130], render: () => <Stage card gap={6}><Label>运行时</Label><Meta>Claude Code · 2.1.296 · 12 月 12 日存的</Meta><Meta wrong>没存成：daemon 没回话</Meta></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [260, 120], render: () => <Stage card gap={6}><Meta one>今天 09:30 加的 · 从「公司笔记本」加的，收回它时一起移除</Meta><Meta>今天 09:30 加的 · 从「公司笔记本」加的，收回它时一起移除</Meta></Stage> },
  ],
});
