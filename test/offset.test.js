// Kerf compensation (offset.js) and the DXF's cut paths.
import test from "node:test";
import assert from "node:assert/strict";
import { offsetLoop } from "../src/offset.js";
import { area } from "../src/check.js";
import { loopPolygon, FORMAT_ZONES } from "../src/format.js";
import { toDxf, DXF_LAYERS } from "../src/dxf.js";
import { parsed, lPart, pacPart, wavePart, cornerPart } from "./helpers.js";

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);
const points = (flat) => Array.from({ length: flat.length / 3 }, (_, i) => ({ x: flat[3 * i], y: flat[3 * i + 1], b: flat[3 * i + 2] }));
const loopArea = (flat) => Math.abs(area(points(flat)));
const rectLoop = (w, h) => [0, 0, 0, w, 0, 0, w, h, 0, 0, h, 0];
const circleLoop = (cx, cy, r) => [cx - r, cy, 1, cx + r, cy, 1];

/** Points along a loop, within 0.0002 mm of it. */
const along = (flat, hole = false) => {
  const ring = loopPolygon(flat, { tol: 0.0002, hole });
  const out = [];
  ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; for (let k = 0; k < 4; k++) out.push({ x: p.x + ((q.x - p.x) * k) / 4, y: p.y + ((q.y - p.y) * k) / 4 }); });
  return out;
};
/** How far p is from a ring's edges. */
const distance = (p, ring) => {
  let best = Infinity;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  });
  return best;
};
const inside = (p, ring) => {
  let c = false;
  ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]; if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y)) c = !c; });
  return c;
};
/** Every point of the cut path d from the loop (to `tol`), off the material: outside an outline, inside a hole. */
function cutsTrue(flat, d, { hole = false, tol = 0.003 } = {}) {
  const loops = offsetLoop(flat, d, hole);
  assert.ok(loops.length >= 1);
  const ring = loopPolygon(flat, { tol: 0.0002, hole });
  for (const l of loops) for (const p of along(l)) {
    const g = distance(p, ring);
    assert.ok(g > d - tol && g < d + tol, `(${p.x}, ${p.y}) is ${g} from the loop, not ${d}`);
    assert.equal(inside(p, ring), hole);
  }
  return loops;
}

test("a rectangle's cut path: its sides out by d, its corners quarter circles of radius d (either way round)", () => {
  for (const flat of [rectLoop(100, 50), [0, 0, 0, 0, 50, 0, 100, 50, 0, 100, 0, 0]]) {
    const [l] = cutsTrue(flat, 1);
    near(loopArea(l), 100 * 50 + 2 * 1 * 150 + Math.PI);
    assert.equal(points(l).filter((p) => p.b).length, 4);
  }
});

test("a round hole's cut path is a circle d smaller; one smaller than 2d closes up", () => {
  const [l] = cutsTrue(circleLoop(50, 50, 10), 1, { hole: true });
  near(loopArea(l), Math.PI * 81);
  assert.deepEqual(offsetLoop(circleLoop(50, 50, 0.8), 1, true), []);
});

test("an L: the inside corner met, the outside ones rounded; arcs, splines and flipped copies too", () => {
  cutsTrue(lPart().outline, 0.1);
  cutsTrue(lPart().outline, 3);
  cutsTrue(pacPart().outline, 0.5);
  // (a slot as a hole: rounded inside ends, cut true)
  cutsTrue([10, 10, 0, 60, 10, 1, 60, 20, 0, 10, 20, 1], 0.1, { hole: true });
  // (splines: as chords holding the part, so a little more than d off it here and there)
  cutsTrue(wavePart().outline, 0.1, { tol: 0.005 });
  cutsTrue(cornerPart().outline, 0.1, { tol: 0.005 });
});

test("a notch narrower than the kerf closes up: the cut goes round it, still d off everything", () => {
  // 100 x 50 with a notch 0.4 wide and 20 deep from the top, cut with d = 0.3
  const flat = [0, 0, 0, 100, 0, 0, 100, 50, 0, 50.2, 50, 0, 50.2, 30, 0, 49.8, 30, 0, 49.8, 50, 0, 0, 50, 0];
  const [l] = offsetLoop(flat, 0.3);
  const ring = loopPolygon(flat, { tol: 0.0002 });
  for (const p of along(l)) assert.ok(distance(p, ring) > 0.3 - 0.003);
});

