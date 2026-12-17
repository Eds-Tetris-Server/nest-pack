// The nest-pack page: paste the export from Nest's External tab (or open its Link), nest it with nest-pack (../src/,
// the same files as the package), show the best layout so far.
// (only what API.md promises, so any other tool can do all this page does: test/api-doc.test.js)
import { parseExport, startNesting, canWatch, checkLayout, lastSheetUse, svg, frameSvg, toDxf, commonLines } from "../src/index.js";

const $ = (id) => document.getElementById(id);

// #nest=<export> (the Link box in Nest's External tab) fills in the export and starts nesting. The address then goes
// back to the plain page, so a reload or a bookmark does not carry the parts. #demo loads the demo, and stays; #watch
// loads it with Watch it work open; #texas loads Rhode Islands in Texas, also with it open; #plates160, #laser and #6995 load those demos.
function fromHash() {
  const hash = location.hash;
  if (hash === "#demo") { loadDemo(); return; }
  if (hash === "#watch") { $("nestlive").open = true; loadDemo(); return; }
  if (hash === "#texas") { loadTexas(); return; }
  if (hash === "#plates160") { loadDemo("demo-160.json"); return; }
  if (hash === "#laser") { loadDemo("demo-laser.json"); return; }
  if (hash === "#6995") { loadDemo("demo-6995.json"); return; }
  if (!hash.startsWith("#nest=")) return;
  history.replaceState(null, "", location.pathname + location.search);
  let text = hash.slice("#nest=".length);
  try {
    text = decodeURIComponent(text);
  } catch {
    // Not encoded right: parseExport() below says what is wrong with it.
  }
  $("nestin").value = text;
  holesFromExport(text);
  sideFromExport(text);
  start();
}
addEventListener("hashchange", fromHash);

// Parts in holes is the export's (settings.partsInHoles): the box shows what an export says when it is pasted or loaded,
// and what the box says is what gets packed; set otherwise than the export says, it reads "(override)".
// (Common-line cutting and its kerf are only the export's: the page runs the job as it is.)
let holesSaid;
function holesFromExport(text) {
  holesSaid = undefined;
  try {
    const said = JSON.parse(text)?.settings?.partsInHoles;
    if (typeof said === "boolean") $("nestholes").checked = holesSaid = said;
  } catch {
    // (not JSON: parseExport says so when it nests)
  }
  holesMark();
}
function holesMark() {
  $("nestholesoverride").hidden = holesSaid === undefined || $("nestholes").checked === holesSaid;
}
$("nestin").addEventListener("input", () => holesFromExport($("nestin").value));
$("nestholes").addEventListener("change", holesMark);

// The side of the last sheet kept free is the export's too (settings.freeSide), the same way: "automatic" when the
// export doesn't say, and "(override)" when the box says otherwise than the export.
let sideSaid = "";
function sideFromExport(text) {
  sideSaid = "";
  try {
    const said = JSON.parse(text)?.settings?.freeSide;
    if (["right", "left", "top", "bottom"].includes(said)) sideSaid = said;
  } catch {
    // (not JSON: parseExport says so when it nests)
  }
  $("nestside").value = sideSaid;
  sideMark();
}
function sideMark() {
  $("nestsideoverride").hidden = $("nestside").value === sideSaid;
}
$("nestin").addEventListener("input", () => sideFromExport($("nestin").value));
$("nestside").addEventListener("change", sideMark);

// ---------------------------------------------------------------- nesting

let nesting = null;                   // nest-pack's { done, stop() } while it runs
let data = null;
let started = 0;
let timer = null;
let tries = 0;
let best = null;
let ended = "";

function plural(n, word, many = `${word}s`) { return `${n} ${n === 1 ? word : many}`; }

function stopNesting() {
  if (nesting) nesting.stop();
  nesting = null;
  clearInterval(timer);
  liveOn = false;
  liveQueue = [];
  latest = null;
}

// ---------------------------------------------------------------- watch it work

// The engine sends every step, far faster than the eye. Slowed down: they are played back at a pace that can be
// followed, behind the packing itself; a try is played to its end, the next one played is the newest try already
// finished (one where parts are pushed in, when there is one), so the tries in between are skipped. Live: the newest
// step is drawn at each screen refresh, the ones in between are never seen. The pace can be changed while it runs.
let liveQueue = [];
let latest = null;
let drawQueued = false;
let livePlaying = false;
let liveOn = false;
let playingPass = -1;
/** ms each kind of step stays on screen. */
const STEP_MS = { place: 45, push: 170, press: 60, "gave up": 1200, fill: 70, full: 250, window: 100, move: 400, swap: 400 };

