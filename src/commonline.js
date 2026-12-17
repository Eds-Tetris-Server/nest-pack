// Common-line cutting (the export's settings.commonLine): straight outer edges of two parts that lie exactly the kerf
// apart (settings.kerf, else the distance), facing each other, are cut once, by one pass of a tool as wide as the kerf,
// down the middle. Parts may be closer than the distance there, and only there (closeOnlyAtCuts).
// This file finds those shared cuts in a layout and measures what they save. Ported from Nestbolt's common_line.rs
// and chains.rs (MIT, Artem and Nestbolt contributors; THIRD-PARTY.md), on nest-pack's exact loops.
//
// Only straight pieces of outlines share: never arcs or splines (a spline drawn as a straight line does, on its dense
// polygon, which is within 0.001 mm of it), holes or the sheet's edges. Two edges share where they overlap by at least
// MIN_SHARED mm and their middle lines (each edge moved out by half the kerf) are within COLLINEAR mm of each other.

import { gap, overlaps, placeLayout } from "./check.js";
import { turnsOf } from "./turn.js";
import { angleAllowed, partLoops } from "./format.js";
import { zonesOn } from "./zones.js";

/** The width of the cut that common-line cutting shares (mm): settings.kerf, or the distance when it is left out. */
export const kerfOf = (data) => (data.settings.kerf === undefined ? data.settings.distance : data.settings.kerf);

/** mm: how far apart the two edges' middle lines may be. */
export const COLLINEAR = 0.01;
/** mm: the shortest stretch that counts as shared. */
export const MIN_SHARED = 10;
const EPS = 1e-8;

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a, s) => ({ x: a.x * s, y: a.y * s });
const dot = (a, b) => a.x * b.x + a.y * b.y;
const cross = (a, b) => a.x * b.y - a.y * b.x;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function signedArea(loop) {
  let s = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i], q = loop[(i + 1) % loop.length];
    s += p.x * q.y - q.x * p.y;
    // (an arc's segment between its chord and the curve)
    if (p.b) {
      const sweep = 4 * Math.atan(p.b), c = dist(p, q), r = c / (2 * Math.abs(Math.sin(sweep / 2)));
      s += Math.sign(sweep) * r * r * (Math.abs(sweep) - Math.sin(Math.abs(sweep)));
    }
  }
  return s / 2;
}

/** The length of each piece of a loop (lines and arcs; a spline is already its dense polygon here). */
export function pieceLengths(loop) {
  return loop.map((p, i) => {
    const q = loop[(i + 1) % loop.length], c = dist(p, q);
    if (!p.b) return c;
    const sweep = Math.abs(4 * Math.atan(p.b));
    return sweep * c / (2 * Math.sin(sweep / 2));
  });
}

/**
 * The straight edges of a placed outline, each moved out by `half`: { owner, a, b, u (along), n (outward), length,
 * from (where it starts along the outline) }. Straight pieces in a row that run the same way are one edge, also across
 * the loop's start. Also gives the outline's whole length.
 */
export function outlineEdges(loop, owner, half) {
  const lengths = pieceLengths(loop), sign = Math.sign(signedArea(loop)) || 1;
  const edges = [];
  let from = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i], q = loop[(i + 1) % loop.length], len = lengths[i];
    if (!p.b && len > EPS) {
      const u = mul(sub(q, p), 1 / len), n = mul({ x: u.y, y: -u.x }, sign);
      const e = { owner, a: add(p, mul(n, half)), b: add(q, mul(n, half)), u, n, length: len, from };
      const last = edges[edges.length - 1];
      if (last && dist(last.b, e.a) < EPS && Math.abs(cross(last.u, e.u)) < 1e-12 && dot(last.u, e.u) > 0 &&
          Math.abs(last.from + last.length - from) < EPS) {
        last.b = e.b;
        last.length += len;
      } else edges.push(e);
    }
    from += len;
  }
  if (edges.length > 1) {
    const first = edges[0], last = edges[edges.length - 1];
    if (first.from < EPS && Math.abs(last.from + last.length - from) < EPS && dist(last.b, first.a) < EPS &&
        Math.abs(cross(last.u, first.u)) < 1e-12 && dot(last.u, first.u) > 0) {
      edges.shift();
      last.b = first.b;
      last.length += first.length;
    }
  }
  return { edges, length: from };
}

