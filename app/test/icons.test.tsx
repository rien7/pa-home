import { expect, test } from "nsh/test";

import { icons } from "../components/base/icon-paths";
import { bend, loopsOf, moves, Player, poseAt, rest, spanOf, type KubaiIcon } from "../components/base/icon-motion";

const all = Object.entries(icons) as [string, KubaiIcon][];

test("every icon has a motion, and is at rest before and after it", () => {
  for (const [name, icon] of all) {
    expect([name, spanOf(icon) > 0]).toEqual([name, true]);
    expect([name, [...rest(icon).values()].some(moves)]).toEqual([name, false]);
    if (!loopsOf(icon)) expect([name, [...poseAt(icon, spanOf(icon)).values()].some(moves)]).toEqual([name, false]);
  }
});

test("the clock's minute hand goes round, the rest of it stays", () => {
  const half = poseAt(icons.now, 200);
  expect(half.get("min")!.rotate).toBeGreaterThan(90);
  expect(half.get("min")!.origin).toEqual([12, 12]);
  expect(half.get("face")).toBeUndefined();
  // A spring: it goes a little past, and settles on a whole turn.
  expect(Math.max(...[300, 400, 500].map((t) => poseAt(icons.now, t).get("min")!.rotate))).toBeGreaterThan(360);
  expect(Math.abs(poseAt(icons.now, 1049).get("min")!.rotate - 360)).toBeLessThan(3);
});

test("a check is drawn on, from nothing to all of it", () => {
  expect(poseAt(icons.check, 0).get("check")!.drawn).toBe(0);
  expect(poseAt(icons.check, 200).get("check")!.drawn).toBeGreaterThan(0.5);
  expect(poseAt(icons.check, 400).get("check")!.drawn).toBe(1);
});

test("hovered, it plays once, to the end even when the pointer leaves", () => {
  const p = new Player(icons.reminders);
  expect(p.position(0)).toBeNull();
  p.hover(true, 1000);
  expect(p.position(1100)).toBe(100);
  p.hover(false, 1200);
  expect(p.position(1500)).toBe(500);
  expect(p.position(1000 + spanOf(icons.reminders))).toBeNull();
});

test("one that goes round goes on while it is hovered, and stops at the end of a round", () => {
  const icon = icons.more;
  const round = spanOf(icon);
  expect(loopsOf(icon)).toBe(true);
  const p = new Player(icon);
  p.hover(true, 0);
  expect(p.position(round * 3 + 10)).toBe(round * 3 + 10);
  p.hover(false, round * 3 + 10);
  expect(p.position(round * 4 - 1)).toBe(round * 4 - 1);
  expect(p.position(round * 4)).toBeNull();
});

test("a bent path keeps its shape where nothing bends it, and is squeezed about its origin where it is", () => {
  const still = rest(icons.projects);
  expect(bend("M6.75 10L17.25 10", { ...poseAt(icons.projects, 0).get("front")!, bendY: 1 })).toBe("M6.75 10L17.25 10");
  expect(still.get("front")).toBeUndefined();
  expect(bend("M6.75 10L17.25 10", { x: 0, y: 0, rotate: 0, scale: 1, scaleX: 1, scaleY: 1, bendX: 1, bendY: 0.5, origin: [12, 21] })).toBe("M6.75 15.5L17.25 15.5");
});
