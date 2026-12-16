// The sparrow engine: sheets filled one by one with sparrow's placement search and separator (engine-sparrow/, built
// to WebAssembly by engine-sparrow/build-wasm.sh into src/sparrow/). A first pass gives a whole layout within seconds;
// passes with other seeds and more effort follow, on the helper workers when there are any, and the best one is kept.
import { partLoops, allowedAngles, COARSE } from "./format.js";
import { checkLayout, lastSheetUse, place, placeLayout } from "./check.js";
import { initSync, solve_json, solve_json_watch, fill_json, fill_json_watch } from "./sparrow/glue.js";
import { WASM } from "./sparrow/wasm.js";
import { QUIET } from "./packer.js";
import { grow, holding } from "./shapes.js";
import { engineZones } from "./zones.js";
import { applyFill, fillFrame, fillRequest, openHoles, planOf, roomyHoles, shrink, smallestSide } from "./holes.js";

/** mm: outlines are simplified this much, holding the part (at most twice this outside it), to read them in faster. */
const HOLD = 0.1;
/** The parts' fail-fast poles (jagua-rs's n_pole_limits): fewer than sparrow's default, to read them in faster. */
const POLES = [[24, 0], [10, 0.8], [6, 0.9]];
/** The fill's poles: fewer still, as its parts are read in for a few hundred placements only (2 s less on plates-160). */
const FILL_POLES = [[8, 0], [4, 0.8], [2, 0.9]];
/** mm: an opened hole's channel, cut after growing (only the packer sees it: the part is cut whole). */
const OPEN_WIDTH = 0.02;
/** mm between parts and no-go zones beyond the distance: the engine's SLACK. */
const SLACK = 0.01;
/** No-go zones go to the engine in tiles at most this many times as long as the biggest part (it measures overlaps tile by tile). */
const ZONE_TILE = 1;

let loaded = null;

/** Loads the WebAssembly once; false when this place can't run it (a content security policy without wasm-unsafe-eval). */
export function ready() {
  if (loaded === null) {
    try {
      const text = atob(WASM);
      const bytes = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
      initSync({ module: bytes });
      loaded = true;
    } catch (error) {
      console.warn("nest-pack: the sparrow engine can't run here", error);
      loaded = false;
    }
  }
  return loaded;
}

/**
 * Effort per pass. The first is the quick one; then quick ones with other seeds (another last sheet) alternate with
 * ones that push more parts onto each sheet (fewer sheets), harder as the passes go on. Every pass presses the last
 * sheet towards x = 0 (compress: failed steps allowed), for a clean strip at the right. Every fourth pass also turns
 * parts without a grain in 45° steps (step): on robot plates that is sometimes better, often not, so it is one try
 * among the others.
 */
export function passOptions(pass) {
  const round = Math.min(2, pass >> 3);       // pushes get harder with the passes, up to a point
  switch (pass % 4) {
    case 0: return pass === 0 ? { effort: 0, iters: 20, compress: 0 } : { effort: 1 + round, iters: 50, compress: 6 };
    case 1: return { effort: 1, iters: 20, compress: 6 };
    case 2: return { effort: 0, iters: 50, compress: 8, step: 45 };
    default: return { effort: 2 + round, iters: 20, compress: 6 };
  }
}

/** The engine's request for an export: parts by index, outlines that hold them. */
export function request(data, { seed = 1, pass = 0, seconds = 300, open = false } = {}) {
  const { step, ...options } = passOptions(pass);
  // (open: holes a part could go in are opened to the outside by a hair-thin channel, so the packer can use them.
  // Outlines are grown here by half the distance, the holes shrunk by as much, and the channel cut after that: a channel
  // the engine had to grow would be at least the distance wide, and a neighbour's corner could reach in at its mouth.
  // The engine then gets distance 0 and the margin less half the distance.)
  const D = data.settings.distance;
  const side = open ? smallestSide(data) : 0;
  for (const p of data.parts) slant(p, data.settings.sheet);
  const outline = (p) => {
    const L = partLoops(p, "coarse");
    const held = holding(L.outline, HOLD);
    if (!open) return held;
    const grown = grow(held, D / 2);
    const holes = roomyHoles(L.holes, D, side).flatMap((h) => shrink(h, D / 2));
    return openHoles(grown, holes, OPEN_WIDTH) ?? grown;
  };
  return {
    sheet: open ? { ...data.settings.sheet, margin: data.settings.sheet.margin - D / 2 } : data.settings.sheet,
    distance: open ? 0 : D,
    ...zoneRequest(data),
    seconds,
    seed,
    workers: 1,
    poles: POLES,
    ...(open ? { keep_notches: true } : {}),
    ...options,
    parts: data.parts.map((p) => ({
      outline: outline(p).map((q) => [q.x, q.y]),
      w: p.w,
      copies: p.copies,
      angles: anglesFor(p, step),
      flip: p.up === "any",
      // (turned over across 90° less its squared angle, so a turned-over copy lies square too: anglesFor turns it from
      // its smallest box, and a mirror reverses the slant, so across 90° it lay at twice the slant)
      ...(p.up === "any" && !p.angles && squared(p).angle ? { mirror: 90 - squared(p).angle } : {}),
    })),
  };
}

