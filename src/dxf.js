// A layout as a DXF drawing to cut from: every placed copy's outline and holes, exact (lines, arcs with their bulges,
// splines as splines), in mm, sheet by sheet. DXF R2000 (AC1015), the oldest version with LWPOLYLINE and SPLINE. Or, with
// a kerf, the cut paths: each outline half the kerf outside its part and each hole half the kerf inside it (offset.js).

import { checkLayout } from "./check.js";
import { splineAt } from "./format.js";
import { zoneLoops } from "./zones.js";
import { COLLINEAR, commonLines, kerfOf } from "./commonline.js";
import { offsetLoop } from "./offset.js";

/**
 * Layers: what is cut on the outside of parts, what inside them (cut first), the shared cuts of common-line cutting (each
 * once, down the middle between two parts: cut them instead of those stretches of the parts' outsides, with no tool
 * compensation), and what is only for looking at.
 */
export const DXF_LAYERS = { outside: "CUT-OUTSIDE", inside: "CUT-INSIDE", common: "COMMON", sheet: "SHEET", zones: "NO-GO", labels: "LABEL" };

// (handles: the fixed ones of the skeleton below; entities count up from FIRST)
const MODEL = "1F", PAPER = "1B", FIRST = 0x100;

/** A number for DXF: to 0.000001 mm, never "-0" or an exponent. */
function num(v) {
  const r = Math.round(v * 1e6) / 1e6;
  if (r === 0) return "0";
  const t = r.toFixed(6).replace(/\.?0+$/, "");
  return t;
}

/** A knot or weight: 12 significant digits (they are no lengths: six decimals could move a rational curve). */
function fine(v) {
  const t = +v.toPrecision(12);
  if (t === 0) return "0";
  return Math.abs(t) < 1e-6 ? t.toFixed(18).replace(/0+$/, "") : String(t);   // (String writes an exponent below 1e-6)
}

/** Is it clamped: does the curve start and end on its first and last control points? */
function clamped({ degree, knots }) {
  const a = knots.slice(0, degree + 1), b = knots.slice(-degree - 1);
  return a.every((k) => k === a[0]) && b.every((k) => k === b[0]);
}

/**
 * The same curve as a clamped spline (it starts and ends on its first and last control points, over the export's 0 to 1),
 * by inserting knots at 0 and 1 until each is there `degree` times (Boehm), then dropping what lies outside. Many DXF
 * readers take a spline's ends to be its end points, whatever its knots, and get an unclamped one (a periodic loop) wrong.
 */
export function clampSpline(sp) {
  if (clamped(sp)) return sp;
  const p = sp.degree;
  let U = sp.knots.slice();
  let P = [];
  for (let i = 0; i < sp.points.length / 2; i++) {
    const w = sp.weights ? sp.weights[i] : 1;
    P.push([sp.points[2 * i] * w, sp.points[2 * i + 1] * w, w]);
  }
  const a = U[p], b = U[P.length];
  const insert = (u) => {
    let k = p;
    for (let i = p; i < P.length; i++) if (U[i] <= u) k = i;
    const Q = [];
    for (let i = 0; i <= P.length; i++) {
      if (i <= k - p) Q.push(P[i]);
      else if (i > k) Q.push(P[i - 1]);
      else {
        const al = (u - U[i]) / (U[i + p] - U[i]);
        Q.push(P[i].map((v, c) => al * v + (1 - al) * P[i - 1][c]));
      }
    }
    U.splice(k + 1, 0, u);
    P = Q;
  };
  const times = (u) => U.filter((k) => k === u).length;
  while (times(a) < p) insert(a);
  while (times(b) < p) insert(b);
  const s = U.indexOf(a), t = U.indexOf(b);
  const knots = [a, ...U.slice(s, t + p), b];
  const ctrl = P.slice(s - 1, t);
  const rational = !!sp.weights;
  return {
    degree: p,
    knots,
    points: ctrl.flatMap(([x, y, w]) => [x / w, y / w]),
    ...(rational ? { weights: ctrl.map(([, , w]) => w) } : {}),
  };
}

