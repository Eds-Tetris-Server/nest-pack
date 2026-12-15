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
import { isTall, turnData, layoutBack } from "./turn.js";
import { checkLayout } from "./check.js";
import { commonLines, shareCuts } from "./commonline.js";

/** ms: the longest the search for shared cuts may take on one best (it usually takes well under a second). */
export const SHARE_MS = 5000;

// (a sheet taller than wide is packed turned, so the parts are pressed along its long edge: turn.js. Its bests and
// frames are turned back here, before anything outside the engine sees them.)
export function pack(data, options) {
  if (data.settings.commonLine !== true) return packTurned(data, options);
  // (the result's best is the last one onBest got, its cuts shared)
  const sharing = sharingCuts(data, options.onBest || (() => {}));
  return Promise.resolve(packTurned(data, { ...options, onBest: sharing })).then((r) =>
    (r.best && sharing.last ? { ...r, best: { ...r.best, layout: sharing.last.layout, commonLine: sharing.last.commonLine } } : r));
}

function packTurned(data, options) {
  if (!isTall(data)) return packWide(data, options);
  const back = (x) => x && { ...x, layout: layoutBack(x.layout, data) };
  const result = packWide(turnData(data), {
    ...options,
    onBest: options.onBest && ((best) => options.onBest(back(best))),
    ...(options.onFrame ? { onFrame: (frame) => options.onFrame(back(frame)) } : {}),
  });
  return Promise.resolve(result).then((r) => ({ ...r, ...(r.best ? { best: back(r.best) } : {}) }));
}

// (common-line cutting: every best has its parts moved a little, where that lines up more edges to cut once
// (commonline.js), and says what the shared cuts save: { shared, saved, total } in mm)
function sharingCuts(data, onBest) {
  const sharing = (best) => {
    let layout = best.layout;
    const r = shareCuts(data, layout, { until: Date.now() + SHARE_MS });
    if (r.moves && !checkLayout(data, r.layout).problems.length) layout = r.layout;
    const { shared, saved, total } = commonLines(data, layout);
    sharing.last = { ...best, layout, commonLine: { shared, saved, total } };
    onBest(sharing.last);
  };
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
