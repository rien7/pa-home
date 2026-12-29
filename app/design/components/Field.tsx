import { Field } from "../../components/base/Field";
import { TextField } from "../../components/base/TextField";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

export default definePage({
  title: "Field",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [420, 120], render: () => <Stage><Field label="名字" hint="它会用这个名字和别人说话"><TextField placeholder="比如：工作 PA" label="名字" width={280} /></Field></Stage> },
    { id: "error", title: "Something wrong", titleZh: "填错了", category: "state", size: [420, 120], render: () => <Stage><Field label="工作目录" hint="留空就给它一个自己的" error="没有这个目录"><TextField placeholder="~/work" label="工作目录" value="~/wrok" width={280} /></Field></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [360, 170], render: () => <Stage><Field label="工作目录" error="要一个 daemon 那台电脑上已经有的目录，从 / 或 ~ 写起；这个路径在那台电脑上找不到"><TextField grow placeholder="~/work" label="工作目录" value="/Users/someone/Documents/projects/a-very-long-directory-name" /></Field></Stage> },
  ],
});