/** A block name from a part's id: DXF names can't hold <>/\\":;?*|=`, and the number keeps two ids apart. */
const blockName = (i, id, flip) => `P${i + 1} ${String(id).replace(/[<>/\\":;?*|=`,\r\n]+/g, "_").slice(0, 200)}${flip ? " (turned over)" : ""}`;

/**
 * The layout as DXF text, one sheet after another along x (`gap` mm apart), or only `sheet` (from 0) at the origin.
 * Throws an Error when the layout breaks a rule (checkLayout's first problem) or names a part the export doesn't have.
 * Options: sheet, gap (50), blocks (true: each part a block, each copy an INSERT of it, so a copy is one object in a CAD
 * program; false: every copy's loops written out), frame (true: the sheets' edges), zones (draw the no-go zones), labels
 * (each copy's id, at the middle of its box), splineTolerance (mm: splines as polyline points within it, for software
 * without SPLINE), common (the shared cuts on COMMON; by default when the export asks for common-line cutting), kerf
 * (mm: draw the cut paths of a tool that cuts this wide on the line, such as a laser, so the parts come out true: each
 * outline kerf / 2 outside its part, each hole kerf / 2 inside it, outside corners rounded by kerf / 2; splines become
 * chords. With common-line cutting it must be the export's kerf, and the shared stretches are left out of the outlines).
 */
export function toDxf(data, layout, { sheet, gap = 50, blocks = true, frame = true, zones = false, labels = false, splineTolerance, common = data.settings.commonLine === true, kerf = 0 } = {}) {
  const check = checkLayout(data, layout);
  if (check.problems.length) throw new Error(`The layout can't be cut: ${check.problems[0]}`);
  if (!(kerf >= 0)) throw new Error("The kerf must be 0 or more mm.");
  if (kerf > 0 && common && data.settings.commonLine === true && Math.abs(kerf - kerfOf(data)) > 1e-9) {
    throw new Error(`The kerf to cut with (${kerf} mm) is not the one the layout shares cuts for (${kerfOf(data)} mm).`);
  }
  const placements = (Array.isArray(layout) ? layout : layout.placements).filter((p) => sheet === undefined || (p.sheet ?? 0) === sheet);
  const parts = new Map(data.parts.map((p) => [p.id, p]));
  const { width, height } = data.settings.sheet;
  const originX = (s) => (sheet === undefined ? s * (width + gap) : 0);

  const out = [];
  let handle = FIRST;
  const next = () => (handle++).toString(16).toUpperCase();
  // (where entities go: model space, or the block being written)
  let sink = out, owner = MODEL;
  const entity = (type, layer, sub) => sink.push("0", type, "5", next(), "330", owner, "100", "AcDbEntity", "8", layer, ...sub);
  const polyline = (layer, points, closed) => {
    const codes = ["100", "AcDbPolyline", "90", String(points.length), "70", closed ? "1" : "0", "43", "0"];
    for (const p of points) codes.push("10", num(p.x), "20", num(p.y), ...(p.b ? ["42", num(p.b)] : []));
    entity("LWPOLYLINE", layer, codes);
  };
  const spline = (layer, s, flag) => {
    const n = s.points.length / 2, rational = !!s.weights;
    const codes = ["100", "AcDbSpline", "210", "0", "220", "0", "230", "1", "70", String(8 + (rational ? 4 : 0) + flag),
      "71", String(s.degree), "72", String(s.knots.length), "73", String(n), "74", "0", "42", "0.0000001", "43", "0.0000001"];
    for (const k of s.knots) codes.push("40", fine(k));
    if (rational) for (const w of s.weights) codes.push("41", fine(w));
    for (let i = 0; i < n; i++) codes.push("10", num(s.points[2 * i]), "20", num(s.points[2 * i + 1]), "30", "0");
    entity("SPLINE", layer, codes);
  };

  /** A part's frame moved: turned over (when flip), turned by angle degrees, moved by (dx, dy), as FORMAT.md says. */
  const mover = (part, flip, angle, dx, dy) => {
    const a = (angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    return (x, y) => { const X = flip ? part.w - x : x; return { x: X * c - y * s + dx, y: X * s + y * c + dy }; };
  };
  /**
   * What is cut of a part, in its own frame: its outline and holes, or with a kerf the cut paths (offset.js). A hole that
   * closes up (narrower than the kerf) is drawn as it is; where a neck of the outline closes, what it cut off is cut
   * inside.
   */
  const cutOf = new Map();
  const cuts = (part) => {
    if (!(kerf > 0)) return { outline: part.outline, holes: part.holes || [] };
    let c = cutOf.get(part.id);
    if (c) return c;
    const outer = offsetLoop(part.outline, kerf / 2).sort((a, b) => Math.abs(loopArea(b)) - Math.abs(loopArea(a)));
    const holes = (part.holes || []).flatMap((h) => { const o = offsetLoop(h, kerf / 2, true); return o.length ? o : [h]; });
    c = { outline: outer[0] || part.outline, holes: [...outer.slice(1), ...holes] };
    cutOf.set(part.id, c);
    return c;
  };
  /** A part's outline and holes (or cut paths), moved by `at`. */
  const shape = (part, flip, at) => {
    const c = cuts(part);
    loop(c.outline, at, flip, DXF_LAYERS.outside);
    for (const hole of c.holes) loop(hole, at, flip, DXF_LAYERS.inside);
  };
  /** One loop, as polylines (lines and arcs) and splines. */
  const loop = (flat, at, flip, layer) => {
    const n = flat.length / 3;
    const pt = (i) => ({ x: flat[3 * (i % n)], y: flat[3 * (i % n) + 1] });
    const curve = (i) => flat[3 * i + 2];
    if (n === 1) { // a closed spline on its own
      writeSpline(flat[2], pt(0), pt(0), at, layer, true);
      return;
    }
    const hasSpline = [...Array(n).keys()].some((i) => typeof curve(i) === "object");
    if (!hasSpline) {
      polyline(layer, [...Array(n).keys()].map((i) => ({ ...at(pt(i).x, pt(i).y), b: flip ? -curve(i) : curve(i) })), true);
      return;
    }
    // Start the run at a spline's end, so each polyline is the stretch between two splines.
    const start = [...Array(n).keys()].find((i) => typeof curve(i) === "object");
    let run = [];
    for (let k = 1; k <= n; k++) {
      const i = (start + k) % n;
      if (typeof curve(i) === "object") {
        if (run.length) { run.push({ ...at(pt(i).x, pt(i).y), b: 0 }); if (run.length > 1) polyline(layer, run, false); }
        run = [];
        writeSpline(curve(i), pt(i), pt(i + 1), at, layer, 0);
      } else {
        run.push({ ...at(pt(i).x, pt(i).y), b: flip ? -curve(i) : curve(i) });
      }
    }
  };

  /**
   * One loop with stretches of its straight pieces left out (common-line cutting at kerf 0: they are cut once, on
   * COMMON): what is left as open polylines and splines. removed[i]: piece i's stretches to leave out, as sorted [t0, t1]
   * from 0 (its start) to 1 (its end).
   */
  const cutLoop = (flat, at, flip, layer, removed) => {
    const n = flat.length / 3;
    const pt = (i) => ({ x: flat[3 * (i % n)], y: flat[3 * (i % n) + 1] });
    const curve = (i) => flat[3 * (i % n) + 2];
    const along = (i, t) => { const p = pt(i), q = pt(i + 1); return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }; };
    const s = removed.findIndex((r) => r.length);
    if (n === 1 || s < 0) { loop(flat, at, flip, layer); return; }
    // (from the end of the first piece's last stretch left out, once round)
    const b = removed[s][removed[s].length - 1][1];
    let run = [];
    const entry = (p, bulge) => run.push({ ...at(p.x, p.y), b: bulge });
    const flush = (end) => { if (run.length) { entry(end, 0); polyline(layer, run, false); } run = []; };
    for (let k = 0; k <= n; k++) {
      const i = (s + k) % n, c = curve(i);
      const [r0, r1] = k === 0 ? [b, 1] : k === n ? [0, b] : [0, 1];
      if (r1 - r0 <= 1e-12) continue;
      if (typeof c === "object") { flush(pt(i)); writeSpline(c, pt(i), pt(i + 1), at, layer, 0); continue; }
      if (c) { entry(pt(i), flip ? -c : c); continue; }
      let u = r0;
      for (const [t0, t1] of removed[i]) {
        if (t1 <= u || t0 >= r1) continue;
        if (t0 > u) { entry(along(i, u), 0); flush(along(i, t0)); } else flush(along(i, u));
        u = Math.max(u, t1);
      }
      if (u < r1) entry(along(i, u), 0);
    }
    flush(along(s, b));
  };

  /** A spline moved; its ends snapped onto the loop's own points when it is clamped (they match to 0.005 mm). */
  const writeSpline = (sp, from, to, at, layer, closed) => {
    if (splineTolerance) {
      const pts = flatten(sp, splineTolerance);
      pts[0] = from; pts[pts.length - 1] = to;
      if (closed) pts.pop();
      polyline(layer, pts.map((p) => at(p.x, p.y)), !!closed);
      return;
    }
    // (clamped, a spline starts and ends on its end points: a closed loop of one is closed by its ends meeting, so no flag)
    sp = clampSpline(sp);
    const points = sp.points.slice();
    points[0] = from.x; points[1] = from.y;
    points[points.length - 2] = to.x; points[points.length - 1] = to.y;
    const moved = [];
    for (let i = 0; i < points.length; i += 2) { const p = at(points[i], points[i + 1]); moved.push(p.x, p.y); }
    spline(layer, { ...sp, points: moved }, 0);
  };

  // Blocks: a part's shape once (turned over in a second block, for copies that are: no reader has to mirror an INSERT),
  // each copy an INSERT of it, turned and moved.
  const defs = [];            // { record, name, text }
  const blockOf = new Map();
  const index = new Map(data.parts.map((p, i) => [p.id, i]));
  const block = (part, flip) => {
    const key = `${index.get(part.id)} ${flip}`;
    if (blockOf.has(key)) return blockOf.get(key);
    const name = blockName(index.get(part.id), part.id, flip), record = next(), text = [];
    text.push("0", "BLOCK", "5", next(), "330", record, "100", "AcDbEntity", "8", "0", "100", "AcDbBlockBegin", "2", name, "70", "0",
      "10", "0", "20", "0", "30", "0", "3", name, "1", "");
    [sink, owner] = [text, record];
    shape(part, flip, mover(part, flip, 0, 0, 0));
    [sink, owner] = [out, MODEL];
    text.push("0", "ENDBLK", "5", next(), "330", record, "100", "AcDbEntity", "8", "0", "100", "AcDbBlockEnd");
    defs.push({ record, name, text });
    blockOf.set(key, name);
    return name;
  };
  // (common-line cutting where the drawn lines are the tool's path, at kerf 0 or with the kerf's cut paths: the shared
  // stretches are cut once, on COMMON, and left out of the parts' outsides)
  const lines = common ? commonLines(data, layout, check.placed) : null;
  const toolPaths = lines && (kerfOf(data) === 0 || kerf > 0);
  for (const place of placements) {
    const part = parts.get(place.id);
    if (!part) throw new Error(`The layout names a part the export doesn't have: ${place.id}`);
    const flip = !!place.flip, angle = place.angle || 0, dx = place.x + originX(place.sheet ?? 0), dy = place.y;
    const cut = cuts(part);
    const removed = toolPaths && sharedStretches(cut.outline, mover(part, flip, angle, place.x, place.y),
      lines.sheets.find((x) => x.sheet === (place.sheet ?? 0))?.paths || []);
    if (removed && removed.some((r) => r.length)) {
      const at = mover(part, flip, angle, dx, dy);
      cutLoop(cut.outline, at, flip, DXF_LAYERS.outside, removed);
      for (const hole of cut.holes) loop(hole, at, flip, DXF_LAYERS.inside);
      continue;
    }
    if (!blocks) { shape(part, flip, mover(part, flip, angle, dx, dy)); continue; }
    const name = block(part, flip);
    // (on layer 0: the outline and holes inside keep their own layers, so hiding one hides only those)
    entity("INSERT", "0", ["100", "AcDbBlockReference", "2", name, "10", num(dx), "20", num(dy), "30", "0",
      ...(angle ? ["50", num(angle)] : [])]);
  }
  const used = sheet === undefined ? Math.max(0, ...placements.map((p) => (p.sheet ?? 0) + 1)) : 1;
  const sheetsDrawn = sheet === undefined ? [...Array(used).keys()] : [sheet];
  if (frame) for (const s of sheetsDrawn) {
    const x = originX(s);
    polyline(DXF_LAYERS.sheet, [{ x, y: 0 }, { x: x + width, y: 0 }, { x: x + width, y: height }, { x, y: height }], true);
  }
  if (common) for (const s of lines.sheets) {
    if (sheetsDrawn.includes(s.sheet)) for (const path of s.paths) polyline(DXF_LAYERS.common, path.map((p) => ({ x: p.x + originX(s.sheet), y: p.y })), false);
  }
  if (zones) for (const s of sheetsDrawn) for (const z of zoneLoops(data, s)) polyline(DXF_LAYERS.zones, z.map((p) => ({ x: p.x + originX(s), y: p.y })), true);
  if (labels) for (const p of check.placed.filter((q) => sheet === undefined || q.sheet === sheet)) {
    const x = (p.box.x0 + p.box.x1) / 2 + originX(p.sheet), y = (p.box.y0 + p.box.y1) / 2;
    entity("TEXT", DXF_LAYERS.labels, ["100", "AcDbText", "10", num(x), "20", num(y), "30", "0", "40", "5", "1", String(p.id).replace(/[\r\n]+/g, " "),
      "72", "1", "11", num(x), "21", num(y), "31", "0", "100", "AcDbText", "73", "2"]);
  }
  return skeleton(out, handle, defs).join("\r\n") + "\r\n";
}

