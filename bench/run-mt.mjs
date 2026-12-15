// node bench/run-mt.mjs <job.json> <svgnest|sparrow> [--workers N] [--seconds 60] [--at 5,10,30,60] [--seed 1] [--no-bound] [--window K] [--window-seconds S] [--window-on best|pass] [--window-share F] [--window-margin SHEETS] [--save layout.json]
// (--no-bound: passes are not told the best so far, so none stops early; --watch: frames from one pass at a time, at most one per --frame-ms ms)
// Packs as a host would: one main thread and N - 1 helper threads (worker_threads, default: the cores - 1 in all), the
// engine's tasks sent round them. Prints one JSON line: when each better layout came, and the best at each mark.
import { readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { Worker } from "node:worker_threads";
import { performance as perf } from "node:perf_hooks";
import { parseExport, checkLayout, lastSheetUse } from "../src/index.js";
import { applyFill } from "../src/holes.js";
import { pack as svgnest } from "../src/packer.js";
import * as sparrow from "../src/sparrow.js";
import { isTall, turnData, layoutBack } from "../src/turn.js";

const [file, engine, ...rest] = process.argv.slice(2);
const opt = (name, d) => { const i = rest.indexOf(`--${name}`); return i < 0 ? d : rest[i + 1]; };
const workers = Number(opt("workers", Math.max(2, cpus().length - 1)));
const seconds = Number(opt("seconds", 60));
const marks = opt("at", "5,10,30,60").split(",").map(Number);
const seed = Number(opt("seed", 1));
const { data: original, error } = parseExport(readFileSync(file, "utf8"));
if (error) throw new Error(error);
// --holes open: holes opened to the outside for the packer; --holes fill: holes filled first (a plan from
// bench/fill-plan.mjs, --plan <file>), the filled parts packed as one
const holes = opt("holes", "none");
let data = original, expand = (l) => l;
if (holes === "fill" && opt("plan")) {
  const filled = applyFill(original, JSON.parse(readFileSync(opt("plan"), "utf8")));
  data = filled.data;
  expand = filled.expand;
}

const helpers = [];
let finished = 0;     // jobs the helpers finished (passes, in any order: tries counts them in pass order)
const load = [];
let job = 0;
const waiting = new Map();
for (let i = 0; i < workers - 1; i++) {
  const w = new Worker(new URL("./task-thread.mjs", import.meta.url));
  w.on("message", ({ id, result, frame }) => {
    if (frame !== undefined) return framesOf.get(id)?.(frame);
    framesOf.delete(id);
    waiting.get(id)(result);
    waiting.delete(id);
    finished++;
  });
  helpers.push(w);
  load.push(0);
}
const framesOf = new Map();
const run = (task, payload, onFrame) => new Promise((done) => {
  const id = job++;
  if (onFrame) framesOf.set(id, onFrame);
  const at = load.indexOf(Math.min(...load));     // the least busy helper
  load[at]++;
  waiting.set(id, (result) => { load[at]--; done(result); });
  helpers[at].postMessage({ id, task, payload });
});

const t0 = performance.now();
const elu0 = perf.eventLoopUtilization();     // how busy the main thread is (handing out passes, scoring and checking answers)
const elapsed = () => (performance.now() - t0) / 1000;
const bests = [];
let bestLayout = null; // --save: the best layout, and every best's time and score, written at the end
const onBest = (b) => {
  bestLayout = expand(b.layout);
  const check = checkLayout(original, bestLayout);
  const use = lastSheetUse(original, check.placed);
  // parts lying in another part's hole (a point of theirs inside one of its holes)
  const inside = (pt, q) => { let w = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) { const a = q[i], c = q[j]; if ((a.y > pt.y) !== (c.y > pt.y) && pt.x < ((c.x - a.x) * (pt.y - a.y)) / (c.y - a.y) + a.x) w = !w; } return w; };
  const inHoles = check.placed.filter((p) => check.placed.some((o) => o !== p && o.sheet === p.sheet && o.holes.some((h) => inside(p.outline[0], h)))).length;
  bests.push({ s: +elapsed().toFixed(2), inHoles, sheets: b.sheets, ok: !check.problems.length, missing: check.missing.reduce((n, m) => n + m.count, 0), used: use && +use.used.toFixed(3), covered: use && +use.covered.toFixed(3), efficiency: use && +use.efficiency.toFixed(3) });
};
let rejected = 0, cut = 0, frames = 0;
// --watch: frames on all along, as the page's watch section open (counted, then dropped: the page's drawing isn't here)
const watching = rest.includes("--watch");
const options = { ...(watching ? { onFrame: () => { frames++; }, watching: () => true, frameMs: Number(opt("frame-ms", 0)) } : {}), noBound: rest.includes("--no-bound"), window: Number(opt("window", 0)), windowSeconds: Number(opt("window-seconds", 0)), windowOn: opt("window-on", "pass"), windowShare: Number(opt("window-share", 0)), windowMargin: opt("window-margin") == null ? undefined : Number(opt("window-margin")), fillHoles: holes === "fill" && !opt("plan"), onProgress: (p) => { rejected = p.rejected; cut = p.cut || 0; }, openHoles: holes === "open", seed, quietMs: Infinity, shouldStop: () => elapsed() >= seconds, onBest, run: helpers.length ? run : undefined, helpers: helpers.length };
const hard = setTimeout(() => finish("hard stop"), (seconds + 120) * 1000);
let result;
try {
  result = await (engine === "sparrow" ? sparrowTurned(data, options) : svgnest(data, options));
} finally {
  finish();
}
function finish(note) {
  clearTimeout(hard);
  const at = marks.map((s) => ({ s, ...(bests.filter((b) => b.s <= s).at(-1) || { sheets: null }) }));
  const copies = original.parts.reduce((n, p) => n + p.copies, 0);
  console.log(JSON.stringify({ job: file.split("/").pop().replace(".json", ""), engine, holes, workers, seed, parts: data.parts.length, copies, firstS: bests[0]?.s ?? null, rejected, cut, bound: !options.noBound, watching, frames, at, bests: bests.length, tries: result?.tries, finished, mainBusy: +perf.eventLoopUtilization(elu0).utilization.toFixed(2), endS: +elapsed().toFixed(1), ...(note ? { note } : {}) }));
  if (opt("save") && bestLayout) writeFileSync(opt("save"), JSON.stringify({ placements: bestLayout.placements, bests }));
  for (const h of helpers) h.terminate();
  process.exit(0);
}

// sparrow as the engine runs it (src/engine.js): a tall sheet packed turned, along its long edge, and turned back
function sparrowTurned(data, options) {
  if (!isTall(data)) return sparrow.pack(data, options);
  const back = (x) => x && { ...x, layout: layoutBack(x.layout, data) };
  return sparrow.pack(turnData(data), { ...options, onBest: options.onBest && ((b) => options.onBest(back(b))) })
    .then((r) => ({ ...r, ...(r.best ? { best: back(r.best) } : {}) }));
}
