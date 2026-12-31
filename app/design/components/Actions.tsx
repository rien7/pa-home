import { Text, token, View } from "nsh";
import { Action, Actions, Button } from "../../components/base/Button";
import { Row } from "../../components/base/Row";
import { type } from "../../components/theme";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

export default definePage({
  title: "Actions",
  frames: [
    {
      id: "default",
      title: "A toolbar at a row's end",
      titleZh: "行尾的一组：最后的字压在行边上",
      category: "usage",
      size: [520, 140],
      render: () => (
        <Stage card>
          <Row first>
            <View class="flex-1" style={{ minWidth: 0 }}>
              <Text style={{ ...type.body, color: token("foreground") }}>Ann</Text>
              <Text style={{ ...type.caption, color: token("muted-foreground") }}>飞书 · 今天 09:58</Text>
            </View>
            <Actions>
              <Action label="记忆" />
              <Action label="修改" />
              <Action label="移除" tone="danger" />
            </Actions>
          </Row>
          <Row>
            <Text class="flex-1" style={{ ...type.body, color: token("foreground") }}>查资料的</Text>
            <Actions><Action label="删掉" /></Actions>
          </Row>
        </Stage>
      ),
    },
    {
      id: "buttons",
      title: "A page head's: small buttons",
      titleZh: "页头的一组：小按钮",
      category: "usage",
      size: [420, 90],
      render: () => (
        <Stage>
          <Actions buttons>
            <Button small kind="ghost" go label="它的设置" />
            <Button small label="暂停" />
            <Button small kind="danger" label="移除" />
          </Actions>
        </Stage>
      ),
    },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [320, 100], render: () => <Stage card><Actions edge="start"><Action go label="去看看「供应商年审和第二季度的报价对比」" /><Action label="还是这样" /></Actions></Stage> },
  ],
});
