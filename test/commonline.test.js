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

test("shareCuts keeps parts on their sheets and at their angles' choices, with at most 1 % more material", () => {
  const data = job([{ ...rect("A", 20, 30), copies: 6, angles: [0, 180] }]);
  const layout = { placements: [0, 1, 2, 3, 4, 5].map((c) => ({ id: "A", copy: c, sheet: c >> 2, x: 1 + (c % 4) * 25 + (c % 2 ? 20 : 0), y: c % 2 ? 31 : 1, angle: c % 2 ? 180 : 0, check: "A" })) };
  const r = shareCuts(data, layout);
  assert.ok(r.moves > 0);
  assert.deepEqual(checkLayout(data, r.layout).problems, []);
  r.layout.placements.forEach((p, i) => { assert.ok([0, 180].includes(p.angle)); assert.equal(p.sheet, layout.placements[i].sheet); });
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

/** The LWPOLYLINEs of a DXF on a layer: their length (arcs by their bulges) and how many, open and closed. */
function dxfLines(text, layer) {
  const L = text.split("\r\n"), out = [];
  for (let i = 0; i < L.length - 1; i += 2) {
    if (L[i] !== "0" || L[i + 1] !== "LWPOLYLINE") continue;
    const e = { layer: "", pts: [], closed: false };
    for (let k = i + 2; k < L.length - 1 && L[k] !== "0"; k += 2) {
      const [code, v] = [L[k], L[k + 1]];
      if (code === "8") e.layer = v;
      if (code === "70") e.closed = (Number(v) & 1) === 1;
      if (code === "10") e.pts.push({ x: Number(v), y: 0, b: 0 });
      if (code === "20") e.pts[e.pts.length - 1].y = Number(v);
      if (code === "42") e.pts[e.pts.length - 1].b = Number(v);
    }
    if (e.layer === layer) out.push(e);
  }
  const length = (e) => e.pts.reduce((s, p, k) => {
    if (k === e.pts.length - 1 && !e.closed) return s;
    const q = e.pts[(k + 1) % e.pts.length], c = Math.hypot(q.x - p.x, q.y - p.y);
    if (!p.b) return s + c;
    const sweep = Math.abs(4 * Math.atan(p.b));
    return s + (sweep * c) / (2 * Math.sin(sweep / 2));
  }, 0);
  return { count: out.length, open: out.filter((e) => !e.closed).length, length: out.reduce((s, e) => s + length(e), 0) };
}

test("distance 0: the DXF cuts each shared stretch once, on COMMON, and leaves it out of the parts' outsides", async () => {
  const { toDxf, DXF_LAYERS } = await import("../src/dxf.js");
  // (two rectangles side by side; the second's outline starts in the middle of the shared edge)
  const data = job([rect("A", 40, 30), { ...rect("B", 40, 30), outline: [0, 15, 0, 0, 0, 0, 40, 0, 0, 40, 30, 0, 0, 30, 0] }], 0);
  const layout = [{ id: "A", copy: 0, x: 10, y: 10, check: "A" }, { id: "B", copy: 0, x: 50, y: 10, check: "B" }];
  const text = toDxf(data, layout);
  near(dxfLines(text, DXF_LAYERS.common).length, 30);
  const cut = dxfLines(text, DXF_LAYERS.outside);
  near(cut.length, 280 - 60);
  assert.equal(cut.open, cut.count);
  // (a D shape: its arc is cut whole, its flat side shared with a rectangle)
  const d = job([{ id: "D", copies: 1, w: 20, h: 40, up: "any", check: "D", outline: [0, 0, 1, 0, 40, 0], angles: [0, 180] }, rect("A", 30, 40)], 0);
  const dl = [{ id: "D", copy: 0, x: 40, y: 10, check: "D" }, { id: "A", copy: 0, x: 10, y: 10, check: "A" }];
  const dt = toDxf(d, dl);
  near(dxfLines(dt, DXF_LAYERS.common).length, 40);
  near(dxfLines(dt, DXF_LAYERS.outside).length, 20 * Math.PI + 140 - 40);
  // (with a distance, the outsides stay whole: the cuts are compensated in CAM, COMMON replaces those stretches)
  const wide = job([rect("A", 40, 30)], 0.2);
  const wt = toDxf(wide, [{ id: "A", copy: 0, x: 10, y: 10, check: "A" }, { id: "A", copy: 1, x: 50.2, y: 10, check: "A" }], { blocks: false });
  near(dxfLines(wt, DXF_LAYERS.outside).length, 280);
});

test("shareCuts turns a part half a turn in place when that puts a straight edge against a neighbour's", () => {
  // (a comb: teeth on its right, flat on its left; two side by side, teeth facing flat: only a turn shares)
  const comb = { id: "C", copies: 2, w: 30, h: 50, up: "fixed", check: "C", angles: [0, 180],
    outline: [0, 0, 0, 25, 0, 0, 25, 10, 0, 30, 10, 0, 30, 20, 0, 25, 20, 0, 25, 30, 0, 30, 30, 0, 30, 40, 0, 25, 40, 0, 25, 50, 0, 0, 50, 0] };
  const data = job([comb]);
  const layout = { placements: [{ id: "C", copy: 0, x: 1, y: 1, angle: 0, check: "C" }, { id: "C", copy: 1, x: 31.5, y: 1, angle: 0, check: "C" }] };
  assert.equal(commonLines(data, layout).shared, 0);
  const r = shareCuts(data, layout);
  assert.deepEqual(checkLayout(data, r.layout).problems, []);
  assert.ok(r.layout.placements.some((p) => p.angle === 180));
  near(commonLines(data, r.layout).saved, 50, 1e-3);
});

// ---------------------------------------------------------------- kerf (settings.kerf): shared cuts closer than the distance

test("kerf: edges the kerf apart share a cut and may be closer than the distance; nowhere else", () => {
  const data = job([rect("A", 40, 30)], 2, { kerf: 0.2 });
  const two = (dx, dy = 0) => [{ id: "A", copy: 0, x: 10, y: 10, check: "A" }, { id: "A", copy: 1, x: 50 + dx, y: 10 + dy, check: "A" }];
  // the kerf apart, facing, all along: one shared cut, and the layout is right
  assert.deepEqual(checkLayout(data, two(0.2)).problems, []);
  near(commonLines(data, two(0.2)).shared, 30);
  for (const p of commonLines(data, two(0.2)).sheets[0].paths[0]) near(p.x, 50.1);
  // closer than the kerf, or between the kerf and the distance (nothing shared): too close
  assert.equal(checkLayout(data, two(0.1)).problems.length, 1);
  assert.equal(checkLayout(data, two(1)).problems.length, 1);
  // sharing only 5 mm (under MIN_SHARED): too close
  assert.equal(checkLayout(data, two(0.2, 25)).problems.length, 1);
  // sharing 20 mm, the rest of the edges offset: the corners near the cut are within the distance of it, so right
  assert.deepEqual(checkLayout(data, two(0.2, 10)).problems, []);
  // without commonLine the distance holds everywhere
  const plain = job([rect("A", 40, 30)], 2, { kerf: 0.2, commonLine: false });
  assert.equal(checkLayout(plain, two(0.2)).problems.length, 1);
  // left out, the kerf is the distance (as before)
  const old = job([rect("A", 40, 30)], 2);
  assert.equal(checkLayout(old, two(0.2)).problems.length, 1);
  assert.deepEqual(checkLayout(old, two(2)).problems, []);
  near(commonLines(old, two(2)).shared, 30);
});

test("kerf: a third part's corner closer than the distance, away from the shared cut, is still too close", () => {
  // A and B share their 30 mm sides; C comes within 1 mm of B's far end (no cut shared with it)
  const data = job([rect("A", 40, 30), rect("C", 20, 20, { copies: 1 })], 2, { kerf: 0.2 });
  const base = [{ id: "A", copy: 0, x: 10, y: 10, check: "A" }, { id: "A", copy: 1, x: 50.2, y: 10, check: "A" }];
  assert.deepEqual(checkLayout(data, [...base, { id: "C", x: 92.2, y: 10, check: "C" }]).problems, []);
  assert.equal(checkLayout(data, [...base, { id: "C", x: 91.2, y: 10, check: "C" }]).problems.length, 1);
});

test("kerf: shareCuts lines parts up the kerf apart, and the layout passes", () => {
  const data = job([rect("A", 20, 30)], 2, { kerf: 0.2 });
  const layout = { placements: [{ id: "A", copy: 0, x: 1, y: 1, check: "A" }, { id: "A", copy: 1, x: 24, y: 1, check: "A" }] };
  const r = shareCuts(data, layout);
  assert.ok(r.moves > 0);
  assert.deepEqual(checkLayout(data, r.layout).problems, []);
  const [a, b] = r.layout.placements;
  near(Math.abs(b.x - a.x) - 20, 0.2, 0.003);
  near(commonLines(data, r.layout).saved, 30, 1e-3);
});

test("kerf: must be a number of mm, 0 or more, and needs nest-layout 4", async () => {
  const { parseExport } = await import("../src/format.js");
  const text = (settings, format = FORMAT_ZONES) => JSON.stringify({ format, units: "mm", settings: { sheet: { width: 500, height: 300, margin: 1 }, distance: 2, ...settings }, parts: [rect("A", 40, 30)] });
  assert.equal(parseExport(text({ commonLine: true, kerf: 0.2 })).error, undefined);
  assert.match(parseExport(text({ kerf: -1 })).error, /kerf/);
  assert.match(parseExport(text({ kerf: "0.2" })).error, /kerf/);
  assert.match(parseExport(text({ kerf: 0.2 }, "nest-layout 3")).error, /need/);
});
