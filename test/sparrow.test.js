// The sparrow engine (WebAssembly, run here without workers): every layout passes the check, flips and turns come back
// right, grain and "up" are kept, a part too big for the sheet is reported, and a seed repeats its layouts.
import test from "node:test";
import assert from "node:assert/strict";
import * as sparrow from "../src/sparrow.js";
import { checkLayout } from "../src/check.js";
import { cornerPart, exportOf, fixture, fromV2, lPart, pacPart, parsed, rationalDisc, wavePart } from "./helpers.js";

async function run(data, maxTries = 2, seed = 1) {
  const bests = [];
  const result = await sparrow.pack(data, { maxTries, seed, onBest: (b) => bests.push(b) });
  assert.ok(result.best, "a layout");
  for (const b of bests) assert.deepEqual(checkLayout(data, b.layout).problems, []);
  const layout = result.best.layout;
  assert.deepEqual(layout.settings, data.settings, "settings echoed");
  const byId = new Map(data.parts.map((p) => [p.id, p]));
  for (const p of layout.placements) assert.equal(p.check, byId.get(p.id).check, "check echoed");
  return { layout, result, bests };
}

test("the engine loads here", () => assert.equal(sparrow.ready(), true));

test("sparrow: v2 sample, every part placed, none turned over", async () => {
  const data = parsed(fromV2(fixture("sample-export.json")));
  const { layout } = await run(data);
  assert.deepEqual(checkLayout(data, layout).missing, []);
  assert.ok(layout.placements.every((p) => p.flip === undefined));
});

test("sparrow: splines, arcs, holes and parts turned over pass the check", async () => {
  const data = parsed(exportOf([wavePart(), rationalDisc(), cornerPart(), pacPart(), lPart({ copies: 12 })]));
  const { layout } = await run(data, 3);
  assert.deepEqual(checkLayout(data, layout).missing, []);
  for (const p of layout.placements) if (p.flip) assert.ok(["Wave", "Disc", "L"].includes(p.id), `${p.id} turned over`);
});

test("sparrow: every turn and flip of an uneven part maps back exactly", async () => {
  // one part, many copies on a tight sheet, so it is placed at every angle and both sides up
  const data = parsed(exportOf([lPart({ copies: 30 })], { sheet: { width: 400, height: 300, margin: 5 }, distance: 3, grain: "width" }));
  const seen = new Set();
  for (const seed of [1, 2, 3]) {
    const { layout } = await run(data, 1, seed);
    for (const p of layout.placements) seen.add(`${p.angle}${p.flip ? "f" : ""}`);
  }
  assert.ok(seen.size >= 4, `poses seen: ${[...seen]}`);
});

test("sparrow: grain, only the listed angles", async () => {
  const data = parsed(exportOf([lPart({ angles: [90, 270], up: "fixed" }), cornerPart({ angles: [0, 180] })]));
  const { layout } = await run(data);
  for (const p of layout.placements) assert.ok((p.id === "L" ? [90, 270] : [0, 180]).includes(p.angle), `${p.id} at ${p.angle}`);
  assert.ok(layout.placements.every((p) => p.flip === undefined));
});

test("sparrow: a part bigger than the sheet is reported, not placed", async () => {
  const data = parsed(exportOf([lPart(), cornerPart({ outline: [0, 0, 0, 2000, 0, 0, 2000, 80, 0, 0, 80, 0], w: 2000, h: 80 })]));
  const { result } = await run(data, 1);
  assert.deepEqual(result.tooBig, ["Humps"]);
});

test("sparrow: the same seed gives the same layouts", async () => {
  const data = parsed(exportOf([wavePart(), pacPart(), lPart({ copies: 8 })]));
  const a = await run(data, 3, 7), b = await run(data, 3, 7);
  assert.deepEqual(a.bests.map((x) => [x.tries, x.layout]), b.bests.map((x) => [x.tries, x.layout]));
});

