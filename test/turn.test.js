// A sheet taller than wide is packed along its long edge: the parts sit along its bottom (from its right-hand corner:
// the engine's start corner, turned), the offcut is at the top,
// and every layout comes back on the sheet as the export has it (checked against the export itself).
import test from "node:test";
import assert from "node:assert/strict";
import { pack } from "../src/engine.js";
import { checkLayout, lastSheetUse } from "../src/check.js";
import { turnData, turnBack, turnPlacement, turnsOf } from "../src/turn.js";
import { exportOf, lPart, parsed, wavePart } from "./helpers.js";
import { FORMAT, FORMAT_ZONES, parseExport } from "../src/format.js";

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

// settings.freeSide: the side of the last sheet kept clear. The parts are pressed toward the side opposite it.
const sides = { right: 0, top: 1, left: 2, bottom: 3 };
const withSide = (sheet, side, parts = [square("A", 100, { copies: 3 })]) =>
  parsed({ ...exportOf(parts, { sheet, distance: 0, ...(side ? { freeSide: side } : {}) }), format: FORMAT_ZONES });

for (const [side, k] of Object.entries(sides)) {
  for (const sheet of [{ width: 1000, height: 600, margin: 10 }, { width: 600, height: 1000, margin: 10 }]) {
    test(`freeSide "${side}" on a ${sheet.width} x ${sheet.height} sheet: the parts lie against the other side`, async () => {
      const data = withSide(sheet, side);
      assert.equal(turnsOf(data), k);
      const best = await lastBest(data);
      const { problems, placed } = checkLayout(data, best.layout);
      assert.deepEqual(problems, []);
      assert.equal(placed.length, 3);
      assert.deepEqual(best.layout.settings, data.settings, "the export's settings, freeSide included");
      const { width: W, height: H, margin: m } = sheet;
      // (three 100 mm squares need at most 300 mm along the sheet from the far side, and leave the rest clear)
      const reach = {
        right: Math.max(...placed.map((p) => p.box.x1)) - m,
        left: W - m - Math.min(...placed.map((p) => p.box.x0)),
        top: Math.max(...placed.map((p) => p.box.y1)) - m,
        bottom: H - m - Math.min(...placed.map((p) => p.box.y0)),
      }[side];
      assert.ok(reach <= 300.5, `the parts reach ${reach} mm from the ${side === "right" ? "left" : side === "left" ? "right" : side === "top" ? "bottom" : "top"}`);
      const use = lastSheetUse(data, placed);
      const across = side === "right" || side === "left" ? W : H;
      assert.ok(Math.abs(use.free - (across - 2 * m - reach)) < 0.5, `free ${use.free}`);
    });
  }
}

test("each turn of a placement is undone by turning back, for every side", () => {
  for (const side of Object.keys(sides)) {
    const data = withSide({ width: 700, height: 400, margin: 0 }, side);
    const p = { id: "A", copy: 0, sheet: 0, x: 123, y: 45, angle: 30 };
    const there = turnPlacement(p, data);
    const back = turnBack(there, data);
    assert.ok(Math.abs(back.x - p.x) < 1e-9 && Math.abs(back.y - p.y) < 1e-9 && Math.abs(back.angle - p.angle) < 1e-9, `${side}: ${JSON.stringify(back)}`);
    const turned = turnData(data);
    assert.equal(turnsOf(turned), 0, `${side}: the turned job is not turned again`);
    const odd = sides[side] % 2 === 1;
    assert.deepEqual(turned.settings.sheet, odd ? { width: 400, height: 700, margin: 0 } : { width: 700, height: 400, margin: 0 });
  }
});

test("freeSide needs nest-layout 4 and one of the four sides", () => {
  const base = exportOf([square("A", 100)], { sheet: { width: 1000, height: 600, margin: 0 }, distance: 0 });
  assert.match(parseExport({ ...base, format: FORMAT, settings: { ...base.settings, freeSide: "top" } }).error, /nest-layout 4/);
  assert.match(parseExport({ ...base, format: FORMAT_ZONES, settings: { ...base.settings, freeSide: "up" } }).error, /side to keep free/);
  assert.ok(parseExport({ ...base, format: FORMAT_ZONES, settings: { ...base.settings, freeSide: "bottom" } }).data);
});
