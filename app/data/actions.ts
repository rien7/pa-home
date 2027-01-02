// How a line of the owner's own log reads. Pure, like `words.ts`.
import type { ActionView, AgentField, AgentSpec, CommandResult, Did, InProject, Settings, Snapshot, Tone } from "../../protocol/src/index.ts";
import { askModeWord, bridgeName, changeWord, levelWord, providerWord, clockWord, dayWord, doesWord, effortWord, hm, languages, lookSaid, modeWord, mountThen, nameThen, privateThen, refusalWord, runtimeName, tierWord, zones } from "./words";

/** A note's line without its bullet. */
const bare = (line: string) => line.replace(/^\s*[-*]\s+/, "");
const quoted = (t: string) => `「${t}」`;

export const toneWord: Record<Tone, string> = { blue: "蓝", green: "绿", violet: "紫", teal: "青", rose: "玫红" };
/** `host`: what an agent was once said to run on, in a log from before protocol 39. */
const fieldName: Record<AgentField | "host", string> = { name: "名字", tone: "颜色", look: "样子", host: "在哪台电脑", runtime: "运行时", model: "模型", effort: "思考强度", serviceTier: "速度", cwd: "工作目录", maxWorkers: "最多几个 worker", approvals: "跑命令、改文件时" };

function fieldValue(f: AgentField | "host", of: Partial<AgentSpec> & { host?: string }, s: Snapshot): string {
  if (f === "runtime") return of.runtime ? runtimeName(s, of.runtime) : "";
  if (f === "tone") return of.tone ? (toneWord[of.tone] ?? of.tone) : "";
  if (f === "look") return lookSaid(of.look);
  if (f === "approvals") return of.approvals ? modeWord[of.approvals].label : "跟着设置";
  if (f === "cwd") return of.cwd ?? "它自己的";
  if (f === "host") return of.host || "没写";
  if (f === "effort") return of.effort ? effortWord(of.effort) : "默认";
  if (f === "serviceTier") return of.serviceTier ? tierWord(of.serviceTier) : "默认";
  return of[f] === undefined ? "默认" : String(of[f]);
}

const settingName: Record<keyof Settings, string> = { timeZone: "时区", language: "agent 用什么话跟你说", notify: "通知", quiet: "安静时段", approvals: "agent 要跑命令、改文件时", backup: "自动备份", keepMessages: "对话留多久", keepRemoved: "移除的 agent 留多久", keepExports: "单个 agent 和项目的存档留多久", sources: "扩展的来源" };