/** The request's no-go zones (grown as the parts are) and its limit on the sheets: nothing for an export without. */
function zoneRequest(data) {
  const { keepOut, maxSheets, distance } = data.settings;
  const longest = Math.max(...data.parts.map((p) => Math.max(p.w, p.h)));
  return {
    ...(keepOut?.length ? { keep_out: engineZones(data, (distance + SLACK) / 2, distance / 2, Math.max(1, longest * ZONE_TILE)) } : {}),
    ...(maxSheets ? { max_sheets: maxSheets } : {}),
  };
}

/**
 * The angles a part is tried at: its grain's; else quarter turns from where its box is smallest (`squared`), or every
 * `step` degrees from there when given; and a part without a grain that only fits the sheet on the slant also gets the
 * angle it fits best at (`slant`).
 */
function anglesFor(part, step) {
  if (part.angles) return allowedAngles(part);
  const from = squared(part).angle;
  const base = Array.from({ length: step ? Math.round(360 / step) : 4 }, (_, i) => (from + i * (step || 90)) % 360);
  return [...base, ...(slanted.get(part) || [])];
}

/**
 * Where a part without a grain lies before its quarter turns: { angle (degrees, 0 to 90), w, h }, its outline's
 * smallest box. A part's angle in its Part Studio says nothing about how it packs best: every part of 171 robot plates
 * turned at random packed on 11 sheets at 64 %, the same turned to their smallest boxes on 10 at 71 % (as exported: 10,
 * 71 %; turned here, by this function: 10 at 70 %), and the quarter turns of both angles together on 10 at 69 % (more
 * angles, fewer tries). A part drawn square keeps 0 (its box is the smallest, to a hair). A box is never made squarer, only smaller: a roundish part is drawn
 * at its longest for a reason (the turret plates, 800 x 496, would go to 634 x 608, and the 171 plates on 3000 x 1500
 * packed 0.7 points worse turned so). Where the smallest box fits no quarter turn, `slant` still finds room.
 */
const squaredOf = new WeakMap();
function squared(part) {
  if (squaredOf.has(part)) return squaredOf.get(part);
  const pts = hull(holding(partLoops(part, "coarse").outline, HOLD));
  const boxAt = (t) => {
    const c = Math.cos(t), s = Math.sin(t);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) {
      const x = p.x * c - p.y * s, y = p.x * s + p.y * c;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return { w: x1 - x0, h: y1 - y0 };
  };
  // (at 0 the export's own exact box, w and h; turned boxes are compared with the hull's at 0, which holds the part
  // by as much)
  const flat = pts.length ? boxAt(0) : { w: 0, h: 0 };
  // (the hull lies up to ROUGH outside the part, so each box side is that unsure: a turn must win by more)
  const spare = 4 * ROUGH * (flat.w + flat.h);
  let best = { angle: 0, w: part.w, h: part.h }, area = flat.w * flat.h - spare;
  // (a turn may not make the box squarer: perimeter^2 / area, 4 (r + 2 + 1/r) for sides r : 1, must not fall)
  const shape = (box) => Math.max(box.w, box.h) / Math.max(1e-9, Math.min(box.w, box.h));
  const least = shape(flat) * (1 - SHAPE);
  // (the smallest box has one side along a hull edge)
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const t = ((-Math.atan2(b.y - a.y, b.x - a.x)) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2);
    const box = boxAt(t);
    if (box.w * box.h < area && shape(box) >= least) { best = { angle: (t * 180) / Math.PI, ...box }; area = box.w * box.h; }
  }
  squaredOf.set(part, best);
  return best;
}
/** mm the packing polygon's hull may lie outside the part (its tolerance, then held by HOLD twice): round parts, a hair
 * smaller at some facet angles, stay as they are, while a 423 mm bar drawn 0.2° off (0.74 mm wider per 0.1°) turns. */
