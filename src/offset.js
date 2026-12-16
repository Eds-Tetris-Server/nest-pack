// Kerf compensation: a part's loop moved off the material by d (an outline out, a hole in), the path of a tool that cuts d
// either side of it (a laser's beam: d is half the kerf). Lines move along their normals and arcs keep their centres; an
// outside corner gets an arc of radius d round it (the beam's path, so the part's corner stays sharp), an inside corner
// is cut where the two moved pieces meet. Where that can't be done piece by piece (a fillet smaller than d, a piece
// trimmed away, a slot narrower than 2d), or the result is not what Clipper's round offset of the same loop gives, that
// offset (chords within 0.0005 mm) is used instead.

import { ClipperLib } from "./vendor/clipper.js";
import { loopPolygon } from "./format.js";
import { pieces, area } from "./check.js";

const EPS = 1e-9;
/** mm: splines as chords this close (holding the part); Clipper's arcs as chords this close. */
const FLAT = 0.001, CHORD = 0.0005;

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a, s) => ({ x: a.x * s, y: a.y * s });
const dot = (a, b) => a.x * b.x + a.y * b.y;
const cross = (a, b) => a.x * b.y - a.y * b.x;
const len = (a) => Math.hypot(a.x, a.y);
const unit = (a) => mul(a, 1 / len(a));

/**
 * A loop of the export (flat x, y, edge triples) moved d mm off the material: outward for an outline, inward for a hole
 * (`hole`). Returns loops as flat triples (lines and arcs as bulges; splines become chords): one as a rule, none for a
 * hole that closes up (smaller than 2d across), more where a narrow neck closes.
 */
export function offsetLoop(flat, d, hole = false) {
  // (counterclockwise for an outline, clockwise for a hole: either way the material is on the left, the cut on the right)
  const poly = loopPolygon(flat, { tol: FLAT, keepArcs: true, hole }).filter((p, i, all) => {
    const q = all[(i + 1) % all.length];
    return Math.hypot(q.x - p.x, q.y - p.y) > EPS;
  });
  if (!(d > 0)) return [toFlat(poly)];
  const byClipper = clipperOffset(poly, d, hole);
  const mine = exactOffset(poly, d);
  if (mine && byClipper.length === 1) {
    // (the same loop as Clipper's to within its chords: else some piece crossed another, and Clipper's is right)
    const diff = Math.abs(Math.abs(area(mine)) - Math.abs(byClipper[0].area));
    if (diff <= 4 * CHORD * perimeter(mine) + 1e-6) return [toFlat(mine)];
  }
  return byClipper.map((c) => toFlat(c.loop));
}

const toFlat = (loop) => loop.flatMap((p) => [p.x, p.y, p.b || 0]);

function perimeter(loop) {
  return pieces(loop).reduce((s, pc) => s + (pc.c ? pc.r * Math.abs(pc.sweep) : len(sub(pc.q, pc.p))), 0);
}

/** Tangents at a piece's start and end (unit, in the loop's direction). */
function tangents(pc) {
  if (!pc.c) { const t = unit(sub(pc.q, pc.p)); return [t, t]; }
  const at = (p) => { const u = unit(sub(p, pc.c)); return pc.sweep > 0 ? { x: -u.y, y: u.x } : { x: u.y, y: -u.x }; };
  return [at(pc.p), at(pc.q)];
}

/** Where a moved piece (line or circle, taken whole) meets another, nearest v; null when they don't. */
function meet(A, B, v) {
  let found = [];
  if (!A.c && !B.c) {
    const t = sub(A.b, A.a), u = sub(B.b, B.a), den = cross(t, u);
    if (Math.abs(den) < 1e-12 * len(t) * len(u)) return null;
    found = [add(A.a, mul(t, cross(sub(B.a, A.a), u) / den))];
  } else if (!A.c || !B.c) {
    const L = A.c ? B : A, C = A.c ? A : B;
    const t = unit(sub(L.b, L.a)), f = sub(L.a, C.c);
    const bq = dot(f, t), cq = dot(f, f) - C.r * C.r, disc = bq * bq - cq;
    if (disc < 0) return null;
    const s = Math.sqrt(disc);
    found = [add(L.a, mul(t, -bq - s)), add(L.a, mul(t, -bq + s))];
  } else {
    const between = sub(B.c, A.c), dd = len(between);
    if (dd < EPS || dd > A.r + B.r || dd < Math.abs(A.r - B.r)) return null;
    const a = (A.r * A.r - B.r * B.r + dd * dd) / (2 * dd), h = Math.sqrt(Math.max(0, A.r * A.r - a * a));
    const m = add(A.c, mul(between, a / dd)), n = { x: -between.y / dd, y: between.x / dd };
    found = [add(m, mul(n, h)), add(m, mul(n, -h))];
  }
  found.sort((p, q) => len(sub(p, v)) - len(sub(q, v)));
  return found[0];
}

