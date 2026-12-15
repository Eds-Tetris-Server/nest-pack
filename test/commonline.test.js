// Common-line cutting: which edges share a cut and what it saves (cases after Nestbolt's common_line tests).
import test from "node:test";
import assert from "node:assert/strict";
import { commonLines, chains, merged } from "../src/commonline.js";
import { FORMAT_ZONES } from "../src/format.js";
import { parsed } from "./helpers.js";

const rect = (id, w, h, extra = {}) => ({
  id, copies: 2, w, h, up: "any", check: `${id}`, outline: [0, 0, 0, w, 0, 0, w, h, 0, 0, h, 0], ...extra,
});
const job = (parts, distance = 0.2, extra = {}) => parsed({
  format: FORMAT_ZONES, units: "mm", settings: { sheet: { width: 500, height: 300, margin: 1 }, distance, commonLine: true, ...extra }, parts,
});
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);

test("two rectangles side by side, the distance apart, share one cut", () => {
  for (const d of [0.2, 1.5, 6.35]) {
    const data = job([rect("A", 40, 30)], d);
    const r = commonLines(data, [
      { id: "A", copy: 0, x: 10, y: 10, check: "A" },
      { id: "A", copy: 1, x: 50 + d, y: 10, check: "A" },
    ]);
    near(r.shared, 30);
    near(r.total, 280);
    near(r.saved, 30);
    assert.equal(r.sheets[0].paths.length, 1);
    // (down the middle between them)
    for (const p of r.sheets[0].paths[0]) near(p.x, 50 + d / 2);
  }
});

test("a gap a little more than the distance still shares; more than 0.01 mm does not", () => {
  const data = job([rect("A", 40, 30)]);
  const at = (gap) => commonLines(data, [
    { id: "A", copy: 0, x: 10, y: 10, check: "A" },
    { id: "A", copy: 1, x: 50 + gap, y: 10, check: "A" },
  ]).shared;
  near(at(0.209), 30);
  near(at(0.2), 30);
  near(at(0.215), 0);
});

test("partial overlap, cut-up edges and the layout's order give the same cuts", () => {
  // (the right edge in six pieces, the left in five, from a start in the middle of one)
  const outline = [0, 5, 0, 0, 0, 0, 40, 0, 0, 40, 5, 0, 40, 10, 0, 40, 15, 0, 40, 20, 0, 40, 25, 0, 40, 30, 0, 0, 30, 0, 0, 25, 0, 0, 20, 0, 0, 15, 0, 0, 10, 0];
  const data = job([rect("A", 40, 30, { outline })]);
  const layout = [
    { id: "A", copy: 0, x: 10, y: 10, check: "A" },
    { id: "A", copy: 1, x: 50.2, y: 20, check: "A" },
  ];
  const r = commonLines(data, layout);
  near(r.shared, 20);
  near(r.saved, 20);
  assert.deepEqual(commonLines(data, [...layout].reverse()).sheets[0].paths, r.sheets[0].paths);
});

test("shorter than 10 mm, holes, the sheet's edge and other sheets don't share", () => {
  const short = job([rect("A", 40, 9.9)]);
  assert.equal(commonLines(short, [
    { id: "A", copy: 0, x: 10, y: 10, check: "A" }, { id: "A", copy: 1, x: 50.2, y: 10, check: "A" },
  ]).shared, 0);
  const data = job([rect("A", 40, 30)]);
  assert.equal(commonLines(data, [
    { id: "A", copy: 0, x: 10, y: 10, check: "A" }, { id: "A", copy: 1, sheet: 1, x: 50.2, y: 10, check: "A" },
  ]).shared, 0);
  // a part in a frame's hole, its edge the distance from the hole's: not shared
  const frame = { id: "F", copies: 1, w: 100, h: 100, up: "any", check: "F", outline: [0, 0, 0, 100, 0, 0, 100, 100, 0, 0, 100, 0], holes: [[20, 20, 0, 20, 80, 0, 80, 80, 0, 80, 20, 0]] };
  const inHole = job([frame, rect("A", 40, 30)], 0.2, { partsInHoles: true });
  const r = commonLines(inHole, [{ id: "F", x: 10, y: 10, check: "F" }, { id: "A", copy: 0, x: 30.2, y: 30.2, check: "A" }]);
  assert.equal(r.shared, 0);
  near(r.total, 400 + 240 + 140);
});

