import { Button } from "../../components/base/Button";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  label: { type: "text", default: "允许一次" },
  kind: { type: "select", default: "secondary", options: ["primary", "secondary", "quiet", "danger"] },
  small: { type: "boolean", default: false },
  grow: { type: "boolean", default: false },
});

export default definePage({
  title: "Button",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [360, 120], ...params.frame((p) => <Stage row><Button label={p.label} kind={p.kind as any} small={p.small} grow={p.grow} /></Stage>) },
    {
      id: "kinds",
      title: "Kinds",
      titleZh: "四种",
      category: "style",
      size: [480, 120],
      render: () => (
        <Stage row>
          <Button label="允许一次" kind="primary" />
          <Button label="拒绝" kind="secondary" />
          <Button label="稍后" kind="quiet" />
          <Button label="拒绝并停下" kind="danger" />
        </Stage>
      ),
    },
    {
      id: "small",
      title: "Small, in a card",
      titleZh: "小号，放在卡片里",
      category: "style",
      size: [480, 120],
      render: () => (
        <Stage row card>
          <Button small label="允许一次" kind="primary" />
          <Button small label="山茶小馆 19:00 · 推荐" />
          <Button small label="删掉" kind="danger" />
        </Stage>
      ),
    },
    {
      id: "large",
      title: "Large: at the foot of a phone's screen",
      titleZh: "大号：手机屏底，整宽",
      category: "style",
      size: [390, 220],
      render: () => (
        <Stage>
          <Button large label="连上它" kind="primary" />
          <Button large label="改名字" />
          <Button large label="停止任务" kind="danger" />
        </Stage>
      ),
    },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [360, 120], render: () => <Stage row><Button label="允许读取邮箱「项目往来」文件夹这一次" kind="primary" /></Stage> },
  ],
});
