import { Back } from "../../components/shell/Back";
import { definePage, defineParams } from "../seji";

const params = defineParams({ label: { type: "text", default: "联系人" } });

export default definePage({
  title: "Back",
  frames: [
    { id: "default", title: "Default", titleZh: "默认", category: "state", size: [360, 80], ...params.frame((p) => <Back label={p.label} />) },
    { id: "worst-case", title: "Worst case", titleZh: "极端内容", category: "content", size: [360, 80], render: () => <Back label="把和房东、物业、维修师傅三方的往来整理成时间线" /> },
  ],
});
