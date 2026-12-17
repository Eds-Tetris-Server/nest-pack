// The packing engine behind startNesting: swap this module to change how nest-pack packs. Nothing outside nest-pack
// sees it. An engine gives
//   pack(data, { seed, quietMs, shouldStop, run, helpers, onBest, onProgress }) -> { tries, tooBig, none }
//     (parts in holes when the export asks for them: data.settings.partsInHoles)
//     run(task, payload) -> Promise: one of its tasks, worked out on a helper worker (or here when there is none);
//     helpers: how many helper workers there are; onBest({ layout, sheets, tries, tooBig, ... }) for every better layout;
//   tasks: { name: (payload) => result }, the jobs its helper workers run.
// It must be self-contained in the worker bundle: no files a host would have to copy (inline WASM, if any).
// worker.js checks every layout it gives before it leaves nest-pack.
//
// The engine is sparrow's (sparrow.js, WebAssembly); where WebAssembly can't run (a content security policy without
// wasm-unsafe-eval), SVGnest's (packer.js), as before.
import { outerNfp } from "./shapes.js";
import { pack as svgnest } from "./packer.js";
import * as sparrow from "./sparrow.js";
import { turnsOf, turnData, layoutBack } from "./turn.js";
import { checkLayout } from "./check.js";
import { commonLines, shareCuts } from "./commonline.js";

/**
 * The search for shared cuts on each best (common-line cutting) may take SHARE_PART of the time the packing has run so
 * far, at least SHARE_MIN ms and at most SHARE_MS: like Nestbolt's last tenth, it costs the packing little. The last best
 * then gets up to SHARE_MS more, when the packing stops by itself.
 */
export const SHARE_PART = 0.1, SHARE_MIN = 250, SHARE_MS = 5000;

// (a job is packed turned so that the side to keep free, settings.freeSide, is the right; without it, a sheet taller
// than wide is turned so the parts are pressed along its long edge: turn.js. Its bests and frames are turned back
// here, before anything outside the engine sees them.)
export function pack(data, options) {
  if (data.settings.commonLine !== true) return packTurned(data, options);
  // (the result's best is the last one onBest got, its cuts shared)
  const sharing = sharingCuts(data, options.onBest || (() => {}));
  return Promise.resolve(packTurned(data, { ...options, onBest: sharing })).then((r) => {
    if (sharing.last && !sharing.done) sharing.more();
    return r.best && sharing.last ? { ...r, best: { ...r.best, layout: sharing.last.layout, commonLine: sharing.last.commonLine } } : r;
  });
}

function packTurned(data, options) {
  if (!turnsOf(data)) return packWide(data, options);
  const back = (x) => x && { ...x, layout: layoutBack(x.layout, data) };
  const result = packWide(turnData(data), {
    ...options,
    onBest: options.onBest && ((best) => options.onBest(back(best))),
    ...(options.onFrame ? { onFrame: (frame) => options.onFrame(back(frame)) } : {}),
  });
  return Promise.resolve(result).then((r) => ({ ...r, ...(r.best ? { best: back(r.best) } : {}) }));
}

// (common-line cutting: every best has its parts moved a little, where that lines up more edges to cut once
// (commonline.js), and says what the shared cuts save: { shared, saved, total } in mm, and how long that took: ms)
function sharingCuts(data, onBest) {
  const started = Date.now();
  const share = (best, ms) => {
    const t = Date.now(), r = shareCuts(data, best.layout, { until: t + ms });
    const layout = r.moves && !checkLayout(data, r.layout).problems.length ? r.layout : best.layout;
    const { shared, saved, total } = commonLines(data, layout);
    const spent = Date.now() - t;
    sharing.last = { ...best, layout, commonLine: { shared, saved, total, ms: spent } };
    sharing.done = r.done;
    onBest(sharing.last);
  };
  const sharing = (best) => share(best, Math.min(SHARE_MS, Math.max(SHARE_MIN, SHARE_PART * (Date.now() - started))));
  // (the last best, where its search stopped for time: on, for up to SHARE_MS)
  sharing.more = () => share(sharing.last, SHARE_MS);
  return sharing;
}

function packWide(data, options) {
  if (!sparrow.ready() && (data.settings.keepOut?.length || data.settings.maxSheets)) {
    throw new Error("No-go zones and a sheet limit need WebAssembly, which can't run here.");
  }
  // (SVGnest's packer can't put parts in holes: it packs as if the export didn't ask)
  return sparrow.ready() ? sparrow.pack(data, { ...options, fillHoles: data.settings.partsInHoles === true }) : svgnest(data, options);
}

/** Where the frames of the next solves with `watch: true` go (null: none): one sink at a time. */
export const watch = (sink) => sparrow.watch(sink);

export const tasks = { nfp: ({ A, B }) => outerNfp(A, B), solve: (req) => sparrow.solve(req), fill: (data) => sparrow.holesPlan(data) };