test("arcs are counted in the length but never shared", () => {
  // (two D shapes, flat sides facing: the flat side shares, the round one doesn't)
  const d = { id: "D", copies: 2, w: 20, h: 40, up: "any", check: "D", outline: [0, 0, 1, 0, 40, 0], angles: [0, 180] };
  const data = job([d]);
  const r = commonLines(data, [{ id: "D", copy: 0, x: 30, y: 10, angle: 0, check: "D" }, { id: "D", copy: 1, x: 29.8, y: 50, angle: 180, check: "D" }]);
  near(r.shared, 40);
  near(r.total, 2 * (40 + 20 * Math.PI));
});

test("turned over parts share as well", () => {
  const data = job([rect("A", 40, 30)]);
  const r = commonLines(data, [{ id: "A", copy: 0, x: 10, y: 10, check: "A" }, { id: "A", copy: 1, x: 50.2, y: 10, flip: true, check: "A" }]);
  near(r.shared, 30);
});

test("distance 0: edges that touch share", () => {
  const data = job([rect("A", 40, 30)], 0);
  near(commonLines(data, [{ id: "A", copy: 0, x: 10, y: 10, check: "A" }, { id: "A", copy: 1, x: 50, y: 10, check: "A" }]).shared, 30);
});

test("chains: overlapping lines join, crossings split, fewest paths", () => {
  const P = (x, y) => ({ x, y });
  const out = chains([[P(0, 0), P(20, 0)], [P(15, 0), P(5, 0)], [P(10, -10), P(10, 10)]]);
  assert.equal(out.length, 2);
  const len = out.reduce((s, p) => s + p.slice(1).reduce((t, q, i) => t + Math.hypot(q.x - p[i].x, q.y - p[i].y), 0), 0);
  near(len, 40);
  const loop = chains([[P(0, 0), P(10, 0)], [P(10, 0), P(10, 10)], [P(10, 10), P(0, 10)], [P(0, 10), P(0, 0)], [P(0, 0), P(-10, 0)]]);
  assert.equal(loop.length, 1);
});

test("merged: stretches that touch are one, past the end wraps", () => {
  assert.deepEqual(merged(40, [[10, 20], [20.000002, 39.999995]], 0.01), [[10, 39.999995]]);
  assert.deepEqual(merged(40, [[35, 45]], 0), [[0, 5], [35, 40]]);
});

test("a grid of four squares: four shared cuts, each a side long", () => {
  const data = job([{ ...rect("A", 30, 30), copies: 4 }]);
  const g = 30.2;
  const r = commonLines(data, [0, 1, 2, 3].map((c) => ({ id: "A", copy: c, x: 10 + (c % 2) * g, y: 10 + Math.floor(c / 2) * g, check: "A" })));
  near(r.shared, 120);
  near(r.saved, 120);
  assert.equal(r.sheets[0].paths.length, 4);
});

// ---------------------------------------------------------------- lining parts up (shareCuts)

import { shareCuts } from "../src/commonline.js";
import { checkLayout, lastSheetUse } from "../src/check.js";

test("shareCuts moves a part over so two edges share a cut, and the layout still passes", () => {
  const data = job([rect("A", 20, 30)]);
  const layout = { placements: [{ id: "A", copy: 0, x: 1, y: 1, check: "A" }, { id: "A", copy: 1, x: 22, y: 1, check: "A" }] };
  assert.equal(commonLines(data, layout).shared, 0);
  const r = shareCuts(data, layout);
  assert.ok(r.moves > 0);
  assert.deepEqual(checkLayout(data, r.layout).problems, []);
  near(commonLines(data, r.layout).saved, 30, 1e-3);
  // (the same answer every time)
  assert.deepEqual(shareCuts(data, layout).layout, r.layout);
  // (rounded as layouts are)
  for (const p of r.layout.placements) assert.equal(p.x, Math.round(p.x * 1000) / 1000);
});