/**
 * Where a placed outline's straight pieces lie on shared cuts (common-line cutting at kerf 0, so the cuts run on the
 * parts' own edges): for each piece of the loop (flat triples, placed by `at`), its stretches on `paths` as sorted
 * [t0, t1], 0 at its start and 1 at its end. Stretches less than COLLINEAR apart are one, and what is left of a piece
 * shorter than that goes too, so no sliver is cut on its own.
 */
function sharedStretches(flat, at, paths) {
  const n = flat.length / 3, segs = paths.flatMap((path) => path.slice(1).map((q, k) => [path[k], q]));
  return [...Array(n).keys()].map((i) => {
    if (n === 1 || flat[3 * i + 2] !== 0) return [];
    const p = at(flat[3 * i], flat[3 * i + 1]), j = (i + 1) % n, q = at(flat[3 * j], flat[3 * j + 1]);
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len <= 0) return [];
    const ux = (q.x - p.x) / len, uy = (q.y - p.y) / len;
    const across = (r) => Math.abs((r.x - p.x) * uy - (r.y - p.y) * ux), t = (r) => ((r.x - p.x) * ux + (r.y - p.y) * uy) / len;
    const out = [];
    for (const [a, b] of segs) {
      if (across(a) > COLLINEAR || across(b) > COLLINEAR) continue;
      const t0 = Math.max(0, Math.min(t(a), t(b))), t1 = Math.min(1, Math.max(t(a), t(b)));
      if (t1 > t0) out.push([t0, t1]);
    }
    out.sort((x, y) => x[0] - y[0]);
    const gap = COLLINEAR / len, joined = [];
    for (const r of out) {
      const last = joined[joined.length - 1];
      if (last && r[0] <= last[1] + gap) last[1] = Math.max(last[1], r[1]); else joined.push([...r]);
    }
    if (joined.length) {
      if (joined[0][0] <= gap) joined[0][0] = 0;
      if (joined[joined.length - 1][1] >= 1 - gap) joined[joined.length - 1][1] = 1;
    }
    return joined;
  });
}

