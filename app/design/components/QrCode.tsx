import { QrCode } from "../../components/base/QrCode";
import { definePage } from "../seji";
import { Stage } from "../sketches/stage";

export default definePage({
  title: "QrCode",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [260, 260], render: () => <Stage><QrCode text="https://example.com/start?code=synthetic" label="示例二维码" /></Stage> },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [260, 260], render: () => <Stage><QrCode text={`https://example.com/start?code=${"synthetic-".repeat(20)}`} label="很长的二维码" /></Stage> },
  ],
});