test("shareCuts can't cross a no-go zone to share a cut", () => {
  const data = job([rect("A", 20, 30)], 0.2, { keepOut: [{ outline: [21.4, 0, 0, 21.6, 0, 0, 21.6, 300, 0, 21.4, 300, 0] }] });
  const layout = { placements: [{ id: "A", copy: 0, x: 1, y: 1, check: "A" }, { id: "A", copy: 1, x: 22, y: 1, check: "A" }] };
  assert.deepEqual(checkLayout(data, layout).problems, []);
  const r = shareCuts(data, layout);
  assert.equal(r.moves, 0);
  assert.equal(r.layout, layout);
});

test("shareCuts doesn't turn parts, change sheets or use more than 1 % more material", () => {
  const data = job([{ ...rect("A", 20, 30), copies: 6 }]);
  const layout = { placements: [0, 1, 2, 3, 4, 5].map((c) => ({ id: "A", copy: c, sheet: c >> 2, x: 1 + (c % 4) * 25 + (c % 2 ? 20 : 0), y: c % 2 ? 31 : 1, angle: c % 2 ? 180 : 0, check: "A" })) };
  const r = shareCuts(data, layout);
  assert.ok(r.moves > 0);
  assert.deepEqual(checkLayout(data, r.layout).problems, []);
  r.layout.placements.forEach((p, i) => { assert.equal(p.angle, layout.placements[i].angle); assert.equal(p.sheet, layout.placements[i].sheet); });
  const before = lastSheetUse(data, checkLayout(data, layout).placed), after = lastSheetUse(data, checkLayout(data, r.layout).placed);
  assert.ok(after.sheet + after.used <= (before.sheet + before.used) * 1.01 + 1e-9);
});

test("the DXF draws each shared cut once, on COMMON, down the middle", async () => {
  const { toDxf, DXF_LAYERS } = await import("../src/dxf.js");
  const data = job([rect("A", 40, 30)]);
  const layout = [{ id: "A", copy: 0, x: 10, y: 10, check: "A" }, { id: "A", copy: 1, x: 50.2, y: 10, check: "A" }];
  const text = toDxf(data, layout);
  const lines = text.split("\r\n");
  const commons = lines.map((l, i) => (l === DXF_LAYERS.common && lines[i - 1] === "8" ? i : -1)).filter((i) => i >= 0);
  assert.equal(commons.length, 1);
  const xs = [];
  // (code, value pairs from the layer's, up to the next entity)
  for (let i = commons[0] + 1; lines[i] !== "0"; i += 2) if (lines[i] === "10") xs.push(Number(lines[i + 1]));
  assert.deepEqual(xs, [50.1, 50.1]);
  assert.ok(!toDxf(data, layout, { common: false }).split("\r\n").some((l, i, all) => l === DXF_LAYERS.common && all[i - 1] === "8"));
});

test("pack with commonLine: every best and the result have their cuts shared, and pass", async () => {
  const { pack } = await import("../src/index.js");
  const data = job([{ ...rect("A", 60, 40), copies: 8 }], 0.2, {});
  const bests = [];
  const { best } = await pack(data, { maxTries: 2, onBest: (b) => bests.push(b) });
  assert.ok(bests.length && bests.every((b) => b.commonLine && checkLayout(data, b.layout).problems.length === 0));
  assert.deepEqual(best.layout, bests[bests.length - 1].layout);
  assert.ok(commonLines(data, best.layout).saved > 0);
  near(bests[bests.length - 1].commonLine.saved, commonLines(data, best.layout).saved);
});
