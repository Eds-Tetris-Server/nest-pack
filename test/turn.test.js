// A sheet taller than wide is packed along its long edge: the parts sit along its bottom (from its right-hand corner:
// the engine's start corner, turned), the offcut is at the top,
// and every layout comes back on the sheet as the export has it (checked against the export itself).
import test from "node:test";
import assert from "node:assert/strict";
import { pack } from "../src/engine.js";
import { checkLayout, lastSheetUse } from "../src/check.js";
import { turnData, turnBack } from "../src/turn.js";
import { exportOf, lPart, parsed, wavePart } from "./helpers.js";
import { FORMAT_ZONES } from "../src/format.js";

const square = (id, s, extra = {}) => ({
  id, copies: 1, w: s, h: s, t: 6, up: "fixed", check: `${id},${s}`, outline: [0, 0, 0, s, 0, 0, s, s, 0, 0, s, 0], ...extra,
});

async function lastBest(data, options = {}) {
  let best = null;
  await pack(data, { maxTries: 4, seed: 1, onBest: (b) => { best = b; }, ...options });
  return best;
}

test("a tall sheet is filled along its long edge: parts along the bottom, the offcut at the top", async () => {
  // (two squares side by side along the bottom, not one on top of the other at the left as a wide sheet's packing would)
  const data = parsed(exportOf([square("A", 100, { copies: 2 })], { sheet: { width: 300, height: 1000, margin: 0 }, distance: 0 }));
  const best = await lastBest(data);
  assert.ok(best, "a layout");
  const { problems, placed } = checkLayout(data, best.layout);
  assert.deepEqual(problems, []);
  assert.equal(placed.length, 2);
  assert.deepEqual(best.layout.settings.sheet, { width: 300, height: 1000, margin: 0 }, "the export's sheet, not the turned one");
  assert.ok(Math.max(...placed.map((p) => p.box.y1)) <= 100.5, "one row along the bottom");
  const use = lastSheetUse(data, placed);
  assert.ok(Math.abs(use.free - 900) < 0.5, `900 mm free at the top, not ${use.free}`);
});

test("a wide sheet is packed as before", async () => {
  const data = parsed(exportOf([square("A", 100, { copies: 2 })], { sheet: { width: 1000, height: 300, margin: 0 }, distance: 0 }));
  const best = await lastBest(data);
  const { problems, placed } = checkLayout(data, best.layout);
  assert.deepEqual(problems, []);
  assert.ok(Math.max(...placed.map((p) => p.box.x1)) <= 100.5, "one column at the left");
  assert.equal(turnData(data), data);
});

test("on a tall sheet, grain angles, turning over, curves and no-go zones all hold", async () => {
  const keepOut = [{ outline: [0, 0, 0, 150, 0, 0, 150, 150, 0, 0, 150, 0] }];
  const data = parsed({ ...exportOf(
    [square("G", 80, { angles: [0, 180] }), lPart({ copies: 2, up: "any" }), wavePart()],
    { sheet: { width: 400, height: 900, margin: 10 }, distance: 5, grain: "height", keepOut },
  ), format: FORMAT_ZONES });
  const best = await lastBest(data);
  const { problems, placed } = checkLayout(data, best.layout);
  assert.deepEqual(problems, []);
  assert.equal(placed.length, data.parts.reduce((n, p) => n + p.copies, 0));
  for (const p of placed.filter((q) => q.id === "G")) assert.ok([0, 180].includes(p.angle), `G at ${p.angle}`);
  assert.equal(turnData(data).settings.grain, "width");
  assert.deepEqual(turnData(data).parts[0].angles, [270, 90]);
});

test("turning back is the inverse of the turn", () => {
  const data = parsed(exportOf([square("A", 50)], { sheet: { width: 300, height: 1000, margin: 0 }, distance: 0 }));
  // A point of the export's sheet at (x, y) is at (y, 300 - x) when turned; an angle a there is a - 90.
  assert.deepEqual(turnBack({ id: "A", copy: 0, sheet: 0, x: 700, y: 250, angle: 0 }, data), { id: "A", copy: 0, sheet: 0, x: 50, y: 700, angle: 90 });
});
