import { Text, token } from "nsh";
import { Entry } from "../../components/activity/Entry";
import { CallLine } from "../../components/activity/CallLine";
import { Face } from "../../components/agent/Face";
import { Icon } from "../../components/base/Icon";
import { Glyph } from "../../components/status/Glyph";
import { num, type } from "../../components/theme";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

const time = (t: string) => <Text style={{ ...type.caption, ...num, color: token("muted-foreground") }}>{t}</Text>;

export default definePage({
  title: "Entry",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [480, 100], render: () => <Stage card><Entry first lead={time("14:20")} title="订好了周五的晚饭" sub="山茶小馆 · 19:00 · 两位" tail={<Icon name="reminders" />} /></Stage> },
    {
      id: "list",
      title: "A list: time, glyph, face",
      titleZh: "一列：时间、状态、头像",
      category: "usage",
      size: [480, 280],
      render: () => (
        <Stage card gap={0}>
          <Entry first lead={<Glyph status="live" />} title="整理本周的报销" sub="第 3 步，共 5 步" tail={<Face tone="blue" mood="working" size={18} />}>
            <CallLine tool="mail.search" title="找发票邮件" since="12 秒" live />
          </Entry>
          <Entry lead={<Glyph status="waiting" />} title="要不要替你接受周四的会议" tail={<Face tone="blue" mood="idle" size={18} />} />
          <Entry lead={time("09:30")} title="提醒了你取快递" dim tail={<Face tone="green" mood="idle" size={18} />} />
        </Stage>
      ),
    },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [320, 120], render: () => <Stage card><Entry first lead={time("23:59")} title="把和房东、物业、维修师傅三方关于漏水的全部往来整理成一份时间线" sub="来自 家务 PA · 第 11 步，共 24 步 · 已用 1 小时 40 分" tail={<Icon name="tasks" />} /></Stage> },
  ],
});