test("sparrow: a part too long for the sheet square on, or at 45°, is turned to the angle it fits at, from the first pass", async () => {
  // 1050 × 40 in 980 × 580: square on too long, at 45° too tall; at about 30° it fits
  const data = parsed(exportOf([cornerPart({ outline: [0, 0, 0, 1050, 0, 0, 1050, 40, 0, 0, 40, 0], w: 1050, h: 40, copies: 2 })]));
  const result = await sparrow.pack(data, { maxTries: 1 });
  assert.equal(result.best.layout.placements.length, 2);
  assert.deepEqual(result.tooBig, []);
  const check = checkLayout(data, result.best.layout);
  assert.deepEqual(check.problems, []);
  for (const pl of result.best.layout.placements) assert.ok(pl.angle % 90 !== 0, `turned on the slant (${pl.angle}°)`);
});

test("sparrow: the angle a slanted part is turned to is the best one, not the nearest step of a sweep", async () => {
  // 1113 × 20 fits 980 × 580 only around 30.0025°, where it leaves 6.14 mm. Solved, that is the angle it gets; the
  // 0.5° sweep this replaced could only offer 30°, which is 0.0025° off and leaves slightly less room.
  const data = parsed(exportOf([cornerPart({ outline: [0, 0, 0, 1113, 0, 0, 1113, 20, 0, 0, 20, 0], w: 1113, h: 20 })]));
  const result = await sparrow.pack(data, { maxTries: 3 });
  assert.equal(result.best.layout.placements.length, 1);
  assert.deepEqual(checkLayout(data, result.best.layout).problems, []);
  // the part may be turned over or end for end, so the angle counts mod 180, either way round
  const a = ((result.best.layout.placements[0].angle % 180) + 180) % 180;
  const off = Math.min(Math.abs(a - 30.0025), Math.abs(180 - a - 30.0025));
  assert.ok(off < 0.02, `turned to the angle that leaves the most room (${a}°, ${off.toFixed(3)}° off)`);
});

test("sparrow: when no part fits, it says so (none), as SVGnest's packer does", async () => {
  const data = parsed(exportOf([cornerPart({ outline: [0, 0, 0, 2000, 0, 0, 2000, 80, 0, 0, 80, 0], w: 2000, h: 80 })]));
  // (it says so once a pass has tried the 45° steps too: the third)
  const result = await sparrow.pack(data, { maxTries: 3 });
  assert.equal(result.none, true);
  assert.equal(result.best, null);
  assert.deepEqual(result.tooBig, ["Humps"]);
});

test("sparrow: watching it work sends frames and finds the same layouts", async () => {
  // a tight sheet, so copies are pushed in and some given up on
  const data = parsed(exportOf([lPart({ copies: 30 })], { sheet: { width: 400, height: 300, margin: 5 }, distance: 3, grain: "width" }));
  const frames = [];
  const watched = await sparrow.pack(data, { maxTries: 2, seed: 7, onFrame: (f) => frames.push(f) });
  const plain = await sparrow.pack(data, { maxTries: 2, seed: 7 });
  assert.deepEqual(watched.best.layout, plain.best.layout, "frames only look: the same layout");
  assert.ok(frames.length > 3, `frames (${frames.length})`);
  const stages = new Set(frames.map((f) => f.stage));
  for (const s of stages) assert.ok(["place", "push", "gave up", "press"].includes(s), s);
  assert.ok(stages.has("place") && stages.has("push"), [...stages].join(", "));
  for (const f of frames) {
    assert.ok(f.pass === 0 || f.pass === 1);
    assert.ok(f.layout.placements.every((p) => p.sheet <= f.sheet && p.id === "L"));
    if (f.stage === "push" || f.stage === "gave up") assert.equal(f.part, "L");
  }
});

