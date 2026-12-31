// Ways through the app that several tests take.

type App = { press(target: string): Promise<void>; count(target: string): number; layout(target: string): { x: number } | null };

/** To one of an agent's things the way the owner goes: its face at the top, its settings, the row. */
export async function viaSettings(app: App, agent: string, row: string) {
  await app.press(`${agent} >> nth=0`);
  await app.press(`${agent} · 设置`);
  // The sidebar may have a row of the same name: the settings' is the one furthest right.
  const at = [...Array(app.count(row)).keys()].sort((a, b) => (app.layout(`${row} >> nth=${b}`)?.x ?? -1) - (app.layout(`${row} >> nth=${a}`)?.x ?? -1))[0] ?? 0;
  await app.press(`${row} >> nth=${at}`);
}

/** To every agent's use and every account's limits: from an agent's record, its numbers, its account. */
export async function toUsage(app: App, agent = "工作 PA") {
  await app.press(`${agent} >> nth=0`);
  await app.press(`${agent} · 记录`);
  await app.press("统计");
  await app.press("用量");
}