// The last sheets searched together after each try (work in progress): on only where the page asks for it,
// <html data-window>, as the artifact build does. The settings the bench found best: every sheet, 30 s at most.
const SHEET_WINDOW = document.documentElement.hasAttribute("data-window")
  ? { sheets: 1000, seconds: 30, share: 1, margin: 0.1 } : null;

function drawLive(frame) {
  // (a sheet taller than wide is drawn lying, as it is packed, so it fits the page as a wide one does)
  $("nestliveview").innerHTML = frameSvg(data, frame, { lying: true });
  $("nestliveview").classList.toggle("window", frame.window != null && frame.sheet > frame.window);
  // (one short line of about the same length whatever happens, so the page doesn't jump: the part's name and the
  // overlaps are in the picture)
  const line = $("nestlivestate");
  line.classList.add("ticker");
  line.classList.toggle("stuck", frame.stage === "gave up");
  if (frame.stage === "fill" || frame.stage === "full") {
    line.textContent = `Filling holes · ${frame.host} · ${frame.inside} in` + (frame.stage === "full" ? ` · no room left for ${frame.part}` : "");
    return;
  }
  if (frame.window != null) {
    const sheets = frame.sheet > frame.window ? `sheets ${frame.window + 1}–${frame.sheet + 1} together` : `sheet ${frame.sheet + 1}`;
    line.textContent = `Try ${frame.pass + 1} · ${sheets} · ` + (
      frame.stage === "move" ? `moving ${frame.part} to an earlier sheet` :
      frame.stage === "swap" ? `swapping ${frame.part} with a part on an earlier sheet` :
      "pressing the last sheet to the left");
    return;
  }
  line.textContent = `Try ${frame.pass + 1} · sheet ${frame.sheet + 1} · ` + (
    frame.stage === "gave up" ? "a part got stuck, kept for later" :
    frame.stage === "place" ? "placing the parts" :
    frame.stage === "push" ? "pushing a part in" :
    "pressing to the left");
}

/** The next frame to show: the rest of the try being played, then the newest finished try (see above). */
function nextLiveFrame() {
  if (liveQueue.length && liveQueue[0].pass !== playingPass) {
    const newest = liveQueue[liveQueue.length - 1].pass;
    const done = liveQueue.filter((f) => f.pass < newest);
    const pushing = done.filter((f) => f.stage === "push" || f.stage === "gave up");
    const pick = (pushing.length ? pushing : done).reduce((p, f) => Math.max(p, f.pass), -1);
    playingPass = pick >= 0 ? pick : newest;
    liveQueue = liveQueue.filter((f) => f.pass >= playingPass);
  }
  return liveQueue.shift();
}

function playLive() {
  if (!liveOn || !liveQueue.length) { livePlaying = false; return; }
  livePlaying = true;
  const frame = nextLiveFrame();
  drawLive(frame);
  setTimeout(playLive, STEP_MS[frame.stage] ?? 100);
}

function drawLatest() {
  drawQueued = false;
  if (liveOn && latest) drawLive(latest);
}

function onFrame(frame) {
  if (!$("nestlive").open) return;     // (closed: the watched pass still running is not drawn)
  if ($("nestpace").value === "live") {
    latest = frame;
    liveQueue = [];
    playingPass = -1;
    if (!drawQueued) { drawQueued = true; requestAnimationFrame(drawLatest); }
    return;
  }
  liveQueue.push(frame);
  if (!livePlaying) playLive();
}

function showState() {
  const seconds = Math.floor((performance.now() - started) / 1000);
  const total = data.parts.reduce((n, p) => n + p.copies, 0);
  let head;
  if (!best) head = ended ? "No layout found" : "Nesting...";
  else {
    const placed = best.layout.placements.length;
    head = `${placed === total ? "All" : `${placed} of`} ${plural(total, "part")} on ${plural(best.sheets, "sheet")}`;
  }
  $("nesthead").textContent = head;
  const use = best && best.use ?
    `${Math.round(best.use.efficiency * 100)}% packed, ${Math.round(best.use.free)} mm free on the ${best.sheets === 1 ? "sheet" : "last sheet"}. ` : "";
  // (common-line cutting: how much less there is to cut)
  const cl = best && best.commonLine;
  const shared = cl && cl.total > 0 ? `Shared cuts: ${Math.round((100 * cl.saved) / cl.total)}% less cutting (${Math.round(cl.saved)} mm). ` : "";
  // (what to do next, or why it ended, on a line of its own: #neststate keeps the line break)
  $("neststate").textContent = use + shared + `${plural(tries, "try", "tries")} in ${seconds} s.\n` +
    (ended || "Press Stop when result is adequate.");
  $("nestcard").classList.toggle("finished", !!ended);
  $("neststop").hidden = !!ended;
}