test("sparrow: the last sheets searched together (window) give a good layout, never worse than the pass without", async () => {
  // L parts (some may be turned over, some not), discs and humps over a few small sheets
  const data = parsed(exportOf([lPart({ copies: 9 }), lPart({ id: "L fixed", check: "16,17,18", copies: 5, up: "fixed" }),
    rationalDisc({ copies: 8 }), cornerPart({ copies: 2 })], { sheet: { width: 260, height: 160, margin: 5 }, distance: 3 }));
  let windowed = 0;
  for (const seed of [1, 2, 3]) {
    const req = { ...sparrow.request(data, { pass: 1 }), seed };
    const plain = sparrow.solve(req);
    const answer = sparrow.solve({ ...req, window: 3, window_seconds: 2 });
    assert.ok(plain.sheets >= 2, "more than one sheet");
    const check = checkLayout(data, sparrow.toLayout(data, answer));
    assert.deepEqual(check.problems, [], `seed ${seed}`);
    assert.deepEqual(check.missing, [], `seed ${seed}`);
    assert.ok(answer.window, "the window ran");
    assert.ok(answer.window.after <= answer.window.before + 1e-6, "the last sheet got no longer");
    assert.ok(answer.sheets <= plain.sheets, "no more sheets than without it");
    if (answer.sheets < plain.sheets || answer.window.after < answer.window.before - 1) windowed++;
  }
  assert.ok(windowed > 0, "the window shortened something");
});

test("sparrow: a watched window sends frames of its sheets, every copy in each, ending on what it found", async () => {
  const data = parsed(exportOf([lPart({ copies: 9 }), rationalDisc({ copies: 8 }), cornerPart({ copies: 2 })],
    { sheet: { width: 260, height: 160, margin: 5 }, distance: 3 }));
  const total = data.parts.reduce((n, p) => n + p.copies, 0);
  const frames = [];
  await sparrow.pack(data, { maxTries: 2, seed: 1, window: 1000, windowSeconds: 1, onFrame: (f) => { if (f.window != null) frames.push(f); } });
  assert.ok(frames.length > 0, "frames of the window");
  for (const f of frames) {
    assert.ok(["window", "move", "swap"].includes(f.stage), f.stage);
    assert.ok(f.sheet >= f.window, "its last sheet is not before its first");
    assert.equal(f.layout.placements.length, total, "every copy in the frame");
  }
});

// A part that fits TIGHTLY used to be called too big, when every part carried its own angles: pass 0 is the throwaway
// probe (effort 0, 20 iters, no compression) and the packer is stochastic, so it places nothing on a tight fit --
// and a pass that placed nothing used to end the whole run as long as no part could take the 45 degree steps. Jobs
// from Nest and Sheet layout all carry angles, so this was reachable from the app, not only in theory.
test("sparrow: a tight fit is not called too big, and an impossible one still stops at once", async () => {
  // a 20 mm square into a 22 mm pocket in a zone: 1 mm clear on every side, and the only way in is straight down
  const pocket = (w, h) => ({
    format: "nest-layout 4", units: "mm",
    settings: { sheet: { width: 100, height: 100, margin: 0 }, distance: 0,
      keepOut: [{ outline: [0, 0, 0, 100, 0, 0, 100, 100, 0, 0, 100, 0], holes: [[39, 39, 0, 61, 39, 0, 61, 61, 0, 39, 61, 0]] }] },
    parts: [{ id: "sq", copies: 1, w, h, up: "fixed", check: "sq", angles: [0, 90, 180, 270],
      outline: [0, 0, 0, w, 0, 0, w, h, 0, 0, h, 0] }],
  });

  const data = parsed(pocket(20, 20));
  for (const seed of [1, 2, 3]) {
    const result = await sparrow.pack(data, { maxTries: 8, seed });
    assert.ok(result.best, `seed ${seed}: a layout, not "too big"`);
    assert.ok(!result.none, `seed ${seed}: the run did not give up`);
    assert.equal(result.best.layout.placements.length, 1, `seed ${seed}: the square is placed`);
    assert.deepEqual(result.tooBig, [], `seed ${seed}: nothing reported too big`);
    const check = checkLayout(data, result.best.layout);
    assert.deepEqual(check.problems, [], `seed ${seed}`);
    assert.deepEqual(check.missing, [], `seed ${seed}`);
  }

  // but a part that truly cannot fit the pocket is still given up on, and quickly: one pass more than before, not a run
  const tooBig = await sparrow.pack(parsed(pocket(60, 60)), { maxTries: 40, seed: 1 });
  assert.equal(tooBig.best, null, "no layout for a part that cannot fit");
  assert.ok(tooBig.none, "it says so");
  assert.deepEqual(tooBig.tooBig, ["sq"], "and names the part");
  assert.ok(tooBig.tries <= 4, `it stops at once (${tooBig.tries} passes)`);
});
