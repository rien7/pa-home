import { FileChip } from "../../components/chat/FileChip";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  name: { type: "text", default: "报价单-B.pdf" },
});

export default definePage({
  title: "FileChip",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [320, 100], ...params.frame((p) => <Stage row card><FileChip name={p.name} /></Stage>) },
    {
      id: "picked",
      title: "Picked, on its way",
      titleZh: "选了，正在传",
      category: "state",
      size: [640, 100],
      render: () => (
        <Stage row card gap={8}>
          <FileChip name="报价单-C.pdf" note="正在传" onRemove={() => {}} />
          <FileChip name="合同.docx" note="没传上" failed onRemove={() => {}} />
          <FileChip name="截图.png" onRemove={() => {}} />
        </Stage>
      ),
    },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [360, 100], render: () => <Stage card><FileChip name="2026 年第四季度三家供应商报价与条款对比（含税，修订第三版）.xlsx" note="正在传" onRemove={() => {}} /></Stage> },
  ],
});
