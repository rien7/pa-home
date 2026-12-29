import { Text, token, View } from "nsh";
import { Face } from "../../components/agent/Face";
import { Button } from "../../components/base/Button";
import { Row } from "../../components/base/Row";
import { Glyph } from "../../components/status/Glyph";
import { num, type } from "../../components/theme";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  first: { type: "boolean", default: false },
  top: { type: "boolean", default: false },
  dense: { type: "boolean", default: false },
});
const Two = (props: { a: string; b: string }) => (
  <View class="flex-1 gap-1" style={{ minWidth: 0 }}>
    <Text style={{ ...type.body, color: token("foreground") }}>{props.a}</Text>
    <Text style={{ ...type.caption, color: token("muted-foreground") }}>{props.b}</Text>
  </View>
);

export default definePage({
  title: "Row",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [420, 100], ...params.frame((p) => <Stage card><Row first={p.first} top={p.top} dense={p.dense}><Face tone="blue" mood="idle" size={24} /><Two a="读取邮箱里的发票邮件" b="mail.read · 14:02 提出" /><Button small label="允许" /></Row></Stage>) },
    {
      id: "list",
      title: "A list: controls centred, text to the top, dense log",
      titleZh: "一列：带控件居中、文字顶对齐、紧凑日志",
      category: "usage",
      size: [420, 280],
      render: () => (
        <Stage card gap={0}>
          <Row first><Face tone="blue" mood="idle" size={24} /><Two a="读取邮箱里的发票邮件" b="mail.read · 14:02 提出" /><Button small label="允许" /></Row>
          <Row top><View style={{ paddingTop: 3 }}><Glyph status="failed" size={10} /></View><Two a="想替你给对方转账" b="你拒绝了 · 昨天" /></Row>
          <Row dense><Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 56 }}>14:20:11</Text><Glyph status="live" size={10} /><Text style={{ ...type.caption, color: token("foreground") }}>读取第 15 封</Text></Row>
          <Row dense><Text style={{ ...type.caption, ...num, color: token("muted-foreground"), width: 56 }}>14:19:52</Text><Glyph status="done" size={10} /><Text style={{ ...type.caption, color: token("foreground") }}>读取第 14 封</Text></Row>
        </Stage>
      ),
    },
  ],
});
