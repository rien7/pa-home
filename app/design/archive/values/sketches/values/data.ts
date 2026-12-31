// Synthetic: one agent's plugins as the options draw them, in the shapes the
// protocol already has (names of values kept, never what they are; values of a
// project's own; how each part stands). Mirrors data/fixture.ts ownValuesWrong.

/** How one value stands, in one place. `kept`: there, not shown. `missing`: required and not given. `usual`: that place has none of its own, so the usual one is used. `lost`: it cannot be read, or was for another address: given again before it is used. `wrong`: there, but what it reached said no. */
export type ValueState = "kept" | "missing" | "usual" | "lost" | "wrong";

export type Place = { id: string; name: string; private?: boolean };
export type Value = { name: string; secret: boolean; required?: boolean; note?: string; /** By place id; "" is where it has no project. */ at: Record<string, { state: ValueState; detail?: string; shown?: string }> };
export type Part = { name: string; line: string; status: "ok" | "wait" | "failed"; act?: string };
export type Plugin = {
  id: string;
  name: string;
  kind: "package" | "server";
  at?: string;
  line: string;
  status: "ok" | "wait" | "failed";
  parts: Part[];
  values: Value[];
  ask: "writes" | "always" | "never";
  hangs: Place[];
  /** One more thing it waits for, in a word (the row's tag). */
  wants?: string;
};

export const HOME: Place = { id: "home", name: "它自己" };
export const BIDS: Place = { id: "p-bids", name: "供应商年审", private: true };

export const plugins: Plugin[] = [
  {
    id: "field-notes",
    name: "field-notes",
    kind: "package",
    line: "有 3 个工具，1 样要你看一下",
    status: "wait",
    parts: [
      { name: "web", line: "接着，3 个工具", status: "ok" },
      { name: "local（只给「供应商年审」）", line: "要在 daemon 那台电脑上运行程序，你看过才让它跑", status: "wait", act: "看看它要运行什么" },
    ],
    values: [
      { name: "FIELD_KEY", secret: true, required: true, note: "野外笔记服务的密钥", at: { "": { state: "missing" }, "p-bids": { state: "kept" } } },
      { name: "Units", secret: false, at: { "": { state: "kept", shown: "公制" }, "p-bids": { state: "usual" } } },
    ],
    ask: "writes",
    hangs: [HOME, BIDS],
    wants: "要填 1 项",
  },
  {
    id: "tracker",
    name: "tracker",
    kind: "server",
    at: "https://mcp.example.com/tracker",
    line: "接着，7 个工具",
    status: "failed",
    parts: [],
    values: [
      { name: "X-Key", secret: true, at: { "": { state: "kept" }, "p-bids": { state: "wrong", detail: "HTTP 403: this key is of another team" } } },
      { name: "X-Team", secret: false, at: { "": { state: "kept", shown: "ops" }, "p-bids": { state: "usual" } } },
    ],
    ask: "writes",
    hangs: [HOME, BIDS],
    wants: "1 项不管用",
  },
  {
    id: "notes",
    name: "notes",
    kind: "server",
    at: "npx -y @example/notes-server ~/Notes",
    line: "接着，12 个工具",
    status: "ok",
    parts: [],
    values: [],
    ask: "writes",
    hangs: [],
  },
];

export const byId = (id: string) => plugins.find((p) => p.id === id)!;

/** What a state says, in a word. */
export const stateWord: Record<ValueState, string> = { kept: "存着", missing: "还没填", usual: "跟平时一样", lost: "要重新填", wrong: "不管用" };
export const askWord = { writes: "会改东西的先问你", always: "每次都先问你", never: "不用问你" } as const;