/**
 * Where edges a and b (of two parts) share a cut: { from, to (the cut, on a's middle line), error, cover: [[owner, from,
 * to] on each outline] }, or null.
 */
export function matchEdges(a, b, slack = EPS) {
  if (a.owner === b.owner || dot(a.n, b.n) > -0.999999) return null;
  const b0 = dot(sub(b.a, a.a), a.u), b1 = dot(sub(b.b, a.a), a.u);
  const lo = Math.max(0, Math.min(b0, b1)), hi = Math.min(a.length, Math.max(b0, b1));
  if (hi - lo + slack < MIN_SHARED) return null;
  const from = add(a.a, mul(a.u, lo)), to = add(a.a, mul(a.u, hi));
  const error = Math.max(Math.abs(cross(sub(from, b.a), b.u)), Math.abs(cross(sub(to, b.a), b.u)));
  if (error > COLLINEAR + EPS) return null;
  const clamp = (t) => Math.min(b.length, Math.max(0, t));
  const t0 = clamp(dot(sub(from, b.a), b.u)), t1 = clamp(dot(sub(to, b.a), b.u));
  return { from, to, error, cover: [[a.owner, a.from + lo, a.from + hi], [b.owner, b.from + Math.min(t0, t1), b.from + Math.max(t0, t1)]] };
}

/** The intervals of a loop `length` long that `spans` ([from, to], past the end wraps) cover, sorted, joined when at most `gap` apart. */
export function merged(length, spans, gap) {
  const list = [];
  for (const [f, t] of spans) {
    const width = Math.min(t - f, length), start = ((f % length) + length) % length;
    list.push([start, Math.min(start + width, length)]);
    if (start + width > length) list.push([0, start + width - length]);
  }
  list.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const p of list) {
    const last = out[out.length - 1];
    if (last && p[0] <= last[1] + gap) last[1] = Math.max(last[1], p[1]);
    else out.push([...p]);
  }
  return out;
}

