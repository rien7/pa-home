import { Button, IconButton } from "../../components/base/Button";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  label: { type: "text", default: "允许一次" },
  kind: { type: "select", default: "secondary", options: ["primary", "secondary", "outline", "ghost", "danger"] },
  go: { type: "boolean", default: false },
  small: { type: "boolean", default: false },
  grow: { type: "boolean", default: false },
});

export default definePage({
  title: "Button",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [360, 120], ...params.frame((p) => <Stage row><Button label={p.label} kind={p.kind as any} small={p.small} grow={p.grow} go={p.go} /></Stage>) },
    {
      id: "kinds",
      title: "Kinds",
      titleZh: "五种：一条填充的阶梯",
      category: "style",
      size: [560, 120],
      render: () => (
        <Stage row>
          <Button label="允许一次" kind="primary" />
          <Button label="拒绝" kind="secondary" />
          <Button label="换一个" kind="outline" />
          <Button label="稍后" kind="ghost" />
          <Button label="拒绝并停下" kind="danger" />
        </Stage>
      ),
    },
    {
      id: "marks",
      title: "Go, back, new",
      titleZh: "去别处、回去、新建",
      category: "usage",
      size: [480, 120],
      render: () => (
        <Stage row card>
          <Button small kind="ghost" go label="它的设置" />
          <Button small kind="ghost" lead="back" label="项目" />
          <Button small lead="plus" label="接 MCP 服务器" />
        </Stage>
      ),
    },
    { id: "row", title: "Row size, at a line's end", titleZh: "行高：压在行尾", category: "usage", size: [360, 100], render: () => <Stage row card><Button row kind="ghost" label="修改" /><Button row kind="ghost" danger edge="end" label="移除" /></Stage> },
    { id: "disabled", title: "Disabled", titleZh: "不能按", category: "state", size: [360, 120], render: () => <Stage row><Button disabled kind="primary" label="正在存" /><Button disabled label="取消" /></Stage> },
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
    { id: "icon", title: "Icon alone: at a card's head", titleZh: "只有图标：卡片头部", category: "style", size: [360, 100], render: () => <Stage row card><IconButton icon="journal" label="工作 PA · 记录" /><IconButton icon="settings" label="工作 PA · 设置" /></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [360, 120], render: () => <Stage row><Button label="允许读取邮箱「项目往来」文件夹这一次" kind="primary" /></Stage> },
  ],
});
