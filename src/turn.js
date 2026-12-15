// Packing along the sheet's long edge. The engines press parts toward x = 0 and leave the offcut at the right, so on a
// sheet taller than wide they would fill across its short side and leave a long strip. Such a job is packed turned a
// quarter turn (clockwise): the sheet lies wide, and its bottom edge (y = 0) is where the parts are pressed. Every
// layout is turned back before it leaves, so hosts, the export and the layout keep the sheet as the export has it.
//
// A point (x, y) of the export's sheet, W wide, is (y, W - x) on the turned one; a part at angle a there lies at a - 90.
// A quarter turn, not a mirror: what faces up still faces up.

const norm = (a) => ((a % 360) + 360) % 360;

/** Whether a job is packed turned: its sheet is taller than wide. */
export const isTall = (data) => data.settings.sheet.height > data.settings.sheet.width;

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

const turned = new WeakMap();
/** The job as it is packed on a tall sheet (the same data for a wide one). The parts' own shapes don't change. */
export function turnData(data) {
  if (!isTall(data)) return data;
  if (turned.has(data)) return turned.get(data);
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
  const result = { ...data, settings, parts };
  turned.set(data, result);
  return result;
}

/** A placement on the export's sheet, as it lies on the turned one (turnBack's inverse). */
export function turnPlacement(placement, data) {
  const W = data.settings.sheet.width;
  return { ...placement, x: placement.y, y: W - placement.x, angle: norm(placement.angle - 90) };
}

/** A placement on the turned sheet, back on the export's sheet. */
export function turnBack(placement, data) {
  const W = data.settings.sheet.width;
  return { ...placement, x: W - placement.y, y: placement.x, angle: norm(placement.angle + 90) };
}

/** A layout ({ settings, placements }) made on the turned sheet, back on the export's: its settings are the export's. */
export function layoutBack(layout, data) {
  if (!isTall(data) || !layout) return layout;
  const { keepOut: _zones, ...settings } = data.settings;
  return { ...layout, settings, placements: layout.placements.map((p) => turnBack(p, data)) };
}

/** Placed copies ({ sheet, outline, holes, box }) on the export's sheet, as they lie on the turned one. */
export function placedTurned(placed, data) {
  const W = data.settings.sheet.width;
  const loop = (l) => l.map((q) => ({ ...q, x: q.y, y: W - q.x }));
  return placed.map((p) => ({
    ...p,
    outline: loop(p.outline),
    ...(p.holes ? { holes: p.holes.map(loop) } : {}),
    box: { x0: p.box.y0, x1: p.box.y1, y0: W - p.box.x1, y1: W - p.box.x0 },
  }));
}