/** Joins overlapping lines that lie on one line, splits them where they cross, and walks them in as few paths as there can be. */
export function chains(lines) {
  lines = lines.filter(([p, q]) => dist(p, q) > EPS).map(([p, q]) => [p, q]);
  const join = (a, b) => {
    const len = dist(a[0], a[1]), u = mul(sub(a[1], a[0]), 1 / len);
    if (Math.abs(cross(sub(b[0], a[0]), u)) > EPS || Math.abs(cross(sub(b[1], a[0]), u)) > EPS) return null;
    const p = dot(sub(b[0], a[0]), u), q = dot(sub(b[1], a[0]), u);
    if (Math.min(p, q) > len + EPS || Math.max(p, q) < -EPS) return null;
    return [add(a[0], mul(u, Math.min(p, q, 0))), add(a[0], mul(u, Math.max(p, q, len)))];
  };
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const u = join(lines[i], lines[j]);
      if (u) { lines[i] = u; lines.splice(j, 1); j = i; }
    }
  }
  const splits = lines.map(() => [0, 1]);
  for (let i = 0; i < lines.length; i++) {
    const a = lines[i], r = sub(a[1], a[0]);
    for (let j = i + 1; j < lines.length; j++) {
      const b = lines[j], s = sub(b[1], b[0]), den = cross(r, s);
      if (Math.abs(den) < 1e-12) continue;
      const d = sub(b[0], a[0]), t = cross(d, s) / den, v = cross(d, r) / den;
      if (t >= -EPS && t <= 1 + EPS && v >= -EPS && v <= 1 + EPS) {
        splits[i].push(Math.min(1, Math.max(0, t)));
        splits[j].push(Math.min(1, Math.max(0, v)));
      }
    }
  }
  const points = [], edges = [], unique = new Set();
  const node = (p) => {
    let k = points.findIndex((q) => dist(q, p) < EPS);
    if (k < 0) { points.push(p); k = points.length - 1; }
    return k;
  };
  lines.forEach((line, i) => {
    const ts = [...new Set(splits[i].sort((a, b) => a - b))].filter((t, k, all) => k === 0 || t - all[k - 1] >= 1e-12);
    for (let k = 1; k < ts.length; k++) {
      const at = (t) => add(line[0], mul(sub(line[1], line[0]), t));
      const n0 = node(at(ts[k - 1])), n1 = node(at(ts[k])), key = `${Math.min(n0, n1)},${Math.max(n0, n1)}`;
      if (n0 !== n1 && !unique.has(key)) { unique.add(key); edges.push([n0, n1, false]); }
    }
  });
  const adj = points.map(() => []);
  edges.forEach(([a, b], id) => { adj[a].push([b, id]); adj[b].push([a, id]); });
  const seen = points.map(() => false), roots = [];
  for (let root = 0; root < points.length; root++) {
    if (seen[root]) continue;
    roots.push(root);
    const stack = [root], odd = [];
    seen[root] = true;
    while (stack.length) {
      const n = stack.pop();
      if (adj[n].length % 2) odd.push(n);
      for (const [next] of adj[n]) if (!seen[next]) { seen[next] = true; stack.push(next); }
    }
    odd.sort((a, b) => a - b);
    for (let k = 0; k + 1 < odd.length; k += 2) {
      const id = edges.length;
      edges.push([odd[k], odd[k + 1], true]);
      adj[odd[k]].push([odd[k + 1], id]);
      adj[odd[k + 1]].push([odd[k], id]);
    }
  }
  const used = edges.map(() => false), out = [];
  for (const root of roots) {
    const stack = [[root, null]], back = [];
    while (stack.length) {
      const [n] = stack[stack.length - 1];
      while (adj[n].length && used[adj[n][adj[n].length - 1][1]]) adj[n].pop();
      const step = adj[n].pop();
      if (step) { used[step[1]] = true; stack.push([step[0], step[1]]); } else back.push(stack.pop());
    }
    back.reverse();
    let walk = back.slice(1).map((s, k) => [back[k][0], s[0], s[1]]);
    const fake = walk.findIndex((w) => edges[w[2]][2]);
    if (fake >= 0) walk = [...walk.slice(fake + 1), ...walk.slice(0, fake + 1)];
    let path = null;
    for (const [a, b, id] of walk) {
      if (edges[id][2]) { if (path) out.push(path); path = null; continue; }
      if (!path) path = [points[a]];
      path.push(points[b]);
    }
    if (path) out.push(path);
  }
  return out;
}

const pathLength = (path) => path.slice(1).reduce((s, p, i) => s + dist(path[i], p), 0);

/** The edges of every placed copy that are long enough to share, and each outline's length, by owner (index into placed). */
export function placedEdges(placed, distance) {
  return placed.map((item, owner) => {
    const { edges, length } = outlineEdges(item.outline, owner, distance / 2);
    return { edges: edges.filter((e) => e.length + EPS >= MIN_SHARED), length };
  });
}

/** Every shared cut between the edges of parts on one sheet ({ edges } per owner, only those to compare). */
export function sharedCuts(parts) {
  const all = parts.flatMap((p) => p.edges);
  const lo = (e) => Math.min(e.a.x, e.b.x);
  all.sort((a, b) => lo(a) - lo(b));
  const shared = [];
  for (let i = 0; i < all.length; i++) {
    const a = all[i], ax1 = Math.max(a.a.x, a.b.x), ay0 = Math.min(a.a.y, a.b.y), ay1 = Math.max(a.a.y, a.b.y);
    for (let j = i + 1; j < all.length; j++) {
      const b = all[j];
      if (lo(b) > ax1 + COLLINEAR) break;
      if (Math.min(b.a.y, b.b.y) > ay1 + COLLINEAR || Math.max(b.a.y, b.b.y) < ay0 - COLLINEAR) continue;
      // (the lower owner's line is the cut, whichever order the layout lists them in)
      const s = a.owner < b.owner ? matchEdges(a, b) : matchEdges(b, a);
      if (s) shared.push(s);
    }
  }
  return shared;
}