const ROUGH = COARSE + 2 * HOLD;
/** How much squarer (a share of its long side over its short) a turned box may be: two boxes about square stay alike. */
const SHAPE = 0.02;

/**
 * A part without a grain whose box (`squared`) fits no quarter turn inside the sheet's margin may still fit turned: the angle
 * where its outline's box leaves the most room, and that turned over end for end. Worked out once per part and sheet.
 *
 * The angle is solved, not sampled. A box only ever touches the outline's convex hull, and the hull's touching corner
 * changes only where one of its edges comes square to an axis, so between two of those angles the width and the height
 * are each a single sinusoid in the angle. Every such interval is then closed form: where the part fits is an arc, and
 * the most room inside that arc is at one of a handful of angles. A sweep at any step can step over a part that only
 * fits within a fraction of a degree, though in practice the packer's own need for room usually binds first.
 *
 * What is looked for is the most ROOM, `min(W - w, H - h)`, and never the smallest box. A sheet limits each side on
 * its own, so the smallest-area angle can be the one that does not fit: of the robot plates benchmarked here, the two
 * turret plates (800 x 496 and 836 x 504) are roughly round, and their smallest-area boxes are 608 x 634 and
 * 629 x 629 -- square, smaller in area, and both too tall for a 980 x 580 sheet, which they otherwise clear by over
 * 75 mm square on.
 */
const slanted = new WeakMap();

/** f(angle) = c*cos + s*sin as its amplitude and phase: f = m*cos(angle - phase), the form every question below takes. */
const wave = (c, s) => ({ m: Math.hypot(c, s), phase: Math.atan2(s, c) });
/** Where m*cos(x - phase) <= k, as arcs of x in [0, 2pi): all of it, none of it, or one arc per turn. */
function below({ m, phase }, k) {
  if (m <= 1e-12) return k >= 0 ? [[0, TWO_PI]] : [];
  if (k >= m) return [[0, TWO_PI]];
  if (k < -m) return [];
  const half = Math.acos(Math.max(-1, Math.min(1, k / m))); // cos(x - phase) <= k/m away from the peak
  const lo = phase + half, hi = phase + TWO_PI - half;
  return cut(lo, hi);
}
const TWO_PI = Math.PI * 2;
/** An arc from lo to hi as intervals inside [0, 2pi). */
function cut(lo, hi) {
  const a = ((lo % TWO_PI) + TWO_PI) % TWO_PI, b = a + (hi - lo);
  return b <= TWO_PI ? [[a, b]] : [[a, TWO_PI], [0, b - TWO_PI]];
}
const overlap = (A, B) => {
  const out = [];
  for (const [a0, a1] of A) for (const [b0, b1] of B) {
    const lo = Math.max(a0, b0), hi = Math.min(a1, b1);
    if (hi > lo - 1e-12) out.push([lo, hi]);
  }
  return out;
};

/** The convex hull of a loop's points, anticlockwise (Andrew's monotone chain). */
function hull(points) {
  const pts = [...points].sort((p, q) => p.x - q.x || p.y - q.y);
  if (pts.length < 3) return pts;
  const side = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length >= 2) {
        const a = out[out.length - 2], b = out[out.length - 1];
        if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 1e-12) break;
        out.pop();
      }
      out.push(p);
    }
    return out;
  };
  return [...side(pts).slice(0, -1), ...side([...pts].reverse()).slice(0, -1)];
}