function showBest() {
  const check = checkLayout(data, best.layout);
  best.use = lastSheetUse(data, check.placed);
  const common = data.settings.commonLine ? commonLines(data, best.layout, check.placed).sheets : undefined;
  $("nestview").innerHTML = svg(data, check.placed, best.sheets, 0, { lying: true, common });
  // nest-pack's layout carries the settings it was made for, so Nest can tell one made for another sheet or distance.
  const text = JSON.stringify(best.layout);
  $("nestout").value = check.problems.length ? "" : text;
  $("nestcopy").disabled = !!check.problems.length;
  $("nestdxf").disabled = !!check.problems.length;
  $("nestcopied").textContent = "";
  const list = $("nestmissing");
  list.replaceChildren();
  const tooBig = new Set(best.tooBig || []);
  for (const m of check.missing) {
    const li = document.createElement("li");
    li.textContent = `${plural(m.count, "copy", "copies")} of "${m.id}" ` +
      (tooBig.has(m.id) ? "cannot fit on the sheet at any allowed angle." : "did not fit.") +
      " Onshape parks it left of the sheets.";
    list.append(li);
  }
  for (const p of check.problems) {               // never expected: nest-pack only passes on layouts that pass
    const li = document.createElement("li");
    li.textContent = p;
    list.append(li);
  }
  list.hidden = !list.children.length;
}

// Nest's Exported parts box (and so its Link) holds at most this many characters: a longer export comes out cut off.
const BOX = 100000;
// The start of an export that does not read as JSON: it was cut off (or only part of it was copied).
function cutOff(text) {
  if (!text.startsWith('{"format"')) return false;
  try { JSON.parse(text); return false; } catch { return true; }
}
function cutOffMessage(text) {
  const size = text.length.toLocaleString("en-US");
  return text.length >= BOX - 1000
    ? `This export is cut off at ${size} characters: Nest's box holds at most ${BOX.toLocaleString("en-US")}. ` +
      "Nest fewer parts at a time (two Nest features, for example), and export each."
    : `This export is cut off after ${size} characters. Copy all of the Exported parts box (Ctrl+A, Ctrl+C) and paste it again.`;
}

function start() {
  stopNesting();
  $("nestproblem").hidden = true;
  const text = $("nestin").value.trim();
  let parsed = parseExport(text);
  // (the boxes' answers go in the export as its settings.partsInHoles and settings.freeSide; a "nest-layout 3" export,
  // which can't carry them, is read as 4, which differs from 3 only by the settings it adds)
  if (!parsed.error) {
    const { freeSide: _side, ...settings } = parsed.data.settings;
    const side = $("nestside").value;
    parsed = parseExport({ ...parsed.data, format: "nest-layout 4", settings: { ...settings, partsInHoles: $("nestholes").checked, ...(side ? { freeSide: side } : {}) } });
  }
  if (parsed.error && cutOff(text)) parsed.error = cutOffMessage(text);
  if (!parsed.error && !canWatch() && (parsed.data.settings.keepOut?.length || parsed.data.settings.maxSheets)) {
    parsed.error = "No-go zones and a limit on the sheets need WebAssembly, which is off in this browser.";
  }
  if (parsed.error) {
    $("nestcard").hidden = true;
    $("nestproblem").textContent = parsed.error;
    $("nestproblem").hidden = false;
    return;
  }
  data = parsed.data;
  best = null;
  tries = 0;
  ended = "";
  started = performance.now();
  $("nestview").innerHTML = svg(data, [], 1, 0, { lying: true });
  $("nestout").value = "";
  $("nestcopy").disabled = true;
  $("nestdxf").disabled = true;
  $("nestmissing").hidden = true;
  $("nestcard").hidden = false;
  // Watch it work: a section, closed at first. Frames come from one helper's passes only while it is open (the others
  // pack as they would), so it can be opened and closed as it runs.
  const can = canWatch();
  $("nestlive").hidden = false;
  $("nestliveview").hidden = !can;
  $("nestpace").hidden = !can;
  $("nestliveview").innerHTML = "";
  $("nestlivestate").textContent = can ? "Starting..."
    : "Watching needs WebAssembly, which is off in this browser: it packs without it (SVGnest's method, slower), unwatched.";
  liveOn = can;
  liveQueue = [];
  latest = null;
  playingPass = -1;
  $("nestlivestate").classList.remove("ticker");
  showState();
  timer = setInterval(showState, 100);
  // The seed is the text as pasted, spaces and all: the same text runs the same tries, and a space anywhere runs others.
  const run = startNesting(data, {
    seed: $("nestin").value,
    ...(SHEET_WINDOW ? { sheetWindow: SHEET_WINDOW } : {}),
    onBest: (b) => { best = b; tries = b.tries; showBest(); showState(); },
    onProgress: (p) => { tries = p.tries; },
    ...(can ? { onFrame, watching: $("nestlive").open } : {}),
  });
  nesting = run;
  run.done.then((result) => {
    if (nesting !== run || result.stopped) return;       // a newer run, or Stop (which says so itself)
    ended = result.none ? "No part fits on the sheet." : "No better layout in the last minute, so it stopped.";
    if (result.none) best = null;
    nesting = null;
    clearInterval(timer);
    showState();
  }, () => {
    if (nesting !== run) return;
    ended = "The browser could not run the nesting.";
    nesting = null;
    $("nestlive").hidden = true;
    clearInterval(timer);
    showState();
  });
  $("nestcard").scrollIntoView({ block: "nearest" });
}