/** The shared cuts among the parts `owners` (indices into items and parts) of one sheet: { paths, shared, total, saved }. */
function sheetCuts(items, parts, owners) {
  const shared = sharedCuts(owners.map((i) => parts[i]));
  const paths = chains(shared.map((s) => [s.from, s.to]));
  const sharedLength = paths.reduce((s, p) => s + pathLength(p), 0);
  const spans = new Map();
  for (const s of shared) for (const [owner, f, t] of s.cover) { if (!spans.has(owner)) spans.set(owner, []); spans.get(owner).push([f, t]); }
  let total = 0, removed = 0;
  for (const i of owners) {
    total += parts[i].length + parts[i].holes;
    if (spans.has(i)) removed += merged(parts[i].length, spans.get(i), EPS).reduce((s, [f, t]) => s + t - f, 0);
  }
  return { paths, shared: sharedLength, total, saved: Math.max(0, removed - sharedLength) };
}

const holesLength = (item) => item.holes.reduce((s, h) => s + pieceLengths(h).reduce((x, y) => x + y, 0), 0);

/**
 * The shared cuts of a layout (kerfOf: the cut's width): { sheets: [{ sheet, paths (the cuts, as
 * lists of points down the middle), shared, total, saved }], shared, total, saved, fraction }. `total` is every
 * outline's and hole's length; `saved` what cutting the shared stretches once, instead of each part's edge on its own,
 * leaves out. `placed`: the layout's copies as checkLayout places them, if already at hand.
 */
export function commonLines(data, layout, placed = placeLayout(data, layout)) {
  const d = kerfOf(data);
  // (a stable order: the same layout listed in another order gives the same cuts)
  const order = placed.map((p, i) => i).sort((i, j) => (placed[i].id < placed[j].id ? -1 : placed[i].id > placed[j].id ? 1 : placed[i].copy - placed[j].copy));
  const items = order.map((i) => placed[i]);
  const parts = placedEdges(items, d);
  items.forEach((item, i) => { parts[i].holes = holesLength(item); });
  const bySheet = new Map();
  items.forEach((p, i) => { if (!bySheet.has(p.sheet)) bySheet.set(p.sheet, []); bySheet.get(p.sheet).push(i); });
  const sheets = [...bySheet.keys()].sort((a, b) => a - b).map((sheet) => ({ sheet, ...sheetCuts(items, parts, bySheet.get(sheet)) }));
  const sum = (k) => sheets.reduce((s, x) => s + x[k], 0);
  const total = sum("total"), saved = sum("saved");
  return { sheets, shared: sum("shared"), total, saved, fraction: total > 0 ? saved / total : 0 };
}

// ---------------------------------------------------------------- closer than the distance, at a shared cut

/** mm: what the kerf rule leaves for rounding (closeOnlyAtCuts measures on outlines with arcs as short lines). */
const KERF_TOL = 0.001;

// (a placed loop as a closed list of points, arcs as lines no more than `sag` from them)
function flatten(loop, sag = 1e-4) {
  const pts = [];
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i], q = loop[(i + 1) % loop.length];
    pts.push({ x: p.x, y: p.y });
    if (!p.b) continue;
    const sweep = 4 * Math.atan(p.b), c = dist(p, q);
    if (c < EPS) continue;
    const r = c / (2 * Math.abs(Math.sin(sweep / 2))), u = mul(sub(q, p), 1 / c), left = { x: -u.y, y: u.x };
    const centre = add(mul(add(p, q), 0.5), mul(left, (c * (1 - p.b * p.b)) / (4 * p.b)));
    const a0 = Math.atan2(p.y - centre.y, p.x - centre.x);
    const n = Math.max(1, Math.ceil(Math.abs(sweep) / (2 * Math.acos(Math.max(-1, 1 - sag / r)))));
    for (let k = 1; k < n; k++) {
      const a = a0 + (sweep * k) / n;
      pts.push({ x: centre.x + r * Math.cos(a), y: centre.y + r * Math.sin(a) });
    }
  }
  return pts;
}

