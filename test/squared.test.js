// A part without a grain is packed from its smallest box, whatever angle it is drawn at in its Part Studio: a bar drawn
// 10° off gets the quarter turns of its own length, a part drawn square and a round one keep 0, and a grain keeps its
// own angles.
import test from "node:test";
import assert from "node:assert/strict";
import * as sparrow from "../src/sparrow.js";
import { checkLayout } from "../src/check.js";
import { exportOf, parsed, rationalDisc } from "./helpers.js";

/** A w x h bar turned `deg` about its corner, with its box's low corner at (0, 0) as an export has it. */
function bar(id, w, h, deg, extra = {}) {
  const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  const pts = [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => [x * c - y * s, x * s + y * c]);
  const x0 = Math.min(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1]));
  const moved = pts.map(([x, y]) => [+(x - x0).toFixed(6), +(y - y0).toFixed(6)]);
  const W = Math.max(...moved.map((p) => p[0])), H = Math.max(...moved.map((p) => p[1]));
  return { id, copies: 1, w: W, h: H, t: 6, up: "any", check: id, outline: moved.flatMap(([x, y]) => [x, y, 0]), ...extra };
}
const firstAngle = (data, i) => sparrow.request(data, { pass: 1 }).parts[i].angles[0];

test("a part drawn at an angle is packed from its smallest box; square and round parts keep 0", () => {
  sparrow.ready();
  const data = parsed(exportOf([bar("Tilted", 300, 30, 10), bar("Square", 300, 30, 0), rationalDisc()]));
  const a = firstAngle(data, 0);
  assert.ok(Math.abs(a - 80) < 0.5 || Math.abs(a - 350) < 0.5 || Math.abs(a - 170) < 0.5 || Math.abs(a - 260) < 0.5 || Math.abs(a - 10) < 0.5,
    `a quarter turn of -10°, not ${a}`);
  assert.equal(firstAngle(data, 1), 0);
  assert.equal(firstAngle(data, 2), 0);
});

test("a grain keeps its own angles", () => {
  const data = parsed(exportOf([bar("Grain", 300, 30, 10, { angles: [0, 180] })]));
  assert.deepEqual(sparrow.request(data, { pass: 1 }).parts[0].angles, [0, 180]);
});

test("bars drawn 10° off pack like square ones", async () => {
  // eight 250 x 30 bars: square, one column 8 x 30 + 7 x 5 = 275 high fits the 300 x 300 inside the margins; as drawn,
  // 10° off, each box is 251 x 73, and only three would fit
  const settings = { sheet: { width: 310, height: 310, margin: 5 }, distance: 5 };
  const data = parsed(exportOf([bar("Tilted", 250, 30, 10, { copies: 8 })], settings));
  const result = await sparrow.pack(data, { maxTries: 6, seed: 1 });
  const { problems, missing } = checkLayout(data, result.best.layout);
  assert.deepEqual(problems, []);
  assert.deepEqual(missing, []);
  assert.equal(result.best.sheets, 1);
});