/** How long something is kept, by days; absent: always. */
export const keepWord = (days?: number) => (days === undefined ? "一直留着" : days % 365 === 0 ? `${days / 365} 年` : days === 180 ? "半年" : `${days} 天`);
/** 820 KB, 12.4 MB */
export const bytesWord = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(1)} GB`);

function settingValue(k: keyof Settings, of: Partial<Settings>): string {
  switch (k) {
    case "timeZone":
      return zones.find((z) => z.id === of.timeZone)?.label ?? of.timeZone ?? "跟着电脑";
    case "language":
      return languages.find((l) => l.id === of.language)?.label ?? of.language ?? "跟着对话";
    case "notify":
      return of.notify === false ? "不通知" : "通知你";
    case "quiet":
      return of.quiet ? `${clockWord(of.quiet.from)} 到 ${clockWord(of.quiet.to)}` : "不设";
    case "approvals":
      return modeWord[of.approvals ?? "ask"].label;
    case "backup":
      return of.backup ? `${of.backup.every === "day" ? "每天" : "每周"}，留 ${of.backup.keep} 份` : "不备份";
    case "sources":
      return of.sources?.join("、") ?? "没有";
    default:
      return keepWord(of[k]);
  }
}

const jobWord = { install: "让 daemon 装", login: "登录", logout: "退出登录", upgrade: "让 daemon 升级" } as const;

/** Where something was done: about the owner, in a project, or in the agent's own. */
const placeOf = (d: InProject) => (d.owner ? "「我」" : d.project ? quoted(d.project) : "它自己");

/** What was done, and under it what exactly. */
export function didWord(d: Did, s: Snapshot): { text: string; detail?: string } {
  switch (d.kind) {
    case "answer":
      return { text: `答了${quoted(d.title)}`, detail: d.choice && d.text ? `${d.choice}，还说：${d.text}` : (d.choice ?? d.text) };
    case "revoke_grant":
      return { text: `收回了长期允许的 ${d.what}`, ...(d.worker || d.home || d.owner || d.project ? { detail: [d.worker ? `给它的 worker（${d.worker}）的` : "", d.home || d.owner || d.project ? `只在${placeOf(d)}${d.home ? "那里" : "里"}有效的` : ""].filter(Boolean).join("，") } : {}) };
    case "stop_task":
      return { text: `停下了任务${quoted(d.title)}` };
    case "rule_set":
      return { text: d.on ? `让规则${quoted(d.title)}继续了` : `停下了规则${quoted(d.title)}` };
    case "rule_remove":
      return { text: `删掉了规则${quoted(d.title)}` };
    case "attention_set": {
      const said = [
        d.on === undefined ? "" : d.on ? "打开了关注" : "停下了关注",
        d.level ? `把关注调成了「${levelWord[d.level]}」` : "",
        d.added?.length ? `关注上了${d.added.map((c) => changeWord(s, c)).join("、")}` : "",
        d.removed?.length ? `不再关注${d.removed.map((c) => changeWord(s, c)).join("、")}` : "",
      ].filter(Boolean);
      return { text: `${d.self ? "它自己动手，" : ""}${said.join("，") || "改了关注"}` };
    }
    case "judge_set":
      return { text: d.provider ? `让 ${providerWord[d.provider]} 来判断要不要叫醒 agent` : "不再先判断要不要叫醒 agent" };
    case "memory_edit": {
      const did = d.lines.every((l) => l.text === null) ? "删了" : d.lines.every((l) => l.was === null) ? "写了" : "改了";
      const n = d.lines.length;
      const where = d.owner ? "在「我」里" : d.project ? `在${quoted(d.project)}里` : "";
      return {
        text: `${where}${did}${n > 1 ? ` ${n} ` : "一"}条${where ? "" : "记忆"}`,
        detail: d.lines.map((l) => [l.was, l.text].flatMap((t) => (t === null ? [] : [bare(t)])).join("\n→ ")).join("\n"),
      };
    }
    case "plugin_mount": {
      const where = placeOf(d);
      return { text: `${d.self ? "它自己动手，" : ""}${mountThen(d.on ? `给${where}挂上了` : `从${where}卸下了`, d)}` };
    }
    case "mount_set":
      return { text: privateThen(placeOf(d), d, d.private, true) };
    case "mount_values": {
      const it = mountThen(`${placeOf(d)}的`, d);
      return d.values.length ? { text: nameThen(`改了${it}`, "单独用的值"), detail: d.values.join("、") } : { text: nameThen(`让${it}`, "用回默认的值") };
    }
    case "todo_add":
      return { text: `在${placeOf(d)}的待办里加了一件`, detail: `${d.text}（${doesWord(d.by, d.agent)}）` };
    case "todo_remove":
      return { text: `删了${placeOf(d)}的一件待办`, detail: d.text };
    case "todo_change": {
      const { was, now } = d;
      const words = was.text === now.text ? now.text : `${was.text}\n→ ${now.text}`;
      if (was.done !== now.done) return { text: `把${placeOf(d)}的一件待办标成${now.done ? "做完了" : "还没做完"}`, detail: words };
      return { text: `改了${placeOf(d)}的一件待办`, detail: was.by === now.by && was.agent === now.agent ? words : `${words}（${doesWord(was.by, was.agent)} → ${doesWord(now.by, now.agent)}）` };
    }
    case "owner_update":
      return { text: "改了 agent 怎么叫你", detail: d.was ? `${d.was} → ${d.name}` : d.name };
    case "settings_update":
      return { text: `改了设置：${settingName[d.setting]}`, detail: `${settingValue(d.setting, d.was)} → ${settingValue(d.setting, d.now)}` };
    case "service_set":
      return { text: d.on ? "让 daemon 登录时启动" : "不让 daemon 登录时启动" };
    case "update_install":
      return { text: "更新了应用和 daemon", detail: `${d.from} → ${d.to}` };
    case "device_add":
      return { text: `让${quoted(d.device)}连了进来` };
    case "device_remove":
      return { text: `不让${quoted(d.device)}再连` };
    case "relay_set":
      return { text: `让这台经中继${quoted(d.relay)}连得到` };
    case "relay_off":
      return { text: `不再用中继${quoted(d.relay)}` };
    case "push_target_add":
      return { text: `加了一个手机提醒，经${quoted(d.server)}` };
    case "push_target_remove":
      return { text: `移除了一个手机提醒，原来经${quoted(d.server)}` };
    case "backup_restore":
      return { text: `把${d.owner ? "「我」" : d.project ? quoted(d.project) : "它"}恢复到${dayWord(d.madeAt, s.now)} ${hm(d.madeAt)} 的样子` };
    case "agent_create":
      return { text: d.from ? `照着${quoted(d.from)}建了它` : "建了它" };
    case "template_save":
      return { text: `把它存成模板${quoted(d.template)}` };
    case "template_remove":
      return { text: `删了模板${quoted(d.template)}` };
    case "agent_update":
      return { text: `改了它的${d.fields.map((f) => fieldName[f]).join("、")}`, detail: d.fields.map((f) => `${d.fields.length > 1 ? `${fieldName[f]}：` : ""}${fieldValue(f, d.was, s)} → ${fieldValue(f, d.now, s)}`).join("\n") };
    case "agent_pause":
      return { text: "暂停了它" };
    case "agent_resume":
      return { text: "让它接着运行" };
    case "agent_remove":
      return { text: d.to ? `把它搬到了${quoted(d.to)}` : "移除了它" };
    case "agent_restore":
      return { text: "把它拿了回来" };
    case "bridge_connect":
      return { text: `接上了${bridgeName[d.bridge]}` };
    case "bridge_disconnect":
      return { text: `断开了${bridgeName[d.bridge]}` };
    case "contact_add":
      return { text: `加了联系人${quoted(d.contact)}` };
    case "contact_change":
      return { text: `改了联系人${quoted(d.contact)}` };
    case "contact_remove":
      return { text: `删了联系人${quoted(d.contact)}${d.note ? "，连同记下的关于对方的事" : ""}` };
    case "plugin_add":
      return { text: `加了插件 ${d.plugin}` };
    case "plugin_update":
      return { text: `改了插件 ${d.plugin}` };
    case "plugin_remove":
      return { text: `删了插件 ${d.plugin}` };
    case "plugin_login":
      return { text: `登录了插件 ${d.plugin}` };
    case "plugin_logout":
      return { text: `退出了插件 ${d.plugin} 的登录` };
    case "plugin_set":
      return { text: d.on === undefined ? `改了插件 ${d.plugin} 什么时候问你` : d.on ? `打开了插件 ${d.plugin}` : `关掉了插件 ${d.plugin}`, ...(d.ask ? { detail: askModeWord[d.ask] } : {}) };
    case "package_install":
      return d.was === undefined ? { text: `装了插件 ${d.package}${d.version ? ` ${d.version}` : ""}` } : { text: `更新了插件 ${d.package}`, ...(d.was || d.version ? { detail: `${d.was || "没写版本"} → ${d.version ?? "没写版本"}` } : {}) };
    case "package_remove":
      return { text: `移除了插件 ${d.package}` };
    case "package_set":
      return { text: d.on === undefined ? `改了插件 ${d.package} 的设置` : d.on ? `给它用插件 ${d.package}` : `停用了它的插件 ${d.package}`, ...(d.ask || d.values ? { detail: [d.ask ? askModeWord[d.ask] : "", d.values ? "填了它要的值" : ""].filter(Boolean).join("，") } : {}) };
    case "package_trust":
      return { text: `让插件 ${d.package} 的 ${d.server} 运行` };
    case "package_untrust":
      return { text: `不让插件 ${d.package} 的 ${d.server} 运行了` };
    case "package_code_trust":
      return { text: `批准了插件 ${d.package} 的代码` };
    case "package_code_untrust":
      return { text: `收回了对插件 ${d.package} 的代码的批准` };
    case "project_add":
      return { text: `建了项目${quoted(d.project)}` };
    case "project_change":
      return {
        text: `改了项目${quoted(d.project)}`,
        detail: [d.was ? `原来叫${quoted(d.was)}` : "", d.joined?.length ? `加进来 ${d.joined.join("、")}` : "", d.left?.length ? `去掉 ${d.left.join("、")}` : "", d.cwd ? (d.cwd.now ? `worker 改到 ${d.cwd.now} 干活${d.cwd.was ? `，原来在 ${d.cwd.was}` : ""}` : `worker 不再在 ${d.cwd.was} 干活，回到 agent 自己的目录`) : ""].filter(Boolean).join("\n"),
      };
    case "project_status":
      return { text: `${d.text ? "改了" : "清空了"}${quoted(d.project)}的现状`, detail: d.text || d.was };
    case "project_status_confirm":
      return { text: `说${quoted(d.project)}的现状还是这样`, detail: d.text };
    case "project_archive":
      return { text: `收起了项目${quoted(d.project)}` };
    case "project_restore":
      return { text: `拿回了项目${quoted(d.project)}` };
    case "runtime":
      return { text: `${jobWord[d.job]} ${runtimeName(s, d.runtime)}` };
  }
}

/** The ones that have every word looked for, in what they read as on screen. */
export function findActions(all: ActionView[], said: string, s: Snapshot): ActionView[] {
  const words = said.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return all;
  return all.filter((a) => {
    const w = didWord(a.did, s);
    const text = [a.agent?.name, w.text, w.detail, dayWord(a.at, s.now)].join("\n").toLowerCase();
    return words.every((x) => text.includes(x));
  });
}

export const undoRefused = (r: Extract<CommandResult, { ok: false }>) => (r.code === "changed" ? "没撤销：那之后又变过了，撤不回去" : `没撤销：${refusalWord(r)}`);