const segments = (item) => [item.outline, ...item.holes].flatMap((loop) => {
  const pts = flatten(loop);
  return pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
});

function pointSeg(p, [a, b]) {
  const ab = sub(b, a), len = dot(ab, ab), t = len > 0 ? Math.min(1, Math.max(0, dot(sub(p, a), ab) / len)) : 0;
  return dist(p, add(a, mul(ab, t)));
}

function segSeg(s, t) {
  const [a, b] = s, [c, e] = t, r = sub(b, a), q = sub(e, c), den = cross(r, q);
  if (Math.abs(den) > 1e-15) {
    const w = sub(c, a), u = cross(w, q) / den, v = cross(w, r) / den;
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) return 0;
  }
  return Math.min(pointSeg(a, t), pointSeg(b, t), pointSeg(c, s), pointSeg(e, s));
}

// (the stretch [t0, t1] of segment s, 0 to 1, that lies within r of segment c, or null: the distance to a segment is
// convex along a line, so that is one stretch)
function within(s, c, r) {
  const f = (t) => pointSeg(add(s[0], mul(sub(s[1], s[0]), t)), c);
  let lo = 0, hi = 1;
  for (let k = 0; k < 60; k++) {
    const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
    if (f(m1) <= f(m2)) hi = m2; else lo = m1;
  }
  const best = (lo + hi) / 2;
  if (f(best) > r) return null;
  const edge = (from, to) => {
    if (f(to) <= r) return to;
    for (let k = 0; k < 50; k++) { const m = (from + to) / 2; if (f(m) <= r) from = m; else to = m; }
    return from;
  };
  return [edge(best, 0), edge(best, 1)];
}

/**
 * Whether two placed parts (as checkLayout places them) that are `g` apart, closer than the distance `d`, may be that
 * close because they share a cut (common-line cutting, kerf `k`): they are at least the kerf apart (touching, not
 * overlapping, at kerf 0), share a cut (straight facing edges the kerf apart, over at least MIN_SHARED mm), and every
 * point of either closer than `d` to the other lies within `d` of a stretch they share.
 */
export function closeOnlyAtCuts(A, B, g, d, k) {
  if (!(k < d - KERF_TOL) || g < k - KERF_TOL || (k <= KERF_TOL && overlaps(A, B))) return false;
  const ea = outlineEdges(A.outline, 0, k / 2).edges.filter((e) => e.length + EPS >= MIN_SHARED);
  const eb = outlineEdges(B.outline, 1, k / 2).edges.filter((e) => e.length + EPS >= MIN_SHARED);
  const onA = [], onB = [];
  for (const a of ea) for (const b of eb) {
    const s = matchEdges(a, b);
    if (!s) continue;
    // (the cut is on the middle line; the two parts' own edges half the kerf to either side of it)
    const h = mul(a.n, k / 2);
    onA.push([sub(s.from, h), sub(s.to, h)]);
    onB.push([add(s.from, h), add(s.to, h)]);
  }
  if (!onA.length) return false;
  const clearOf = (P, cuts, Q) => {
    const qs = segments(Q), box = Q.box;
    for (const s of segments(P)) {
      const sx0 = Math.min(s[0].x, s[1].x), sx1 = Math.max(s[0].x, s[1].x), sy0 = Math.min(s[0].y, s[1].y), sy1 = Math.max(s[0].y, s[1].y);
      if (sx0 > box.x1 + d || sx1 < box.x0 - d || sy0 > box.y1 + d || sy1 < box.y0 - d) continue;
      // (the pieces of s farther than d from every shared stretch)
      let parts = [[0, 1]];
      for (const c of cuts) {
        const w = within(s, c, d);
        if (!w) continue;
        parts = parts.flatMap(([t0, t1]) => [[t0, Math.min(t1, w[0])], [Math.max(t0, w[1]), t1]]).filter(([t0, t1]) => t1 - t0 > 1e-9);
      }
      for (const [t0, t1] of parts) {
        const piece = [add(s[0], mul(sub(s[1], s[0]), t0)), add(s[0], mul(sub(s[1], s[0]), t1))];
        for (const q of qs) if (segSeg(piece, q) < d - KERF_TOL) return false;
      }
    }
    return true;
  };
  return clearOf(A, onA, B) && clearOf(B, onB, A);
}