function slant(part, sheet) {
  if (part.angles || slanted.has(part)) return;
  const W = sheet.width - 2 * sheet.margin, H = sheet.height - 2 * sheet.margin;
  const fits = (w, h) => w <= W + 1e-6 && h <= H + 1e-6;
  const box = squared(part);
  if (fits(box.w, box.h) || fits(box.h, box.w)) return slanted.set(part, []);
  const pts = hull(holding(partLoops(part, "coarse").outline, HOLD));
  if (!pts.length) return slanted.set(part, []);

  // Turned by `angle`, a point sits at x*cos - y*sin across and x*sin + y*cos up, so each corner's reach along either
  // axis is a sinusoid; the box is the topmost less the bottommost. The corners that give those change only where a
  // hull edge comes square to an axis, so those angles bound the intervals where one sinusoid each holds.
  const marks = [0, Math.PI / 2];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const edge = Math.atan2(b.y - a.y, b.x - a.x);
    for (let k = 0; k < 4; k++) marks.push(((-edge + (k * Math.PI) / 2) % TWO_PI + TWO_PI) % TWO_PI);
  }
  marks.push(TWO_PI);
  marks.sort((p, q) => p - q);

  const across = (p, angle) => p.x * Math.cos(angle) - p.y * Math.sin(angle);
  const up = (p, angle) => p.x * Math.sin(angle) + p.y * Math.cos(angle);
  const pick = (f, angle, most) => pts.reduce((best, p) => (most ? f(p, angle) > f(best, angle) : f(p, angle) < f(best, angle)) ? p : best, pts[0]);

  let best = null;
  for (let i = 0; i + 1 < marks.length; i++) {
    const lo = marks[i], hi = marks[i + 1];
    if (hi - lo < 1e-12) continue;
    const mid = (lo + hi) / 2;
    // the four corners the box touches, fixed across this interval
    const xHi = pick(across, mid, true), xLo = pick(across, mid, false);
    const yHi = pick(up, mid, true), yLo = pick(up, mid, false);
    const wv = wave(xHi.x - xLo.x, -(xHi.y - xLo.y));  // the width as the part turns
    const hv = wave(yHi.y - yLo.y, yHi.x - yLo.x);     // and the height
    const room = (angle) => Math.min(W - wv.m * Math.cos(angle - wv.phase), H - hv.m * Math.cos(angle - hv.phase));
    // where it fits at all: inside this interval, under the sheet both ways
    const where = overlap(overlap(below(wv, W), below(hv, H)), [[lo, hi]]);
    if (!where.length) continue;
    // Room is the lesser of two sinusoids, so its best is at an end of where it fits, where either sinusoid turns, or
    // where the two meet: every one of those is closed form.
    const meet = wave(wv.m * Math.cos(wv.phase) - hv.m * Math.cos(hv.phase), wv.m * Math.sin(wv.phase) - hv.m * Math.sin(hv.phase));
    const turns = [wv.phase + Math.PI, hv.phase + Math.PI];
    if (meet.m > 1e-12) {
      const k = (W - H) / meet.m;
      if (Math.abs(k) <= 1) {
        const half = Math.acos(Math.max(-1, Math.min(1, k)));
        turns.push(meet.phase + half, meet.phase - half);
      }
    }
    for (const [a0, a1] of where) {
      for (const angle of [a0, a1, ...turns.map((t) => ((t % TWO_PI) + TWO_PI) % TWO_PI)]) {
        if (angle < a0 - 1e-9 || angle > a1 + 1e-9) continue;
        const r = room(angle);
        if (r >= -1e-9 && (!best || r > best.room)) best = { angle, room: r };
      }
    }
  }
  if (!best) return slanted.set(part, []);
  const deg = ((best.angle * 180) / Math.PI) % 180;
  slanted.set(part, [deg, deg + 180]);
}

/**
 * Whether a part fits inside the sheet's margins at some angle a pass may give it: its grain's, or its quarter turns,
 * 45° steps and slant (`anglesFor`), turned over too when it may be. At a set angle a part fits a rectangle when its
 * box does, so this is exact for the angles the engine tries; the outline is the coarse one, which lies inside what the
 * engine packs, so a part that fits is never called too big. No-go zones are left out (they only take room away).
 */