/** The signed angle from a to b about c, the way an arc turns (sweep's sign), in [0, 2π) that way round. */
function turned(c, a, b, ccw) {
  let t = Math.atan2(cross(sub(a, c), sub(b, c)), dot(sub(a, c), sub(b, c)));
  if (!ccw) t = -t;
  if (t < 0) t += 2 * Math.PI;
  return ccw ? t : -t;
}

/** The loop moved d to the right of its direction, piece by piece; null where that can't be done so. */
function exactOffset(poly, d) {
  const P = pieces(poly), n = P.length;
  if (n < 2) return null;
  const moved = [];
  for (const pc of P) {
    const [t0, t1] = tangents(pc);
    if (!pc.c) {
      const nr = { x: t0.y, y: -t0.x };
      moved.push({ a: add(pc.p, mul(nr, d)), b: add(pc.q, mul(nr, d)), t0, t1, len: len(sub(pc.q, pc.p)), grow: 0 });
      continue;
    }
    const ccw = pc.sweep > 0, r = ccw ? pc.r + d : pc.r - d;
    if (r <= 1e-6) return null;   // (a fillet smaller than d: gone)
    const k = r / pc.r;
    moved.push({ a: add(pc.c, mul(sub(pc.p, pc.c), k)), b: add(pc.c, mul(sub(pc.q, pc.c), k)), c: pc.c, r, ccw, sweep: pc.sweep, t0, t1 });
  }
  // the corners: an arc round an outside one, the meeting point of an inside one
  const joins = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, A = moved[i], B = moved[j], v = P[i].q;
    const turn = Math.atan2(cross(A.t1, B.t0), dot(A.t1, B.t0));
    // (all but straight on: the two ends, d·turn apart at most, meet half way)
    if (Math.abs(turn) < 1e-6) { const x = mul(add(A.b, B.a), 0.5); A.b = x; B.a = x; continue; }
    // (an outside corner between two chords that hardly turns, as of a spline: mitred, d·turn²/8 off the arc)
    if (turn > 0 && (A.c || B.c || d * turn * turn > 0.0008)) { joins[i] = Math.tan(turn / 4); continue; }
    const x = meet(A, B, v);
    if (!x || len(sub(x, v)) > 10 * d + 1) return null;
    // (a mitre makes both chords a little longer, by d·tan(turn / 2))
    if (turn > 0) { const g = d * Math.tan(turn / 2) + 1e-9; A.grow += g; B.grow += g; }
    A.b = x; B.a = x;
  }
  // every piece still runs its own way, no further than it did
  const out = [];
  for (let i = 0; i < n; i++) {
    const m = moved[i];
    let b = 0;
    if (!m.c) {
      const along = dot(sub(m.b, m.a), m.t0);
      if (along <= EPS || along > m.len + m.grow + 1e-6) return null;
    } else {
      const t = turned(m.c, m.a, m.b, m.ccw);
      if (Math.abs(t) <= EPS || Math.abs(t) > Math.abs(m.sweep) + 1e-6) return null;
      b = Math.tan(t / 4);
    }
    out.push({ x: m.a.x, y: m.a.y, b });
    if (joins[i]) out.push({ x: m.b.x, y: m.b.y, b: joins[i] });
  }
  return out.filter((p, i, all) => {
    const q = all[(i + 1) % all.length];
    return Math.hypot(q.x - p.x, q.y - p.y) > EPS;
  });
}

/** Clipper's round offset of the loop as chords: the region grown by d (an outline) or shrunk by d (a hole). */
function clipperOffset(poly, d, hole) {
  const S = 1e5;
  const path = pieces(poly).flatMap((pc) => {
    if (!pc.c) return [pc.p];
    const k = Math.max(2, Math.ceil(Math.abs(pc.sweep) / (2 * Math.acos(Math.max(0, 1 - CHORD / pc.r)))));
    return Array.from({ length: k }, (_, i) => {
      const a = pc.a0 + (pc.sweep * i) / k;
      return { x: pc.c.x + pc.r * Math.cos(a), y: pc.c.y + pc.r * Math.sin(a) };
    });
  }).map((p) => ({ X: Math.round(p.x * S), Y: Math.round(p.y * S) }));
  if (!ClipperLib.Clipper.Orientation(path)) path.reverse();
  const o = new ClipperLib.ClipperOffset(2, CHORD * S), res = new ClipperLib.Paths();
  o.AddPath(path, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  o.Execute(res, (hole ? -d : d) * S);
  // (an inside corner leaves a spike back to the loop's own point, which the offset's union keeps when it has no width:
  // cleaned off, with what lies within 0.0001 mm of the line through its neighbours)
  return ClipperLib.Clipper.CleanPolygons(res, 0.0001 * S).filter((r) => r.length > 2).map((r) => ({
    area: ClipperLib.Clipper.Area(r) / (S * S),
    loop: r.map((p) => ({ x: p.X / S, y: p.Y / S, b: 0 })),
  }));
}
