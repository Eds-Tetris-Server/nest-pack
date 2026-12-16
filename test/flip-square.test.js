// A part drawn on a slant is packed from its smallest box (squared, src/sparrow.js); a copy turned over must lie square
// too. A mirror reverses the slant, so turned over across the vertical (as before 0.9.3) it lay at twice the slant:
// 3.3° for bars drawn at 1.655° (and 41.69° for a 45° pass's copy).
import test from "node:test";
import assert from "node:assert/strict";
import { pack } from "../src/index.js";
import { checkLayout } from "../src/check.js";
import { exportOf, parsed } from "./helpers.js";

// a 300 x 40 bar turned 1.655° (as drawn in its Part Studio), its box from the origin
const t = (1.655 * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
const corners = [[0, 0], [300, 0], [300, 40], [0, 40]].map(([x, y]) => [c * x - s * y, s * x + c * y]);
const x0 = Math.min(...corners.map((q) => q[0])), y0 = Math.min(...corners.map((q) => q[1]));
const pts = corners.map(([x, y]) => [x - x0, y - y0]);
const w = Math.max(...pts.map((q) => q[0])), h = Math.max(...pts.map((q) => q[1]));
const bar = { id: "Bar", copies: 8, w, h, t: 3, up: "any", check: "1,2,3", outline: pts.flatMap(([x, y]) => [x, y, 0]) };
const job = parsed(exportOf([bar], { sheet: { width: 1000, height: 600, margin: 10 }, distance: 5 }));

const tilt = (outline) => {
  let L = 0, a = 0;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i], q = outline[(i + 1) % outline.length], l = Math.hypot(q.x - p.x, q.y - p.y);
    if (l > L) { L = l; a = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI; }
  }
  // (off the nearest multiple of 45°: some passes try the 45° steps, from the same squared angle)
  const m = ((a % 45) + 45) % 45;
  return Math.min(m, 45 - m);
};

test("a part drawn on a slant lies square, turned over or not", async () => {
  let flipped = 0;
  for (const seed of [1, 2, 3]) {
    const { best } = await pack(job, { maxTries: 4, seed, push: "left" });
    const check = checkLayout(job, best.layout);
    assert.deepEqual(check.problems, []);
    for (const p of check.placed) {
      assert.ok(tilt(p.outline) < 0.01, `seed ${seed}, copy ${p.copy}${p.flip ? " (turned over)" : ""}: ${tilt(p.outline).toFixed(3)}°`);
      if (best.layout.placements.find((q) => q.copy === p.copy).flip) flipped++;
    }
  }
  assert.ok(flipped > 0, "no copy was turned over: the test shows nothing");
});
