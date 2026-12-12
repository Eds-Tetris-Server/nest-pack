// toDxf: the layout as a DXF to cut from. Exact curves, moved as FORMAT.md's placing rules say, every loop closed.
import test from "node:test";
import assert from "node:assert/strict";
import { parseExport, splineAt, toDxf, DXF_LAYERS } from "../src/index.js";
import { exportOf, wavePart, rationalDisc, cornerPart, lPart } from "./helpers.js";
import { clampSpline } from "../src/dxf.js";

/** The entities of a DXF text: { type, layer, codes: [[code, value], ...] }. */
function entities(text) {
  const lines = text.split("\r\n");
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([+lines[i], lines[i + 1]]);
  const start = pairs.findIndex(([c, v], i) => c === 2 && v === "ENTITIES" && pairs[i - 1][1] === "SECTION");
  const out = [];
  for (let i = start + 1; pairs[i][1] !== "ENDSEC"; i++) {
    if (pairs[i][0] === 0) out.push({ type: pairs[i][1], codes: [] });
    else out[out.length - 1].codes.push(pairs[i]);
  }
  for (const e of out) e.layer = e.codes.find(([c]) => c === 8)[1];
  return out;
}
const all = (e, code) => e.codes.filter(([c]) => c === code).map(([, v]) => +v);
/** A polyline's vertices { x, y, b }. */
function vertices(e) {
  const out = [];
  for (const [c, v] of e.codes) {
    if (c === 10) out.push({ x: +v, y: 0, b: 0 });
    else if (c === 20) out[out.length - 1].y = +v;
    else if (c === 42) out[out.length - 1].b = +v;
  }
  return out;
}
const near = (a, b, tol = 1e-6) => Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;
const dataOf = (parts, settings) => parseExport(exportOf(parts, settings)).data;
const at = (part, extra) => ({ id: part.id, copy: 0, sheet: 0, check: part.check, ...extra });
// (every copy's loops written out, no sheet edges: what the tests below look at)
const FLAT = { blocks: false, frame: false };

test("toDxf: placed as FORMAT.md's table says, flipped arcs turn the other way", () => {
  // FORMAT.md's check table: a part 200 wide, its corner (200, 60)
  const box = { id: "Box", copies: 4, w: 200, h: 60, t: 6, up: "any", check: "1,2,3", outline: [0, 0, 0, 200, 0, 0, 200, 60, 0, 0, 60, 0.5] };
  const settings = { sheet: { width: 2000, height: 2000, margin: 0 }, distance: 1 };
  const data = dataOf([box], settings);
  const cases = [[{ x: 270, y: 10 }, { x: 470, y: 70 }], [{ x: 270, y: 10, flip: true }, { x: 270, y: 70 }],
    [{ x: 265, y: 215, angle: 180 }, { x: 65, y: 155 }], [{ x: 100, y: 50, angle: 90, flip: true }, { x: 40, y: 50 }]];
  for (const [place, corner] of cases) {
    // (moved well inside the sheet; the table's points move with it)
    const shift = { x: place.x + 600, y: place.y + 600 };
    const [poly] = entities(toDxf(data, [at(box, { ...place, ...shift })], FLAT));
    assert.equal(poly.type, "LWPOLYLINE");
    assert.equal(all(poly, 70)[0], 1, "closed");
    const v = vertices(poly);
    assert.ok(v.some((p) => near(p, { x: corner.x + 600, y: corner.y + 600 })), JSON.stringify(place));
    // the arc from (0, 60) back to (0, 0): bulge 0.5, or -0.5 turned over
    assert.equal(v[3].b, place.flip ? -0.5 : 0.5);
  }
});

