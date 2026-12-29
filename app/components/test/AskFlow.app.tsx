// A test entry: one AskCard wired through heldAnswer, with a scripted host.
import { mount, View } from "nsh";

import { AskCard } from "../activity/AskCard";
import { heldAnswer } from "../activity/heldAnswer";

function AskFlow() {
  const flow = heldAnswer({
    refused: (o) => o.label.startsWith("拒绝"),
    send: (o, settle) => {
      if (o.label.startsWith("拒绝")) return settle({ state: "done", choice: o.label, refused: true, note: "已告诉它" });
      if (o.typed) return settle({ state: "done", choice: o.label, note: "已转告它" });
      settle({ state: "running", choice: o.label });
      setTimeout(() => settle({ state: "done", choice: o.label, note: "读了 12 封" }), 1000);
    },
  });
  return (
    <View class="flex-1 p-4 bg-background">
      <AskCard
        tone="blue"
        kind="要授权"
        where="工作 PA"
        title="读取邮箱里的发票邮件"
        lead
        free
        options={[{ label: "允许一次", primary: true }, { label: "拒绝" }]}
        answer={flow.answer()}
        note={flow.note()}
        onAnswer={(o) => flow.onAnswer(o)}
        onUndo={flow.onUndo}
      />
    </View>
  );
}

mount(AskFlow);
