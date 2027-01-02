import { signal } from "nsh";

import { Composer, type ComposerFile } from "../../components/chat/Composer";
import { definePage, defineParams } from "../seji";
import { Stage } from "../sketches/stage";

const params = defineParams({
  text: { type: "text", default: "" },
});

/** Live: typing, picking and sending work on the frame itself. */
function Live(props: { text?: string; files?: ComposerFile[]; quote?: string }) {
  const value = signal(props.text ?? "");
  const files = signal<ComposerFile[]>(props.files ?? []);
  const quote = signal(props.quote);
  return <Composer placeholder="跟工作 PA说…" value={value()} files={files()} quote={quote()} onUnquote={() => quote.set(undefined)} onChange={(v) => value.set(v)} onSend={() => value.set("")} onPick={() => {}} onRemove={(k) => files.set(files().filter((f) => f.key !== k))} />;
}

export default definePage({
  title: "Composer",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [720, 160], ...params.frame((p) => <Stage><Live text={p.text} /></Stage>) },
    { id: "typed", title: "Something to send", titleZh: "有话要发", category: "state", size: [720, 160], render: () => <Stage><Live text="周报先别发，等我看完再说" /></Stage> },
    {
      id: "files",
      title: "Files picked",
      titleZh: "带着文件",
      category: "state",
      size: [720, 220],
      render: () => <Stage><Live text="这份也收好" files={[{ key: 1, name: "报价单-C.pdf", note: "正在传" }, { key: 2, name: "合同.docx", note: "没传上", failed: true }]} /></Stage>,
    },
    { id: "quoted", title: "About a message from elsewhere", titleZh: "引用了别处的一条", category: "state", size: [720, 200], render: () => <Stage><Live quote="Ann：报价表今天能给吗？下午我要跟老板过一下，最好带上 B 的交期" /></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [720, 300], render: () => <Stage><Live text={"第一行\n第二行\n第三行\n第四行\n第五行\n第六行\n第七行\n第八行\n第九行：到这里它不再长高，里面滚动"} /></Stage> },
  ],
});