test("toDxf: splines stay splines, rational ones keep their weights, every loop closes", () => {
  const data = dataOf([wavePart({ copies: 1 }), rationalDisc({ copies: 1 }), cornerPart()]);
  const parts = new Map(data.parts.map((p) => [p.id, p]));
  const layout = [at(parts.get("Wave"), { x: 10, y: 10 }), at(parts.get("Disc"), { x: 300, y: 300, angle: 30, flip: true }),
    at(parts.get("Humps"), { x: 500, y: 100, angle: 90 })];
  const es = entities(toDxf(data, layout, FLAT));
  const splines = es.filter((e) => e.type === "SPLINE");
  assert.equal(splines.length, 1 + 1 + 4 + 1, "the wave, the periodic hole, four quarters, the humps");
  const disc = splines.filter((e) => all(e, 41).length);
  assert.equal(disc.length, 4);
  for (const e of disc) assert.equal(all(e, 70)[0] & 4, 4, "rational");
  // every spline clamped (the periodic hole too): its first and last degree + 1 knots the same
  for (const e of splines) {
    const k = all(e, 40), p = all(e, 71)[0];
    assert.ok(k.slice(0, p + 1).every((v) => v === k[0]) && k.slice(-p - 1).every((v) => v === k[k.length - 1]), "clamped");
    assert.equal(all(e, 70)[0] & 3, 0, "no closed or periodic flag");
  }
  const hole = splines.find((e) => e.layer === DXF_LAYERS.inside), hx = all(hole, 10), hy = all(hole, 20);
  assert.ok(near({ x: hx[0], y: hy[0] }, { x: hx[hx.length - 1], y: hy[hy.length - 1] }), "the periodic hole closes");
  // The pieces of each outline meet end to end: a spline's ends are the loop's own points (snapped), polylines carry on.
  const ends = (e) => {
    if (e.type === "LWPOLYLINE") { const v = vertices(e); return [v[0], v[v.length - 1]]; }
    const xs = all(e, 10), ys = all(e, 20);
    return [{ x: xs[0], y: ys[0] }, { x: xs[xs.length - 1], y: ys[ys.length - 1] }];
  };
  const pieces = es.filter((e) => e.layer === DXF_LAYERS.outside && !(e.type === "LWPOLYLINE" && all(e, 70)[0] === 1));
  for (const e of pieces) {
    const [, end] = ends(e);
    assert.ok(pieces.some((f) => f !== e && near(ends(f)[0], end)), `${e.type} ends where another piece starts`);
  }
});

test("toDxf: splineTolerance writes splines as points within it", () => {
  const data = dataOf([cornerPart()]);
  const humps = data.parts[0];
  const es = entities(toDxf(data, [at(humps, { x: 100, y: 100 })], { ...FLAT, splineTolerance: 0.01 }));
  assert.deepEqual(es.map((e) => e.type), ["LWPOLYLINE", "LWPOLYLINE"]);
  const curve = es.map(vertices).sort((a, b) => b.length - a.length)[0];   // (the other is the straight run back)
  assert.ok(curve.length > 8);
  for (let i = 0; i <= 20; i++) {
    const p = splineAt(humps.outline[2], i / 20), q = { x: p.x + 100, y: p.y + 100 };
    const d = Math.min(...curve.slice(1).map((b, k) => {
      const a = curve[k], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(q.x - a.x - t * dx, q.y - a.y - t * dy);
    }));
    assert.ok(d <= 0.0101, `${d} mm off the curve`);
  }
});

test("toDxf: sheets side by side, or one; frame, zones and labels on their own layers; refuses a broken layout", () => {
  const settings = { sheet: { width: 400, height: 300, margin: 10 }, distance: 5, keepOut: [{ outline: [0, 0, 0, 50, 0, 0, 50, 50, 0, 0, 50, 0] }] };
  const data = parseExport({ ...exportOf([lPart({ copies: 2 })], settings), format: "nest-layout 4" }).data;
  const L = data.parts[0];
  const layout = { placements: [at(L, { x: 100, y: 100 }), at(L, { copy: 1, sheet: 1, x: 100, y: 100 })] };
  const both = entities(toDxf(data, layout, { blocks: false, zones: true, labels: true, gap: 50 }));
  const xs = (layer) => both.filter((e) => e.layer === layer).map((e) => Math.min(...vertices(e).map((v) => v.x)));
  assert.deepEqual(xs(DXF_LAYERS.outside), [100, 550]);
  assert.deepEqual(xs(DXF_LAYERS.sheet), [0, 450]);
  assert.equal(xs(DXF_LAYERS.zones).length, 2);
  assert.deepEqual(both.filter((e) => e.type === "TEXT").map((e) => e.codes.find(([c]) => c === 1)[1]), ["L", "L"]);
  const one = entities(toDxf(data, layout, { ...FLAT, sheet: 1 }));
  assert.deepEqual(one.map((e) => [e.layer, Math.min(...vertices(e).map((v) => v.x))]), [[DXF_LAYERS.outside, 100]]);
  assert.throws(() => toDxf(data, [at(L, { x: 100, y: 100 }), at(L, { copy: 1, x: 105, y: 100 })]), /can't be cut/);
  // numbers as plain decimals, unique handles, and the end of file
  const text = toDxf(data, layout, { labels: true });
  assert.ok(!/e[+-]\d/.test(text) && !/\r\n-0\r\n/.test(text));
  const lines = text.split("\r\n"), handles = [];
  for (let i = 0; i + 1 < lines.length; i += 2) if (lines[i] === "5" || lines[i] === "105") handles.push(lines[i + 1]);
  assert.equal(new Set(handles).size, handles.length);
  assert.ok(text.endsWith("0\r\nEOF\r\n"));
});

test("clampSpline: the same curve, clamped, for periodic and rational splines", () => {
  const hole = wavePart().holes[0][2];
  const tilted = { ...rationalDisc().outline[2], knots: [-0.5, -0.25, 0, 1, 1.5, 2] };   // unclamped at both ends
  tilted.weights = [1, 0.6, 1.3];
  for (const sp of [hole, tilted, cornerPart().outline[2]]) {
    const c = clampSpline(sp);
    assert.equal(c.knots.length, c.points.length / 2 + c.degree + 1);
    for (let i = 0; i <= 40; i++) {
      const p = splineAt(sp, i / 40), q = splineAt(c, i / 40);
      assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 1e-9, `${i / 40}: ${JSON.stringify([p, q])}`);
    }
    const end = splineAt(sp, 0);
    assert.ok(Math.hypot(c.points[0] - end.x, c.points[1] - end.y) < 1e-9, "starts on its first control point");
  }
});