export function fitsSheet(part, sheet) {
  const W = sheet.width - 2 * sheet.margin + 1e-6, H = sheet.height - 2 * sheet.margin + 1e-6;
  slant(part, sheet);
  const angles = part.angles ? allowedAngles(part) : [...anglesFor(part), ...anglesFor(part, 45)];
  // (a turned-over copy lies at a + 2·mirror + 180 after x → −x, as the engine turns it (request's `mirror`, 90 unless
  // set), and a mirrored box at an angle is the part's at minus that angle; minus a too, to be generous)
  const mirror = !part.angles && squared(part).angle ? 90 - squared(part).angle : 90;
  const all = part.up === "any" ? [...angles, ...angles.flatMap((a) => [-a, -(a + 2 * mirror + 180)])] : angles;
  const outline = partLoops(part, "coarse").outline;
  return all.some((a) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of place(outline, a, 0, 0)) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
    return x1 - x0 <= W && y1 - y0 <= H;
  });
}

/** Where a watched pass's frames go (`watch`): one sink at a time, set before the pass runs here. */
let frameSink = null;

/** Sends the frames of the next requests with `watch: true` that run here to `sink(frame)` (null: none). */
/** A watched pass's frames from a helper: at most one per this many ms (but every push given up). */
const FRAME_MS = 0;

export function watch(sink) {
  frameSink = sink;
}

/**
 * Runs one request here: { sheets, placements: [{ part, sheet, x, y, angle, flip }], unplaced, rounds }. With
 * `watch: true` and a sink (`watch`), also frames of it working: { sheet, stage, part, placements } (engine-sparrow's Frame).
 */
export function solve(req) {
  if (!ready()) throw new Error("nest-pack: the sparrow engine can't run here");
  if (req.watch && frameSink) {
    const sink = frameSink;
    return JSON.parse(solve_json_watch(JSON.stringify(req), (text) => sink(JSON.parse(text))));
  }
  return JSON.parse(solve_json(JSON.stringify(req)));
}

/** The engine's answer as a layout for Sheet layout; copies are numbered in the order they were placed. */
export function toLayout(data, answer) {
  const copies = new Map();
  const placements = answer.placements.map((q) => {
    const part = data.parts[q.part];
    const copy = copies.get(part.id) || 0;
    copies.set(part.id, copy + 1);
    const placement = { id: part.id, copy, sheet: q.sheet, x: q.x, y: q.y, angle: q.angle };
    if (q.flip) placement.flip = true;
    placement.check = part.check;
    return placement;
  });
  // (without the no-go zones: they are the export's, and their outlines can be long)
  const { keepOut: _zones, ...settings } = data.settings;
  return { settings, placements };
}

/** Lower is better: fewer sheets, then less of the last sheet's width used (a bigger offcut), then fewer left out. */
function score(data, layout, placed, sheets) {
  const missing = data.parts.reduce((n, p) => n + p.copies, 0) - layout.placements.length;
  const use = lastSheetUse(data, placed);
  return [missing, sheets, use ? use.used : 1, use ? use.covered : 1];
}
function better(a, b) {
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-9) return a[i] < b[i];
  return false;
}

/**
 * Packs until `quietMs` passes without a better layout, `maxTries` passes are done, or `shouldStop()` says so; the same interface as packer.js's
 * pack. run(task, payload) sends a pass to a helper worker ("solve"); `helpers` says how many there are, to keep each
 * busy. Passes are taken in order, so a seed gives the same layouts at the same try counts.
 */
