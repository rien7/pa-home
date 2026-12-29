import { Button } from "../../components/base/Button";
import { PageHead } from "../../components/shell/PageHead";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  title: { type: "text", default: "提醒" },
  sub: { type: "text", default: "今天还有 3 件，本周 11 件" },
});

export default definePage({
  title: "PageHead",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [640, 120], ...params.frame((p) => <Stage><PageHead title={p.title} sub={p.sub} /></Stage>) },
    { id: "actions", title: "With actions", titleZh: "带操作", category: "usage", size: [640, 120], render: () => <Stage><PageHead title="联系人" sub="38 人，其中 6 人有自己的 agent"><Button label="添加" /></PageHead></Stage> },
    { id: "worst-case", title: "Worst case, phone width", titleZh: "极端内容，手机宽度", category: "content", size: [360, 200], render: () => <Stage><PageHead title="代表你和别人的 agent 打交道的往来" sub="最近 30 天 1,204 条，其中 7 条等你决定"><Button small label="只看等你的" /></PageHead></Stage> },
  ],
});