/** The BLOCKS section's blocks: name -> their entities, as entities() gives them. */
function blocksOf(text) {
  const lines = text.split("\r\n"), pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([+lines[i], lines[i + 1]]);
  const out = new Map();
  let name = null, list = null, cur = null;
  for (const [c, v] of pairs) {
    if (c === 0 && v === "BLOCK") { name = null; list = []; cur = null; continue; }
    if (c === 0 && v === "ENDBLK") { if (name && !name.startsWith("*")) out.set(name, list); list = null; continue; }
    if (!list) continue;
    if (c === 0) { cur = { type: v, codes: [] }; list.push(cur); continue; }
    if (cur) cur.codes.push([c, v]);
    else if (c === 2) name = v;
  }
  for (const es of out.values()) for (const e of es) e.layer = e.codes.find(([c]) => c === 8)[1];
  return out;
}

test("toDxf blocks: a part once (turned over in another), its copies INSERTs; the same drawing as written out", () => {
  const data = dataOf([wavePart({ copies: 3 }), rationalDisc({ copies: 2 }), lPart({ copies: 2 })]);
  const P = new Map(data.parts.map((p) => [p.id, p]));
  const layout = [at(P.get("Wave"), { x: 10, y: 10 }), at(P.get("Wave"), { copy: 1, x: 400, y: 150, angle: 123, flip: true }),
    at(P.get("Wave"), { copy: 2, sheet: 1, x: 20, y: 300, angle: 270 }), at(P.get("Disc"), { x: 300, y: 330, angle: 30, flip: true }),
    at(P.get("Disc"), { copy: 1, x: 650, y: 400 }), at(P.get("L"), { x: 700, y: 30, angle: 90 }), at(P.get("L"), { copy: 1, sheet: 1, x: 500, y: 300 })];
  const text = toDxf(data, layout, { frame: false });
  const blocks = blocksOf(text), inserts = entities(text);
  assert.deepEqual(inserts.map((e) => e.type), Array(7).fill("INSERT"));
  assert.equal(blocks.size, 5, "Wave, Wave turned over, Disc, Disc turned over, L");
  // each INSERT's block, turned and moved, gives the entities the written-out drawing has, point for point
  const key = (e, move) => {
    const xs = all(e, 10), ys = all(e, 20);
    return [e.type, e.layer, all(e, 42).join(), all(e, 40).join(), all(e, 41).join(),
      xs.map((x, i) => { const p = move(x, ys[i]); return `${p.x.toFixed(4)},${p.y.toFixed(4)}`; }).join(" ")].join("|");
  };
  const expanded = inserts.flatMap((ins) => {
    const name = ins.codes.find(([c]) => c === 2)[1], [x] = all(ins, 10), [y] = all(ins, 20), a = ((all(ins, 50)[0] || 0) * Math.PI) / 180;
    return blocks.get(name).map((e) => key(e, (px, py) => ({ x: px * Math.cos(a) - py * Math.sin(a) + x, y: px * Math.sin(a) + py * Math.cos(a) + y })));
  }).sort();
  const flat = entities(toDxf(data, layout, FLAT)).map((e) => key(e, (x, y) => ({ x, y }))).sort();
  assert.equal(expanded.length, flat.length);
  assert.deepEqual(expanded, flat);
  // unique handles there too, and the sheet edges by default
  const lines = text.split("\r\n"), handles = [];
  for (let i = 0; i + 1 < lines.length; i += 2) if (lines[i] === "5" || lines[i] === "105") handles.push(lines[i + 1]);
  assert.equal(new Set(handles).size, handles.length);
  assert.equal(entities(toDxf(data, layout)).filter((e) => e.layer === DXF_LAYERS.sheet).length, 2);
});