/** The area of a loop of flat triples as chords (only to tell loops' sizes apart). */
function loopArea(flat) {
  let a = 0;
  const n = flat.length / 3;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += flat[3 * i] * flat[3 * j + 1] - flat[3 * j] * flat[3 * i + 1]; }
  return a / 2;
}

/** Points along a spline, within tol of it (halving each stretch until its middle is that close). */
function flatten(sp, tol) {
  const pts = [splineAt(sp, 0)];
  const walk = (u0, p0, u1, p1, depth) => {
    const um = (u0 + u1) / 2, pm = splineAt(sp, um);
    const mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
    if (depth >= 3 && (Math.hypot(pm.x - mid.x, pm.y - mid.y) <= tol || depth > 18)) { pts.push(p1); return; }
    walk(u0, p0, um, pm, depth + 1);
    walk(um, pm, u1, p1, depth + 1);
  };
  walk(0, pts[0], 1, splineAt(sp, 1), 0);
  return pts;
}

/** The rest of a DXF R2000 file round the entities: the tables, blocks and objects every reader expects. */
function skeleton(entities, next, defs = []) {
  const layer = (h, name, color) => ["0", "LAYER", "5", h, "330", "2", "100", "AcDbSymbolTableRecord", "100", "AcDbLayerTableRecord",
    "2", name, "70", "0", "62", String(color), "6", "Continuous", "370", "-3", "390", "F"];
  const ltype = (h, name, text) => ["0", "LTYPE", "5", h, "330", "5", "100", "AcDbSymbolTableRecord", "100", "AcDbLinetypeTableRecord",
    "2", name, "70", "0", "3", text, "72", "65", "73", "0", "40", "0"];
  const table = (name, h, records, extra = []) => ["0", "TABLE", "2", name, "5", h, "330", "0", "100", "AcDbSymbolTable", "70", String(records.length ? 1 : 0), ...extra, ...records.flat(), "0", "ENDTAB"];
  const L = DXF_LAYERS;
  return [
    "0", "SECTION", "2", "HEADER",
    "9", "$ACADVER", "1", "AC1015", "9", "$HANDSEED", "5", next.toString(16).toUpperCase(),
    "9", "$INSUNITS", "70", "4", "9", "$MEASUREMENT", "70", "1",
    "0", "ENDSEC",
    "0", "SECTION", "2", "CLASSES", "0", "ENDSEC",
    "0", "SECTION", "2", "TABLES",
    ...table("VPORT", "8", []),
    ...table("LTYPE", "5", [ltype("14", "ByBlock", ""), ltype("15", "ByLayer", ""), ltype("16", "Continuous", "Solid line")]),
    ...table("LAYER", "2", [layer("30", "0", 7), layer("31", L.outside, 1), layer("32", L.inside, 5), layer("33", L.sheet, 8),
      layer("34", L.zones, 9), layer("35", L.labels, 3), layer("36", L.common, 4)]),
    ...table("STYLE", "3", [["0", "STYLE", "5", "11", "330", "3", "100", "AcDbSymbolTableRecord", "100", "AcDbTextStyleTableRecord",
      "2", "Standard", "70", "0", "40", "0", "41", "1", "50", "0", "71", "0", "42", "2.5", "3", "txt", "4", ""]]),
    ...table("VIEW", "6", []),
    ...table("UCS", "7", []),
    ...table("APPID", "9", [["0", "APPID", "5", "12", "330", "9", "100", "AcDbSymbolTableRecord", "100", "AcDbRegAppTableRecord", "2", "ACAD", "70", "0"]]),
    ...table("DIMSTYLE", "A", [["0", "DIMSTYLE", "105", "27", "330", "A", "100", "AcDbSymbolTableRecord", "100", "AcDbDimStyleTableRecord",
      "2", "Standard", "70", "0"]], ["100", "AcDbDimStyleTable"]),
    ...table("BLOCK_RECORD", "1", [
      ["0", "BLOCK_RECORD", "5", MODEL, "330", "1", "100", "AcDbSymbolTableRecord", "100", "AcDbBlockTableRecord", "2", "*Model_Space"],
      ["0", "BLOCK_RECORD", "5", PAPER, "330", "1", "100", "AcDbSymbolTableRecord", "100", "AcDbBlockTableRecord", "2", "*Paper_Space"],
      ...defs.map((d) => ["0", "BLOCK_RECORD", "5", d.record, "330", "1", "100", "AcDbSymbolTableRecord", "100", "AcDbBlockTableRecord", "2", d.name])]),
    "0", "ENDSEC",
    "0", "SECTION", "2", "BLOCKS",
    "0", "BLOCK", "5", "20", "330", MODEL, "100", "AcDbEntity", "8", "0", "100", "AcDbBlockBegin", "2", "*Model_Space", "70", "0",
    "10", "0", "20", "0", "30", "0", "3", "*Model_Space", "1", "",
    "0", "ENDBLK", "5", "21", "330", MODEL, "100", "AcDbEntity", "8", "0", "100", "AcDbBlockEnd",
    "0", "BLOCK", "5", "1C", "330", PAPER, "100", "AcDbEntity", "67", "1", "8", "0", "100", "AcDbBlockBegin", "2", "*Paper_Space", "70", "0",
    "10", "0", "20", "0", "30", "0", "3", "*Paper_Space", "1", "",
    "0", "ENDBLK", "5", "1D", "330", PAPER, "100", "AcDbEntity", "67", "1", "8", "0", "100", "AcDbBlockEnd",
    ...defs.flatMap((d) => d.text),
    "0", "ENDSEC",
    "0", "SECTION", "2", "ENTITIES", ...entities, "0", "ENDSEC",
    "0", "SECTION", "2", "OBJECTS",
    "0", "DICTIONARY", "5", "C", "330", "0", "100", "AcDbDictionary", "281", "1", "3", "ACAD_GROUP", "350", "D",
    "0", "DICTIONARY", "5", "D", "330", "C", "100", "AcDbDictionary", "281", "1",
    "0", "ENDSEC",
    "0", "EOF",
  ];
}
