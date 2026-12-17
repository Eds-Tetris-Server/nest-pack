// Packing towards one side. The engines press parts toward x = 0 and leave the offcut at the right. A job is packed
// turned by quarter turns (clockwise) so that the side to keep free is the right:
//   settings.freeSide "right": not turned; "top": a quarter turn; "left": a half turn; "bottom": three quarter turns.
// Without freeSide, a sheet taller than wide is turned a quarter turn (filled along its long edge, from its bottom,
// the offcut at the top) and a wide one not at all. Every layout is turned back before it leaves, so hosts, the
// export and the layout keep the sheet as the export has it.
//
// One quarter turn: a point (x, y) of a sheet W wide is (y, W - x) on the turned one; a part at angle a there lies at
// a - 90. A turn, not a mirror: what faces up still faces up.

const norm = (a) => ((a % 360) + 360) % 360;

/** The sides an export may ask to keep free, and the quarter turns that bring each to the right. */
export const FREE_SIDES = { right: 0, top: 1, left: 2, bottom: 3 };

/** Whether a sheet is taller than wide. */
export const isTall = (data) => data.settings.sheet.height > data.settings.sheet.width;

/** How many quarter turns (clockwise) a job is packed turned by, 0 to 3. */
export function turnsOf(data) {
  const side = data.settings.freeSide;
  if (side !== undefined && side in FREE_SIDES) return FREE_SIDES[side];
  return isTall(data) ? 1 : 0;
}

const turnPoint = (x, y, W) => [y, W - x];
/** A loop ([x, y, edge] triples) turned: bulges stay as they are, a spline's control points turn with it. */
function turnLoop(loop, W) {
  const out = [];
  for (let i = 0; i < loop.length; i += 3) {
    let edge = loop[i + 2];
    if (edge && typeof edge === "object") {
      const points = [];
      for (let j = 0; j < edge.points.length; j += 2) points.push(...turnPoint(edge.points[j], edge.points[j + 1], W));
      edge = { ...edge, points };
    }
    out.push(...turnPoint(loop[i], loop[i + 1], W), edge);
  }
  return out;
}

/** The job turned one quarter turn. */
function turnOnce(data) {
  const { sheet, grain, keepOut } = data.settings;
  const W = sheet.width;
  const settings = {
    ...data.settings,
    sheet: { ...sheet, width: sheet.height, height: sheet.width },
    ...(grain ? { grain: grain === "width" ? "height" : "width" } : {}),
    ...(keepOut ? { keepOut: keepOut.map((z) => ({ ...z, outline: turnLoop(z.outline, W), ...(z.holes ? { holes: z.holes.map((h) => turnLoop(h, W)) } : {}) })) } : {}),
  };
  // (copies of the parts: caches are kept per part object, and a part's best slant depends on the sheet)
  const parts = data.parts.map((p) => ({ ...p, ...(p.angles ? { angles: p.angles.map((a) => norm(a - 90)) } : {}) }));
  return { ...data, settings, parts };
}

const chains = new WeakMap();
/** The job after 0, 1, ... k quarter turns (k = turnsOf): k + 1 of them, the export's first. */
function chain(data) {
  if (chains.has(data)) return chains.get(data);
  const k = turnsOf(data);
  const out = [data];
  for (let i = 0; i < k; i++) out.push(turnOnce(out[i]));
  if (k > 0) {
    // (the turned job keeps its right side free, and is never turned again)
    const last = out[k];
    const { freeSide, ...settings } = last.settings;
    out[k] = { ...last, settings: freeSide === undefined ? settings : { ...settings, freeSide: "right" } };
  }
  chains.set(data, out);
  return out;
}

/** The job as it is packed (the same data when it isn't turned). The parts' own shapes don't change. */
export function turnData(data) {
  const c = chain(data);
  return c[c.length - 1];
}

/** A placement on the export's sheet, as it lies on the turned one (turnBack's inverse). */
export function turnPlacement(placement, data) {
  const c = chain(data);
  let p = placement;
  for (let i = 0; i + 1 < c.length; i++) {
    const W = c[i].settings.sheet.width;
    p = { ...p, x: p.y, y: W - p.x, angle: norm(p.angle - 90) };
  }
  return p;
}

/** A placement on the turned sheet, back on the export's sheet. */
export function turnBack(placement, data) {
  const c = chain(data);
  let p = placement;
  for (let i = c.length - 2; i >= 0; i--) {
    const W = c[i].settings.sheet.width;
    p = { ...p, x: W - p.y, y: p.x, angle: norm(p.angle + 90) };
  }
  return p;
}

/** A layout ({ settings, placements }) made on the turned sheet, back on the export's: its settings are the export's. */
export function layoutBack(layout, data) {
  if (!turnsOf(data) || !layout) return layout;
  const { keepOut: _zones, ...settings } = data.settings;
  return { ...layout, settings, placements: layout.placements.map((p) => turnBack(p, data)) };
}

/** Placed copies ({ sheet, outline, holes, box }) on the export's sheet, as they lie on the turned one. */
export function placedTurned(placed, data) {
  const c = chain(data);
  let out = placed;
  for (let i = 0; i + 1 < c.length; i++) {
    const W = c[i].settings.sheet.width;
    const loop = (l) => l.map((q) => ({ ...q, x: q.y, y: W - q.x }));
    out = out.map((p) => ({
      ...p,
      outline: loop(p.outline),
      ...(p.holes ? { holes: p.holes.map(loop) } : {}),
      box: { x0: p.box.y0, x1: p.box.y1, y0: W - p.box.x1, y1: W - p.box.x0 },
    }));
  }
  return out;
}

const plain = new WeakMap();
/**
 * The job without its freeSide, for drawing: the turn helpers then turn a tall sheet a quarter turn, to lie wide on the
 * page, and leave a wide one, whichever side the packing keeps free.
 */
export function forDrawing(data) {
  if (data.settings.freeSide === undefined) return data;
  if (!plain.has(data)) {
    const { freeSide: _side, ...settings } = data.settings;
    plain.set(data, { ...data, settings });
  }
  return plain.get(data);
}
