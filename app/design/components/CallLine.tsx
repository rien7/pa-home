import { CallLine } from "../../components/activity/CallLine";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  tool: { type: "text", default: "mail.search" },
  title: { type: "text", default: "找上周和设计组的往来" },
  since: { type: "text", default: "12 秒" },
  live: { type: "boolean", default: true },
});

export default definePage({
  title: "CallLine",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [360, 80], ...params.frame((p) => <Stage card><CallLine tool={p.tool} title={p.title} since={p.since || undefined} live={p.live} /></Stage>) },
    {
      id: "states",
      title: "Running and done",
      titleZh: "进行中和做完",
      category: "state",
      size: [360, 120],
      render: () => (
        <Stage card gap={8}>
          <CallLine tool="calendar.find" title="看周四下午谁有空" since="4 秒" live />
          <CallLine tool="mail.draft" title="写好给对方的回复" />
        </Stage>
      ),
    },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [280, 80], render: () => <Stage card><CallLine tool="files.read_many_documents" title="读取「项目往来 / 2026 下半年 / 合同与补充协议」全部文件" since="1 分 40 秒" live /></Stage> },
  ],
});
