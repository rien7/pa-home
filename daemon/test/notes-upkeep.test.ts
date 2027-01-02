import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { makePlace } from "./place.ts";
import { allDown, down, up } from "./up.ts";

afterEach(allDown);

/** What the owner is shown of the agent's own notes, and whether the agent was told of anything in 记忆整理. */
const upkeep = async (u: Awaited<ReturnType<typeof up>>) => {
  // Time for the idle point after the turn, where a hint would go out.
  await Bun.sleep(300);
  const s = await u.see();
  return { findings: s.memory.find((m) => m.agent === "work")?.findings, hinted: s.streams.some((x) => x.agent === "work" && x.id.startsWith("memory:")) };
};

test("the same heading, source line or line with another number in several notes is nothing to look at, and the agent is told nothing", async () => {
  const u = await up();
  await u.turn(async (call) => {
    for (const [key, rent] of [["notes/a.md", 3000], ["notes/b.md", 3200], ["notes/c.md", 3000]] as const) await call("memory_write", { key, content: `## 来源\n- 来源：和主人的对话\n- 房租 ${rent} 元，每月五号前交\n` });
  });
  expect(await upkeep(u)).toEqual({ findings: 0, hinted: false });
});

test("a note of its own that went stale is for the owner to look at: the agent is not told of it", async () => {
  const place = makePlace();
  const a = await up(place);
  await a.turn((call) => call("memory_write", { key: "notes/rent.md", content: "- 房租每月五号前交\n" }));
  await down(a);
  // Its own notes are in its own database.
  const db = new Database(join(place.dir, "agents", "work", "agent.db"));
  db.query("update memory_doc set updated_at = ? where space = 'work'").run(new Date(Date.now() - 100 * 86_400_000).toISOString());
  db.close();
  const b = await up(place);
  expect((await b.desk.memory("home:work")).findings.map((f) => [f.kind, f.path])).toEqual([["stale", "notes/rent.md"]]);
  await b.turn();
  expect(await upkeep(b)).toEqual({ findings: 1, hinted: false });
});