export async function pack(data, options = {}) {
  if (!options.fillHoles) return packAll(data, options);
  // Parts in holes: the holes are filled first (the engine's fill), each filled part is packed as one, and every
  // layout is given back for the export as it is, the contents placed with their hosts and checked once more.
  if (!ready()) throw new Error("nest-pack: the sparrow engine can't run here");
  const { onBest = () => {}, onFrame, onProgress = () => {}, shouldStop = () => false } = options;
  let best = null;           // the best so far, of either job: { score, layout, sheets }
  const offer = (b, layout, tooBig) => {
    // (scored from where the copies go, and checked only when it would be the best)
    const placed = placeLayout(data, layout);
    const s = score(data, layout, placed, b.sheets);
    if (best && !better(s, best.score)) return;
    if (checkLayout(data, layout).problems.length) return console.warn("nest-pack: a layout with parts in holes failed the check");
    best = { score: s, layout, sheets: b.sheets, bound: boundOf(data, placed, b.sheets, s) };
    onBest({ ...b, layout, tooBig });
  };
  // The fill first, alone (on a helper, when there are any), then the filled job. Passes of the job as it is alongside
  // the fill took the cores from it and gave only layouts the filled job soon beat: on 160 plates every layout came 3–7 s
  // sooner without them, the first (already the filled job's) about 4 s later.
  const tries = 0, from = 0;
  // Watching: the fill is shown while it works (each part going in, as a layout of the host with its holes' contents)
  // when it is watched from the start.
  const fillFrames = onFrame && (options.watching ? options.watching() : true) ? (f) => onFrame(fillFrame(data, f)) : null;
  const plan = options.run
    ? await options.run("fill", fillFrames ? { ...data, watch: true } : data, fillFrames || undefined)
    : holesPlan(data, fillFrames ? { onFrame: fillFrames } : {});
  if (shouldStop()) return { best: null, tries: 0, tooBig: [], none: false };
  const progress = (p) => onProgress({ ...p, tries: p.tries + tries });
  if (!plan.length) {
    // nothing goes in a hole: the job as it is, on from the passes already done
    const rest = await packAll(data, { ...options, from, bound: () => best?.bound, onProgress: progress, onBest: (b) => offer(b, b.layout, b.tooBig) });
    return { ...rest, tries: rest.tries + tries, best: best && { layout: best.layout, sheets: best.sheets } };
  }
  const filled = applyFill(data, plan);
  const host = (id) => id.replace(/#filled\d+$/, "");
  const result = await packAll(filled.data, {
    ...options,
    bound: () => best?.bound,
    onProgress: progress,
    onBest: (b) => offer(b, filled.expand(b.layout), [...new Set(b.tooBig.map(host))]),
    ...(onFrame ? { onFrame: (f) => onFrame({ ...f, pass: f.pass + tries, part: f.part && host(f.part), layout: filled.expand(f.layout) }) } : {}),
  });
  return { ...result, tries: result.tries + tries, tooBig: [...new Set(result.tooBig.map(host))], best: best && { layout: best.layout, sheets: best.sheets } };
}

/** Which parts go in which parts' holes: the engine's fill, as a plan for applyFill ([] when none fit). */
export function holesPlan(data, options = {}) {
  if (!ready()) throw new Error("nest-pack: the sparrow engine can't run here");
  // frames (engine-sparrow's FillFrame) to options.onFrame, or (a helper's task with watch: true) to the sink (`watch`)
  const { onFrame, ...rest } = options;
  const sink = onFrame || (data.watch ? frameSink : null);
  // (a part that fits on no sheet is no host: what went in its holes would be left out with it)
  const sheet = data.settings.sheet;
  const nowhere = new Set(data.parts.flatMap((p, i) => (fitsSheet(p, sheet) ? [] : [i])));
  const req = fillRequest(data, { poles: FILL_POLES, smallFirst: true, nowhere, ...rest });
  const text = sink
    ? fill_json_watch(JSON.stringify({ ...req, frame_ms: FRAME_MS }), (t) => sink(JSON.parse(t)))
    : fill_json(JSON.stringify(req));
  return planOf(data, JSON.parse(text));
}

/** How many answers per helper may wait behind the oldest pass, still out. */
const WAITING = 64;

async function packAll(data, options = {}) {
  const { onBest = () => {}, onProgress = () => {}, quietMs = QUIET, maxTries = Infinity, shouldStop = () => false, onFrame } = options;
  const base = typeof options.seed === "number" ? options.seed >>> 0 : hash(String(options.seed ?? JSON.stringify(data)));
  const run = options.run || ((task, payload) => Promise.resolve(tasks[task](payload)));
  const inFlight = Math.max(1, options.helpers || 0);
  const total = data.parts.reduce((n, p) => n + p.copies, 0);
  if (!total) return { best: null, tries: 0, tooBig: [], none: true };
  const req = request(data, { open: !!options.openHoles });
  const turns = new Map();     // step -> the parts' angles at that step
  const partsAt = (step) => {
    if (!step) return req.parts;
    if (!turns.has(step)) turns.set(step, req.parts.map((p, i) => ({ ...p, angles: anglesFor(data.parts[i], step) })));
    return turns.get(step);
  };
  let best = null, tries = 0, rejected = 0, last = Date.now(), tooBig = [];
  // Each pass is told the best so far (this run's, or the caller's: options.bound()), and stops once it can't beat it.
  const grownBy = options.openHoles ? data.settings.distance / 2 : 0;
  const boundNow = () => (options.noBound ? null : tighter(best?.bound, options.bound?.()));
  let cut = 0;
  // quick: every pass as light as the first (a first layout soon, and no long pass left running when this run stops)
  const quick = !!options.quick;
  // window: the last this many sheets searched together (engine-sparrow's window.rs; a proof of concept, off unless
  // asked for): every pass but the first searches its own last sheets for windowSeconds. With windowOn "best", one task
  // at a time searches the best layout so far instead; that stalls (one layout searched again ends where it ended: 0.776
  // of a sheet on the 19 plates, every seed), the passes' different splits between sheets are what the window needs.
  const windowSheets = quick || options.openHoles ? 0 : options.window || 0, windowSeconds = options.windowSeconds || 0;
  // (windowShare: the window at most this share of its pass's time; windowMargin: only for passes within this many sheets
  // of material of the best, before the window)
  const windowMore = { ...(options.windowShare ? { window_share: options.windowShare } : {}), ...(options.windowMargin != null ? { window_margin: options.windowMargin } : {}) };
  const windowOnBest = windowSheets > 1 && options.windowOn === "best";
  let improving = false, improves = 0;
  const queue = [];
  let next = options.from || 0;      // (the first pass: on from passes another run did)
  // Watching (onFrame): frames as layouts (copies numbered as placed), with the part being pushed in (or given up on) by
  // id. With helpers (options.run), one pass at a time is sent to be watched while options.watching() says so (never
  // a run's first pass: it gives the first layout, and frames slow a pass down), and the others pack as they would;
  // with none, every pass runs here, one after the other, all watched.
  const inline = !!onFrame && !options.run;
  const watchingNow = options.watching || (() => true);
  const firstPass = next;
  let watched = false;           // a watched pass is out
  const frames = (pass) => (f) => onFrame({
    pass, sheet: f.sheet, stage: f.stage, part: f.part === null ? null : data.parts[f.part].id,
    layout: toLayout(data, { placements: f.placements }), ...(f.window != null ? { window: f.window } : {}),
  });
  const send = () => {
    const pass = next++;
    const { step, ...options } = passOptions(quick ? 0 : pass);
    const bound = boundNow();
    const payload = { ...req, ...options, parts: partsAt(step), seed: (base + pass * 0x9e3779b9) >>> 0, ...(bound ? { bound } : {}), ...(windowSheets > 1 && !windowOnBest && pass > 0 ? { window: windowSheets, ...(windowSeconds ? { window_seconds: windowSeconds } : {}), ...windowMore } : {}) };
    if (inline) {
      watch(frames(pass));
      // (every frame: a pass takes well under a second, so the host plays them back at its own pace)
      track(Promise.resolve(tasks.solve({ ...payload, watch: true, frame_ms: 0 })));
    } else if (onFrame && pass > firstPass && !watched && watchingNow()) {
      watched = true;
      const answer = run("solve", { ...payload, watch: true, frame_ms: options.frameMs ?? FRAME_MS }, frames(pass));
      answer.then(() => { watched = false; });
      track(answer);
    } else {
      track(run("solve", payload));
    }
    queue[queue.length - 1].stepped = !!step;
    queue[queue.length - 1].pass = pass;
  };
  // (a part with no grain may fit only on the slant, as a plate drawn at an angle in its Part Studio: a pass that
  // places nothing says nothing fits only when it tried the 45° steps too, or no part could take them.
  // Two things it may never do, because the packer is STOCHASTIC: a pass placing nothing is not proof that nothing fits.
  // It may not say it once a layout exists -- it used to return best: null and name the parts too big even after a
  // pass had placed them all, throwing a good layout away. And pass 0 may not say it at all: that one is the throwaway
  // probe (effort 0, 20 iters, no compression) and it fails on a part that merely fits TIGHTLY, measured at about
  // 1.5 % of the sheet per side whatever the part's size. Both bit jobs whose parts all carry `angles` -- what Nest
  // and Sheet layout write, and every grained part -- since those take this branch on the first failing pass. A job
  // that really cannot be packed still stops within a pass or two, since nothing is ever placed on it.)
  const turnable = data.parts.some((p) => !p.angles);
  // Passes are taken in order, but a new one is sent as soon as any helper is free (not only when the oldest is in),
  // so one slow pass doesn't leave the others idle. Many answers may wait behind it: a late pass can take 40 s where
  // the others take 2–5 s (342 plates on 16 workers), and with 4 per helper the helpers went idle one by one, about a
  // quarter of their time. (An answer is only the copies' places.)
  // The best layout's last sheets, searched together: the engine's request with the layout to start from.
  const improve = () => {
    improving = true;
    const index = new Map(data.parts.map((p, i) => [p.id, i]));
    const start = best.layout.placements.map((p) => ({ part: index.get(p.id), sheet: p.sheet ?? 0, x: p.x, y: p.y, angle: p.angle ?? 0, flip: !!p.flip }));
    const payload = { ...req, parts: partsAt(0), seed: (base + 0x5bd1e995 + improves++ * 0x9e3779b9) >>> 0, start, window: windowSheets, ...(windowSeconds ? { window_seconds: windowSeconds } : {}) };
    track(run("solve", payload));
    queue[queue.length - 1].improve = true;
  };
  let running = 0, wake = null;
  const track = (promise) => {
    const entry = { done: false, answer: null };
    running++;
    promise.then((answer) => { entry.done = true; entry.answer = answer; running--; wake?.(); });
    queue.push(entry);
  };
  for (;;) {
    while (running < (inline ? 1 : inFlight) && queue.length < (inline ? 1 : WAITING * inFlight) && next < maxTries) {
      if (windowOnBest && !inline && best && !improving) improve();
      else send();
    }
    if (!queue[0].done) {
      await new Promise((done) => { wake = done; });
      wake = null;
      continue;
    }
    const { answer, stepped, pass: passNo, improve: improved } = queue.shift();
    if (improved) improving = false;
    tries++;
    if (answer.cut) {
      cut++; // it stopped where it could no longer beat the best: nothing to offer
    } else if (!answer.placements.length) {
      // no part fits on a sheet at any angle it may take: as SVGnest's packer says it
      if (!best && (stepped || (!turnable && (passNo ?? 1) > 0))) return { best: null, tries, tooBig: [...new Set(answer.unplaced.map((i) => data.parts[i].id))], none: true };
    }
    const layout = toLayout(data, answer);
    // Scored from where the copies go (quick), and checked in full only when it would be the best: most answers aren't,
    // and checking every one kept this worker too busy to hand out passes on many cores (0.5 s an answer on 160 plates).
    const placed = !answer.cut && !answer.placements.length ? null : placeLayout(data, layout);
    const s = placed && score(data, layout, placed, answer.sheets);
    const check = s && (!best || better(s, best.score)) ? checkLayout(data, layout) : null;
    if (!check) {
      // (nothing placed yet, the 45° passes still to come; or no better than the best)
    } else if (check.problems.length) {
      rejected++;
      console.warn("nest-pack: a sparrow layout failed the check", check.problems);
    } else {
      // (with every sheet there is used, a copy left over may only have found no room)
      const full = data.settings.maxSheets && answer.sheets >= data.settings.maxSheets;
      tooBig = full ? [] : [...new Set(answer.unplaced.map((i) => data.parts[i].id))];
      best = { score: s, layout, sheets: answer.sheets, bound: boundOf(data, placed, answer.sheets, s, grownBy) };
      last = Date.now();
      onBest({ layout, sheets: answer.sheets, tries, tooBig, engine: "sparrow" });
    }
    onProgress({ tries, rejected, cut });
    if (Date.now() - last > quietMs || tries >= maxTries || shouldStop()) return { best, tries, tooBig, none: false, sent: next };
  }
}

/**
 * A layout's bound for the engine: { sheets, right }, how far right its last sheet reaches (mm, sheet coordinates) as
 * the request's outlines reach (grownBy more than the parts', plus 1 mm to spare). null when parts are missing.
 */
export function boundOf(data, placed, sheets, s, grownBy = 0) {
  if (s[0] > 0) return null;
  const use = lastSheetUse(data, placed);
  if (!use) return null;
  const { width, margin } = data.settings.sheet;
  return { sheets, right: margin + use.used * (width - 2 * margin) + grownBy + 1 };
}
const tighter = (a, b) => (!a ? b || null : !b ? a : a.sheets !== b.sheets ? (a.sheets < b.sheets ? a : b) : a.right <= b.right ? a : b);

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export const tasks = { solve };