$("nestgo").addEventListener("click", start);
// An export saved as a file (a big one is easier so than pasted): picked with Open a file, or dropped on the box.
async function openFile(file) {
  if (!file) return;
  $("nestin").value = (await file.text()).trim();
  holesFromExport($("nestin").value);
  sideFromExport($("nestin").value);
  start();
}
$("nestopen").addEventListener("click", () => $("nestfile").click());
$("nestfile").addEventListener("change", () => { openFile($("nestfile").files[0]); $("nestfile").value = ""; });
$("nestin").addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); });
$("nestin").addEventListener("drop", (e) => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  openFile(e.dataTransfer.files[0]);
});
// The demo: a robot's plates, as Nest exports them. (Or another export in site/.)
async function loadDemo(file = "demo.json") {
  try {
    const response = await fetch(new URL(file, import.meta.url));
    if (!response.ok) throw new Error(response.statusText);
    $("nestin").value = (await response.text()).trim();
    holesFromExport($("nestin").value);
    sideFromExport($("nestin").value);
  } catch {
    $("nestproblem").textContent = "The demo could not be loaded.";
    $("nestproblem").hidden = false;
    return;
  }
  start();
}
$("nestdemo").addEventListener("click", () => loadDemo());
// Robot plates from FRC teams' public Onshape documents: 160 on 1000 × 600 sheets, the first already partly cut (a
// keep-out where its used corner is); and those plus 11 more, two of each (342), on a 3000 × 1500 laser bed, 2 mm apart.
$("nest160").addEventListener("click", () => loadDemo("demo-160.json"));
$("nestlaser").addEventListener("click", () => loadDemo("demo-laser.json"));
// Team 6995's elevator, by JB (published with their permission): a real job on 1 × 2 ft sheets, standing, so packed
// along their long edge; its gear's teeth are splines.
$("nest6995").addEventListener("click", () => loadDemo("demo-6995.json"));
// How many Rhode Islands (the mainland) fit in Texas: one sheet, everything outside Texas a no-go zone, 1 mm = 1 km. 272 of them have
// Texas's area. Outlines: US Census Bureau cartographic boundaries (1:500,000, 2023), drawn equal-area.
function loadTexas() {
  $("nestlive").open = true;
  loadDemo("demo-texas.json");
}
$("nesttexas").addEventListener("click", loadTexas);
// Watch it work, opened or closed: frames from the next pass on, or none.
function watchToggled() {
  const open = $("nestlive").open;
  if (nesting) nesting.watch(open);
  if (!open) { liveQueue = []; latest = null; playingPass = -1; }
}
$("nestlive").addEventListener("toggle", watchToggled);
watchToggled();
$("neststop").addEventListener("click", () => {
  stopNesting();
  ended = "Stopped.";
  showState();
});
$("nestcopy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("nestout").value);
    $("nestcopied").textContent = "Copied. Paste it into Layout in Nest's External tab.";
  } catch {
    // (no clipboard API: a page not on https, such as a preview on the local network) the text selected and copied
    // the older way, which still works there; else it stays selected to copy by hand
    const out = $("nestout");
    out.focus();
    out.select();
    out.setSelectionRange(0, out.value.length);
    let copied = false;
    try { copied = document.execCommand("copy"); } catch { copied = false; }
    $("nestcopied").textContent = copied ? "Copied. Paste it into Layout in Nest's External tab." : "Selected: copy it with Ctrl+C (or hold it and Copy).";
  }
});

// The layout as a DXF to cut from: every sheet side by side, outlines and holes on layers of their own (toDxf, API.md).
$("nestdxf").addEventListener("click", () => {
  if (!best || !data) return;
  let text;
  try {
    text = toDxf(data, best.layout);
  } catch (error) {
    $("nestcopied").textContent = error.message;
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/dxf" }));
  link.download = `nest-pack ${best.sheets} ${best.sheets === 1 ? "sheet" : "sheets"}.dxf`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  $("nestcopied").textContent = "DXF saved, in mm: outlines on CUT-OUTSIDE, holes on CUT-INSIDE (cut those first), the sheets' edges on SHEET (not to cut).";
});

fromHash();