// ---------------------------------------------------------------- lining parts up

/** mm: a part moved to share a cut stops this much short of the distance, so rounding to 0.001 mm keeps it. */
const SAFE = 0.002;
const round3 = (v) => Math.round(v * 1000) / 1000;
const moved = (item, dx, dy) => {
  const shift = (loop) => loop.map((p) => ({ x: p.x + dx, y: p.y + dy, b: p.b }));
  const b = item.box;
  return { ...item, x: item.x + dx, y: item.y + dy, outline: shift(item.outline), holes: item.holes.map(shift),
    box: { x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy } };
};
const shiftEdges = (edges, dx, dy) => edges.map((e) => ({ ...e, a: { x: e.a.x + dx, y: e.a.y + dy }, b: { x: e.b.x + dx, y: e.b.y + dy } }));

/**
 * Moves parts of a checked layout a little (no turning, no other sheet) so that more of their straight edges share a
 * cut: Nestbolt's search for more shared cuts. A move is kept when it shares more and costs less, the cost being the
 * material used (sheets, the last one up to its far part) over what it was, less the cut saved over all the cutting;
 * the material may grow by at most 1 % of what it was, never by a sheet. Each move is checked against the parts and
 * no-go zones near it; the caller checks the whole layout again.
 * Gives { layout, moves, saved, total, done } (the same layout object when nothing moved; done: it ran to the end,
 * rather than stopping at `until`, a Date.now()). A layout it gave can go in again, to go on.
 */
