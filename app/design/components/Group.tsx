import { Text, token } from "nsh";
import { Group, Icon, Row, type } from "../../components";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

const Line = (props: { label: string; first?: boolean }) => (
  <Row first={props.first} onPress={() => {}}>
    <Icon name="memory" size={18} color={token("foreground-secondary")} />
    <Text class="flex-1" style={{ ...type.body, color: token("foreground"), numberOfLines: 1 }}>{props.label}</Text>
  </Row>
);

export default definePage({
  title: "Group",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [390, 640], render: () => <Stage><Group title="它记着的" count={2}><Line label="项目" first /><Line label="记忆" /></Group></Stage> },
    { id: "bare", title: "No title", titleZh: "没有标题", category: "state", size: [390, 120], render: () => <Stage><Group><Line label="备份" first /></Group></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [390, 140], render: () => <Stage><Group title="扩展加的页面，名字很长很长也要放得下，放不下就换行" count={128}><Line label="一个名字特别长的扩展页面，长到这一行怎么也放不下" first /></Group></Stage> },
  ],
});
