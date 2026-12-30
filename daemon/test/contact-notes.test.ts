import { afterEach, expect, test } from "bun:test";
import { allDown, answer, lines, type Up, up } from "./up.ts";

afterEach(allDown);

const HOME = "home:work";
const save = (u: Up, name: string) => u.send({ kind: "contact_save", agent: "work", contact: { name, description: "", kind: "person", identities: [] } });
const noteOf = async (u: Up, name: string) => (await u.shows((s) => s.contacts.find((c) => c.name === name), "the contact")).note;
const edit = (u: Up, key: string, ...text: string[]) => u.send({ kind: "memory_edit", project: HOME, edits: text.map((t) => ({ key, index: 0, was: null, text: t })) });

test("an agent is told where to keep what it learns of a contact or a group, and the contact says which note that is", async () => {
  const u = await up();
  await save(u, "小林");
  await save(u, "A/B 100%");
  const { system } = await u.turn();
  for (const said of ["notes/c-<name>.md", "notes/g-<id>.md", "# <name>"]) expect(system).toContain(said);
  expect([await noteOf(u, "小林"), await noteOf(u, "A/B 100%")]).toEqual(["notes/c-小林.md", "notes/c-A%2FB 100%25.md"]);
  const { did } = await u.turn(async (call) => [await call("memory_write", { key: await noteOf(u, "小林"), content: "# 小林\n\n- 周三不在\n" }), await call("memory_write", { key: await noteOf(u, "A/B 100%"), content: "# A/B 100%\n\n- 供货\n" })]);
  expect(did.map((r) => r.ok)).toEqual([true, true]);
  const { notes } = await u.desk.memory(HOME);
  expect(notes.map((n) => n.title).sort()).toEqual(["A/B 100%", "小林"]);
});

test("what the owner writes about a contact is theirs: the agent adds to it, and asks before it changes that; the log tells of the line, and takes it all back", async () => {
  const u = await up();
  await save(u, "小林");
  const key = await noteOf(u, "小林");
  expect(await edit(u, key, "# 小林", "- 对花生过敏")).toEqual({ ok: true });
  const [log] = await u.desk.actions();
  expect(log).toMatchObject({ agent: { id: "work" }, did: { kind: "memory_edit", lines: [{ was: null, text: "- 对花生过敏" }] }, undo: true });
  const { did } = await u.turn(async (call) => [await call("memory_edit", { key, old: "- 对花生过敏", new: "- 对花生过敏\n- 周三不在" }), await call("memory_edit", { key, old: "对花生过敏", new: "什么都吃" })]);
  expect(did.map((r) => r.code ?? r.ok)).toEqual([true, "denied"]);
  expect((await u.desk.memory(HOME)).notes[0]!.lines.filter((l) => l.text.trim()).map((l) => [l.text, l.protected ?? false])).toEqual([["# 小林", true], ["- 对花生过敏", true], ["- 周三不在", false]]);
  await u.turn((call) => call("memory_ask_owner", { key, old: "- 对花生过敏", new: "- 花生可以少吃" }));
  await answer(u, "allow");
  await u.shows(async () => (await lines(u, HOME)).includes(`${key} - 花生可以少吃`), "it is changed");
});

test("a note that was begun by the owner goes when that is undone; one of a contact that was removed stays", async () => {
  const u = await up();
  await save(u, "小林");
  const key = await noteOf(u, "小林");
  await edit(u, key, "# 小林", "- 对花生过敏");
  expect(await u.send({ kind: "action_undo", id: (await u.desk.actions())[0]!.id })).toEqual({ ok: true });
  expect((await u.desk.memory(HOME)).notes).toEqual([]);
  await edit(u, key, "# 小林", "- 对花生过敏");
  expect(await u.send({ kind: "contact_remove", agent: "work", name: "小林" })).toEqual({ ok: true });
  expect(await lines(u, HOME)).toEqual([`${key} # 小林`, `${key} - 对花生过敏`]);
});