export function shareCuts(data, layout, { until = Infinity, passes = 4, seed = 0 } = {}) {
  const placements = Array.isArray(layout) ? layout : layout.placements;
  const items = placeLayout(data, placements);
  if (items.length !== placements.length || !items.length) return { layout, moves: 0, saved: 0, total: 0, done: true };
  const d = data.settings.distance, k = kerfOf(data), { width: W, height: H, margin: m } = data.settings.sheet, TOL = 1e-6;
  const parts = placedEdges(items, k);
  items.forEach((item, i) => { parts[i].holes = holesLength(item); });
  // (the material used, in sheets: lastSheetUse's sheet + used, from the boxes alone, measured away from the side the
  // packing keeps free: turn.js's turns. Without freeSide, a sheet taller than wide is filled along its height)
  const turns = turnsOf(data), L = turns % 2 ? H : W;
  const reach = [(b) => b.x1, (b) => b.y1, (b) => W - b.x0, (b) => H - b.y0][turns];
  const material = () => {
    let last = -1, far = -Infinity;
    for (const it of items) {
      const f = reach(it.box);
      if (it.sheet > last) { last = it.sheet; far = f; } else if (it.sheet === last) far = Math.max(far, f);
    }
    return last + Math.min(1, Math.max(0, (far - m) / (L - 2 * m)));
  };
  const zoneLoops = new Map((data.settings.keepOut || []).map((z) => [z, partLoops(z, "dense")]));
  const zonesOf = (sheet) => zonesOn(data, sheet).map((z) => zoneLoops.get(z));
  const bySheet = new Map();
  items.forEach((p, i) => { if (!bySheet.has(p.sheet)) bySheet.set(p.sheet, []); bySheet.get(p.sheet).push(i); });
  const savedOn = new Map([...bySheet].map(([s, owners]) => [s, sheetCuts(items, parts, owners)]));
  const total = [...savedOn.values()].reduce((s, x) => s + x.total, 0);
  let saved = [...savedOn.values()].reduce((s, x) => s + x.saved, 0);
  const base = material();
  if (total <= EPS || base <= EPS) return { layout, moves: 0, saved, total, done: true };
  let cost = 1 - saved / total, moves = 0;
  const out = placements.map((p) => ({ ...p }));
  const fits = (item, i) => {
    const b = item.box;
    if (b.x0 < m - TOL || b.y0 < m - TOL || b.x1 > W - m + TOL || b.y1 > H - m + TOL) return false;
    const close = (other, g) => (d > TOL ? g < d - TOL : g === 0 && overlaps(item, other));
    for (const j of bySheet.get(item.sheet)) {
      if (j === i) continue;
      const o = items[j], c = o.box;
      if (b.x0 > c.x1 + d || c.x0 > b.x1 + d || b.y0 > c.y1 + d || c.y0 > b.y1 + d) continue;
      const g = gap(item, o, d + 1);
      if (close(o, g) && !closeOnlyAtCuts(item, o, g, d, k)) return false;
    }
    for (const z of zonesOf(item.sheet)) if (close(z, gap(item, z, d + 1))) return false;
    return true;
  };
  // (the facing edge pairs of a part and its neighbours, once per part: where the other edge lies from the part's,
  // across (off) and along (e0, e1))
  const pairsOf = (edges, nearby) => {
    const out = [];
    for (const a of edges) for (const j of nearby) for (const e of parts[j].edges) {
      if (dot(a.n, e.n) > -0.999999) continue;
      const da = sub(e.a, a.a), db = sub(e.b, a.a);
      out.push({ a, e, off: dot(da, a.n), e0: dot(da, a.u), e1: dot(db, a.u) });
    }
    return out;
  };
  // (how long the part's edges, moved by (dx, dy), would share with its neighbours': a guess to try moves in order,
  // not the saving, which sheetCuts works out for the moves tried)
  const sharedAfter = (pairs, dx, dy) => {
    let s = 0;
    for (const { a, off, e0, e1 } of pairs) {
      if (Math.abs(off - (dx * a.n.x + dy * a.n.y)) > COLLINEAR) continue;
      const t = dx * a.u.x + dy * a.u.y;
      const lo = Math.max(0, Math.min(e0, e1) - t), hi = Math.min(a.length, Math.max(e0, e1) - t);
      if (hi - lo + EPS >= MIN_SHARED) s += hi - lo;
    }
    return s;
  };
  const byId = new Map(data.parts.map((p) => [p.id, p]));
  // (copy i turned half a turn about the middle of its box, or null where its angles don't allow that: its placement,
  // as placed, and its edges)
  const turnedOf = (i) => {
    const pl = out[i], part = byId.get(pl.id), b = items[i].box, angle = (pl.angle || 0) + 180;
    if (!angleAllowed(part, angle)) return null;
    // (turned about c, a point p of the part goes from R(a) p + t to 2c - R(a) p - t = R(a + 180) p + (2c - t))
    const placement = { ...pl, angle: ((angle % 360) + 360) % 360, x: round3(b.x0 + b.x1 - pl.x), y: round3(b.y0 + b.y1 - pl.y) };
    const [it] = placeLayout(data, [placement]);
    if (!it) return null;
    const { edges } = outlineEdges(it.outline, i, k / 2);
    return { placement, item: it, edges: edges.filter((e) => e.length + EPS >= MIN_SHARED) };
  };
  const n = items.length;
  for (let pass = 0; pass < passes; pass++) {
    const before = moves;
    for (let step = 0; step < n; step++) {
      if (Date.now() >= until) return finish();
      const i = (step + (seed % n) + pass) % n, part = parts[i], item = items[i];
      if (!part.edges.length) continue;
      const b = item.box;
      const reach = 0.25 * Math.max(Math.hypot(b.x1 - b.x0, b.y1 - b.y0), 40);
      const nearby = bySheet.get(item.sheet).filter((j) => {
        if (j === i || !parts[j].edges.length) return false;
        const c = items[j].box;
        return c.x0 <= b.x1 + reach + d && c.x1 >= b.x0 - reach - d && c.y0 <= b.y1 + reach + d && c.y1 >= b.y0 - reach - d;
      });
      if (!nearby.length) continue;
      // (the poses tried: as it lies, and turned half a turn about its box's middle where its angles allow that, so
      // another edge faces the neighbours; each then moved so its edges line up)
      const poses = [{ placement: out[i], item, edges: part.edges }];
      const turned = turnedOf(i);
      if (turned) poses.push(turned);
      const old = sharedAfter(pairsOf(part.edges, nearby), 0, 0);
      const candidates = [];
      for (const pose of poses) {
        const pairs = pairsOf(pose.edges, nearby);
        if (!pairs.length) continue;
        let deltas = pose === poses[0] ? [] : [{ x: 0, y: 0 }];
        for (const { a, e, off } of pairs) {
          const normal = off - SAFE;
          if (Math.abs(normal) > reach) continue;
          const mid = sub(mul(add(e.a, e.b), 0.5), mul(add(a.a, a.b), 0.5));
          for (const t of [0, dot(sub(e.a, a.b), a.u), dot(sub(e.b, a.a), a.u), dot(mid, a.u)]) {
            const delta = add(mul(a.n, normal), mul(a.u, t)), len = Math.hypot(delta.x, delta.y);
            if (len <= reach && len > EPS) deltas.push(delta);
          }
        }
        deltas.sort((p, q) => p.x - q.x || p.y - q.y);
        deltas = deltas.filter((p, k) => k === 0 || dist(p, deltas[k - 1]) >= 1e-7);
        deltas.sort((p, q) => Math.hypot(p.x, p.y) - Math.hypot(q.x, q.y));
        for (const delta of deltas.slice(0, 512)) {
          const gain = sharedAfter(pairs, delta.x, delta.y) - old;
          if (gain > 1e-6) candidates.push({ gain, delta, pose });
        }
      }
      // (moves as it lies first; turned only where none of those is kept)
      const first = candidates.filter((c) => c.pose === poses[0]).sort((p, q) => q.gain - p.gain).slice(0, 32);
      const then = candidates.filter((c) => c.pose !== poses[0]).sort((p, q) => q.gain - p.gain).slice(0, 32);
      for (const { delta, pose } of [...first, ...then]) {
        if (Date.now() >= until) return finish();
        // (moved to a placement rounded as the layout's are)
        const at = pose.placement, x = round3(at.x + delta.x), y = round3(at.y + delta.y), dx = x - at.x, dy = y - at.y;
        const trial = moved(pose.item, dx, dy);
        if (!fits(trial, i)) continue;
        const keep = { item, edges: part.edges, sheet: savedOn.get(item.sheet) };
        items[i] = trial;
        part.edges = shiftEdges(pose.edges, dx, dy);
        const now = sheetCuts(items, parts, bySheet.get(item.sheet));
        const newSaved = saved - keep.sheet.saved + now.saved, mat = material();
        const newCost = mat / base - newSaved / total;
        if (mat <= base * 1.01 + EPS && newSaved > saved + 1e-6 && newCost < cost - 1e-12) {
          saved = newSaved; cost = newCost; moves++;
          savedOn.set(item.sheet, now);
          out[i] = { ...at, x, y };
          break;
        }
        items[i] = keep.item;
        part.edges = keep.edges;
      }
    }
    if (moves === before) break;
  }
  return finish(true);
  function finish(done = false) {
    if (!moves) return { layout, moves, saved, total, done };
    return { layout: Array.isArray(layout) ? out : { ...layout, placements: out }, moves, saved, total, done };
  }
}