const job = (parts, settings = {}) => parsed({
  format: FORMAT_ZONES, units: "mm", settings: { sheet: { width: 500, height: 300, margin: 1 }, distance: 2, ...settings }, parts,
});
const rect = (id, w, h, extra = {}) => ({ id, copies: 2, w, h, up: "any", check: id, outline: rectLoop(w, h), ...extra });
/** The DXF's LWPOLYLINEs on a layer: their points and whether each is closed. */
function polylines(text, layer) {
  const lines = text.split("\r\n"), out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!(lines[i] === "0" && lines[i + 1] === "LWPOLYLINE")) continue;
    let j = i + 2, on = false, closed = false;
    const pts = [];
    for (; lines[j] !== "0"; j += 2) {
      if (lines[j] === "8") on = lines[j + 1] === layer;
      if (lines[j] === "70") closed = lines[j + 1] === "1";
      if (lines[j] === "10") pts.push({ x: +lines[j + 1], y: +lines[j + 3] });
    }
    if (on) out.push({ pts, closed });
  }
  return out;
}

test("toDxf with a kerf: the cut paths, flipped and turned copies too", () => {
  const data = job([rect("A", 40, 30), lPart({ copies: 2 })]);
  const layout = [
    { id: "A", copy: 0, x: 10, y: 10, check: "A" }, { id: "A", copy: 1, x: 100, y: 10, angle: 90, flip: true, check: "A" },
    { id: "L", copy: 0, x: 10, y: 100, check: "13,14,15" }, { id: "L", copy: 1, x: 300, y: 100, angle: 180, flip: true, check: "13,14,15" },
  ];
  const plain = polylines(toDxf(data, layout, { blocks: false }), DXF_LAYERS.outside);
  const cut = polylines(toDxf(data, layout, { blocks: false, kerf: 0.2 }), DXF_LAYERS.outside);
  assert.equal(cut.length, 4);
  plain.forEach((p, i) => {
    const box = (pts) => [Math.min(...pts.map((q) => q.x)), Math.min(...pts.map((q) => q.y)), Math.max(...pts.map((q) => q.x)), Math.max(...pts.map((q) => q.y))];
    const [a, b] = [box(p.pts), box(cut[i].pts)];
    // (the box's corners are rounded off, so its sides are out by 0.1 along them, from the arcs' ends)
    near(b[0], a[0] - 0.1, 1e-6); near(b[1], a[1] - 0.1, 1e-6); near(b[2], a[2] + 0.1, 1e-6); near(b[3], a[3] + 0.1, 1e-6);
  });
  // with blocks: the same paths in each block
  assert.match(toDxf(data, layout, { kerf: 0.2 }), /INSERT/);
  assert.throws(() => toDxf(data, layout, { kerf: -1 }));
});

test("toDxf with a kerf and common-line cutting: the shared cut once, down the middle, left out of both outlines", () => {
  const data = job([rect("A", 40, 30)], { commonLine: true, kerf: 0.2 });
  const layout = [{ id: "A", copy: 0, x: 10, y: 10, check: "A" }, { id: "A", copy: 1, x: 50.2, y: 10, check: "A" }];
  const text = toDxf(data, layout, { kerf: 0.2 });
  const common = polylines(text, DXF_LAYERS.common);
  assert.equal(common.length, 1);
  for (const p of common[0].pts) near(p.x, 50.1);
  const outside = polylines(text, DXF_LAYERS.outside);
  assert.ok(outside.length >= 2 && outside.every((o) => !o.closed));
  // (nothing of the outsides runs along the middle line)
  for (const o of outside) o.pts.slice(1).forEach((q, k) => assert.ok(!(Math.abs(q.x - 50.1) < 1e-6 && Math.abs(o.pts[k].x - 50.1) < 1e-6)));
  // the outsides end where the shared cut does
  const ends = outside.flatMap((o) => [o.pts[0], o.pts[o.pts.length - 1]]);
  for (const e of ends) { near(e.x, 50.1); assert.ok([10, 40].some((y) => Math.abs(e.y - y) < 1e-6)); }
  // another kerf than the layout's: refused
  assert.throws(() => toDxf(data, layout, { kerf: 0.3 }), /0\.2 mm/);
});

test("a gear (involute splines as chords, almost straight inside corners): the cut path d off it everywhere", async () => {
  const fs = await import("node:fs");
  const { parseExport } = await import("../src/format.js");
  const { data } = parseExport(fs.readFileSync(new URL("../site/demo-6995.json", import.meta.url), "utf8"));
  const gear = data.parts.find((p) => p.id === "Plate, Alu, 10DP Gear 50t");
  const ring = loopPolygon(gear.outline, { tol: 0.0002 });
  const [l] = offsetLoop(gear.outline, 0.075);
  for (const p of points(l)) {
    const g = distance(p, ring);
    assert.ok(g > 0.075 - 0.003 && g < 0.075 + 0.003, `(${p.x}, ${p.y}) is ${g} from the gear`);
  }
});
