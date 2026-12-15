# Bench: sparrow engine against SVGnest (2026-12-10, at commit f27fcc5)

`node bench/run-mt.mjs <export> <sparrow|svgnest> --seconds 60 --at 5,10,30,60` on each machine: one main thread and
cores − 1 helper threads, as a host runs nest-pack; every layout passes `checkLayout`. The jobs are robot plates
(test data, not in the repo): sheet 1000 × 600, margin 10, distance 10, quarter turns, turning over allowed.
Cells: the best layout so far at that time, as sheets and packing efficiency (outlines over the sheet area used, the
last sheet up to its rightmost part). "–": no layout yet; "none": no layout in 60 s.

Machines: thinkpad (i5-1235U, 10 cores, 11 workers), flow (Ryzen AI Max+ 395, 32 threads, 31 workers), wst (Ryzen 7
9800X3D, 16 threads, 15 workers; shared, other jobs ran on it).

| job | copies | machine | workers | engine | first layout | 5 s | 10 s | 30 s | 60 s |
|---|---|---|---|---|---|---|---|---|---|
| demo | 19 | thinkpad | 11 | sparrow | 0.7 s | 2, 75% | 2, 75% | 2, 75% | 2, 75% |
| demo | 19 | thinkpad | 11 | svgnest | 6.6 s | – | 3, 53% | 2, 69% | 2, 73% |
| robot job | 53 | thinkpad | 11 | sparrow | 2.0 s | 4, 76% | 4, 77% | 4, 78% | 4, 78% |
| robot job | 53 | thinkpad | 11 | svgnest | 9.2 s | – | 4, 67% | 4, 70% | 4, 75% |
| plates-50 | 50 | thinkpad | 11 | sparrow | 3.1 s | 4, 62% | 3, 68% | 3, 69% | 3, 71% |
| plates-50 | 50 | thinkpad | 11 | svgnest | none | – | – | – | – |
| plates-100 | 100 | thinkpad | 11 | sparrow | 10.7 s | – | – | 6, 71% | 6, 71% |
| plates-100 | 100 | thinkpad | 11 | svgnest | none | – | – | – | – |
| plates-160 | 160 | thinkpad | 11 | sparrow | 14.4 s | – | – | 9, 70% | 9, 70% |
| plates-160 | 160 | thinkpad | 11 | svgnest | none | – | – | – | – |


| job | copies | machine | workers | engine | first layout | 5 s | 10 s | 30 s | 60 s |
|---|---|---|---|---|---|---|---|---|---|
| demo | 19 | flow | 31 | sparrow | 0.7 s | 2, 75% | 2, 75% | 2, 75% | 2, 75% |
| demo | 19 | flow | 31 | svgnest | 3.7 s | 3, 53% | 2, 69% | 2, 73% | 2, 73% |
| robot job | 53 | flow | 31 | sparrow | 1.9 s | 4, 76% | 4, 78% | 4, 78% | 4, 80% |
| robot job | 53 | flow | 31 | svgnest | 6.0 s | – | 4, 67% | 4, 75% | 4, 75% |
| plates-50 | 50 | flow | 31 | sparrow | 2.6 s | 4, 62% | 3, 68% | 3, 72% | 3, 73% |
| plates-50 | 50 | flow | 31 | svgnest | none | – | – | – | – |
| plates-100 | 100 | flow | 31 | sparrow | 8.5 s | – | 6, 69% | 6, 71% | 6, 72% |
| plates-100 | 100 | flow | 31 | svgnest | none | – | – | – | – |
| plates-160 | 160 | flow | 31 | sparrow | 13.4 s | – | – | 9, 70% | 9, 71% |
| plates-160 | 160 | flow | 31 | svgnest | none | – | – | – | – |


| job | copies | machine | workers | engine | first layout | 5 s | 10 s | 30 s | 60 s |
|---|---|---|---|---|---|---|---|---|---|
| demo | 19 | wst | 15 | sparrow | 0.4 s | 2, 75% | 2, 75% | 2, 75% | 2, 75% |
| demo | 19 | wst | 15 | svgnest | 2.6 s | 3, 53% | 2, 69% | 2, 73% | 2, 73% |
| robot job | 53 | wst | 15 | sparrow | 1.2 s | 4, 76% | 4, 76% | 4, 79% | 4, 81% |
| robot job | 53 | wst | 15 | svgnest | 3.4 s | 4, 67% | 4, 70% | 4, 75% | 4, 76% |
| plates-50 | 50 | wst | 15 | sparrow | 1.8 s | 3, 68% | 3, 69% | 3, 72% | 3, 73% |
| plates-50 | 50 | wst | 15 | svgnest | none | – | – | – | – |
| plates-100 | 100 | wst | 15 | sparrow | 5.6 s | – | 6, 70% | 6, 72% | 6, 72% |
| plates-100 | 100 | wst | 15 | svgnest | none | – | – | – | – |
| plates-160 | 160 | wst | 15 | sparrow | 8.0 s | – | 9, 68% | 9, 70% | 9, 71% |
| plates-160 | 160 | wst | 15 | svgnest | none | – | – | – | – |


Nest's FeatureScript packer (by outline) in fsrun on flow, one thread, holes left out: the 53-copy job in about 38 s
(4 sheets), 50 plates in about 305 s (3 sheets, one plate left over), 100 plates not done in 20 minutes, 160 plates
not buildable in fsrun.

## At the branch head (6eb62b5: first pass without the press, effort capped)

| job | copies | machine | workers | engine | first layout | 5 s | 10 s | 30 s | 60 s |
|---|---|---|---|---|---|---|---|---|---|
| demo | 19 | flow | 31 | sparrow | 0.6 s | 2, 75% | 2, 75% | 2, 75% | 2, 75% |
| demo | 19 | flow | 31 | svgnest | 3.9 s | 3, 53% | 2, 69% | 2, 73% | 2, 73% |
| robot job | 53 | flow | 31 | sparrow | 1.1 s | 4, 76% | 4, 78% | 4, 78% | 4, 79% |
| robot job | 53 | flow | 31 | svgnest | 5.0 s | 4, 67% | 4, 67% | 4, 75% | 4, 75% |
| plates-50 | 50 | flow | 31 | sparrow | 2.5 s | 4, 60% | 3, 69% | 3, 72% | 3, 73% |
| plates-50 | 50 | flow | 31 | svgnest | none | – | – | – | – |
| plates-100 | 100 | flow | 31 | sparrow | 7.6 s | – | 6, 68% | 6, 71% | 6, 72% |
| plates-100 | 100 | flow | 31 | svgnest | none | – | – | – | – |
| plates-160 | 160 | flow | 31 | sparrow | 10.2 s | – | – | 9, 70% | 9, 70% |
| plates-160 | 160 | flow | 31 | svgnest | none | – | – | – | – |

| job | copies | machine | workers | engine | first layout | 5 s | 10 s | 30 s | 60 s |
|---|---|---|---|---|---|---|---|---|---|
| demo | 19 | thinkpad | 11 | sparrow | 0.6 s | 2, 75% | 2, 75% | 2, 75% | 2, 75% |
| robot job | 53 | thinkpad | 11 | sparrow | 1.3 s | 4, 76% | 4, 77% | 4, 78% | 4, 78% |
| plates-50 | 50 | thinkpad | 11 | sparrow | 3.1 s | 4, 60% | 3, 68% | 3, 69% | 3, 71% |
| plates-100 | 100 | thinkpad | 11 | sparrow | 8.6 s | – | 6, 68% | 6, 71% | 6, 71% |
| plates-160 | 160 | thinkpad | 11 | sparrow | 12.2 s | – | – | 9, 70% | 9, 70% |


## Parts in holes (2026-12-11, branch part-in-hole)

`node bench/run-mt.mjs <plates-160> sparrow --holes none|open|fill --workers 15 --seconds 60 --seed 1..3` on wst (15
workers). `--holes open`: holes a part could go in get a 0.02 mm channel to the outside in the outline the packer sees
(outlines grown here, engine distance 0, `keep_notches`). `--holes fill`: holes filled first (`bench/fill-plan.mjs`,
greedy, one thread), each filled part packed as one. Every layout below passes `checkLayout` on the original export.

On plates-160: 150 holes a part could go in (in 37 parts), 0.53 sheets of hole area after the distance; 127 copies
fit some hole by their box.

| holes | sheets | last sheet used (seeds 1, 2, 3) | efficiency (mean) | parts in holes | first layout | passes in 60 s |
|---|---|---|---|---|---|---|
| none | 9, 9, 9 | 47%, 29%, 39% (mean 38%) | 71.1% | 0 | 6.5–6.8 s | 29–33 |
| open | 9, 9, 9 | 14%, 26%, 21% (mean 20%) | 72.7% | 9–12 | 16.8–17.5 s | 9–17 |
| fill | 9, 9, 9 | 11%, 13%, 12% (mean 12%) | 73.4% | 13 | 4.8–5.0 s, after the plan | 41 |

The fill plan (13 parts in 6 parts' holes) took 1030 s on wst, one thread (JavaScript, Clipper no-fit polygons).

The fill in the engine (`fill`, sparrow's placement search over each hole), same bench, run as `--holes fill`
without a plan (the fill on the main thread, then the passes):

| holes | sheets | last sheet used (seeds 1, 2, 3) | efficiency (mean) | parts in holes | first layout | passes in 60 s |
|---|---|---|---|---|---|---|
| none | 9, 9, 9 | 47%, 29%, 41% (mean 39%) | 71.0% | 0 | 6.6 s | 25–33 |
| fill (engine) | 9, 9, 9 | 12%, 15%, 10% (mean 12%) | 73.4% | 13 | 8.4 s | 33–37 |

The engine's fill: 3.1 s on wst in WebAssembly, one thread (13 parts in 7 parts' holes; 1.1 s native on 12 threads).
The first layout is that much later; the passes after it are as quick as without.

Fill order (2026-12-11), the fill alone on plates-160, seeds 1–3, one thread native: biggest parts first with the holes
of what went in filled after (3 deep): 15, 15, 15 parts in holes, 0.162, 0.160, 0.161 m² of parts; smallest holes
first, each filled part then going in bigger holes with what is in it (`small_first`): 14, 14, 16 parts,
0.161, 0.163, 0.165 m². The same within the seeds' spread; 2.2–2.6 s either way.

Synthetic parts-in-holes jobs (`node bench/holes-cases.mjs`, test/holes-cases.js), seeds 1–3, parts in holes / ideal:

| job | biggest first | smallest holes first |
|---|---|---|
| rings (6 nested rings, 2 core discs) | 6/7, 3 deep (the depth limit) | 7/7, 6 deep |
| lightened (6 plates × 8 triangular cut-outs, 40 gussets) | 40/40 | 40/40 |
| tight (squares with 0.25 mm to spare) | 4/4 | 4/4 |
| mixed (no turning over, a grain part kept out) | 8/8 | 8/8 |
| laser-grid (0.5 mm apart, 2 × 2 squares to a hole) | 12/12 | 12/12 |
| laser-rings (0.5 mm apart, 14 rings) | 11/14, 3 deep | 14/14, 14 deep |

Every plan passes the check at every host angle, turned over or not. Smallest holes first is the default since.

Laser cut, 0.5 mm apart (2026-12-11): laser-grid (3 plates, 2 × 2 squares of 49 mm to a 100 mm hole) and laser-rings
(14 rings 8 mm wide, 0.5 mm to spare). Before: 9/12 and 13/14. Two causes: the fill simplified the parts' outlines
(sparrow's tolerance, 0.1 % of the area, can grow a part by more than 0.5 mm), and its search only refines clear
spots, so a part never slides into a gap narrower than its samples hit. Now the outlines are kept, and when no clear
spot is found a second try (100 samples) scores overlapping spots by how much they overlap: 12/12 and 14/14, 14 deep.
On plates-160 that puts 16 parts in holes every seed (14, 14, 15 before), the fill 1.9 s native one thread (1.5 s
before), 7.3 s in wasm on the Thinkpad (5.4 s).

Sooner and more passes (2026-12-11), plates-160 with fillHoles, Flow, 8 threads (`run-mt.mjs --holes fill --workers 8
--seconds 90`), old (fill first, passes taken and sent strictly in order) and new run side by side, seeds 1–3:

| seed | first layout | passes in 90 s | best at 90 s |
|---|---|---|---|
| 1 | 8.2 → 5.1 s | 33 → 65 | 9 sheets, last 9.6 % → 8 sheets (at 72 s) |
| 2 | 8.6 → 5.2 s | 32 → 58 | 8 sheets at 66 s → at 50 s |
| 3 | 8.3 → 5.3 s | 33 → 57 | 9 sheets, last 9.1 % → 8.8 % |

Three changes: the fill runs on a helper while at most two light passes pack the job as it is (the first layout as
soon as without parts in holes); a new pass is sent as soon as any helper is free, to the least busy one (one long pass
no longer leaves the others idle; answers are still taken in order); and each pass is told the best so far and stops
once the copies it has left need more area than that layout has left (its full sheets and its last one up to its
rightmost part): 26–35 passes cut per run, never one that could have won. On the page (headless Chromium, the
Thinkpad), the first layout 17–19 s → 10–11 s.

Watching it work (2026-12-11), plates-160 with fillHoles, Flow, 8 threads, 90 s, the three side by side per seed
(`run-mt.mjs --watch --frame-ms 0|40`: frames from one helper's passes, counted on the main thread and dropped):

| watch | first layout (seeds 1–3) | passes in 90 s | the same final best at |
|---|---|---|---|
| off | 5.7, 5.8, 6.1 s | 41, 29, 37 | 57, 77, 54 s |
| on, every frame (2,400–3,200 frames) | 5.7, 6.2, 6.2 s | 42, 30, 36 | 60, 85, 56 s |
| on, ≤ 1 per 40 ms (2,200–2,600) | 5.7, 5.8, 6.2 s | 42, 33, 34 | 66, 78, 49 s |

The same layouts, about as many passes: the cost is within the runs' spread (before, watching ran every pass on one
worker, about a seventh of the passes on 8 threads). Every frame stays the default, for a smooth slowed-down playback.

## Big sheet, parts in holes (2026-12-13, branch fill-flip)

The 171 robot plates (the 160 plus 11 others), 2 copies each (342), sheet 3000 × 1500, margin 10, distance 2;
`--holes fill --seed 1`, 180 s, flow with 16 workers. Before the fix every layout failed the check: the fill turned a
plate over in a hole while a plate in its own hole had to face up (so it was turned over with it).

| at | first layout | 30 s | 60 s | 120 s | 180 s |
|---|---|---|---|---|---|
| master (57eaf50) | none | none | none | none | none |
| fill-flip | 20.5 s | 3, 80% | 2, 81% | 2, 84% | 2, 84% |

26 parts in holes. Without parts in holes (master, seed 1): 3 sheets, 79% (flow, 16 workers), the same on the
thinkpad (11 workers) at 107 s.

## Sheet window, proof of concept (2026-12-13, branch sheet-window)

Against Nestbolt (MIT, github.com/skulitom/Nestbolt, v0.3.0; local runs, one pinned core each), nest-pack packs a
single sheet as well (160 plates on one 12 m sheet: 0.674–0.682 of its length against 0.672–0.675; the 19 Arm Plates
on one 3 m sheet: 0.526–0.531 against 0.524–0.526) but loses on several: its sheets are filled once and never
improved, so which parts share a sheet is fixed by the first fill. The window (engine-sparrow/src/window.rs) lays a
pass's last K sheets end to end with fixed walls between them and presses the last one, parts free to move to any of
them. Below: sheets of material (full sheets + the last one's share) at 10 / 30 / 60 / 120 s, three seeds each, one
pinned core each (main thread + 1 helper), the workstation (shared with other work at the time). Window passes:
every pass but the first, at most 30 s of window each (`--window K --window-seconds 30`).

| job | master | window 2 | window 3 | window all | Nestbolt (120 s) |
|---|---|---|---|---|---|
| 19 Arm Plates, 1000 × 600 | 1.763 / 1.763 / 1.764 | **1.661 / 1.674 / 1.675** | (2 sheets) | (2 sheets) | 1.660 / 1.673 / 1.769 (180 s) |
| 160 plates, 1000 × 600 | 8.462 / 8.490 / 8.539 | 8.467 / 8.495 / 8.625 | 8.398 / 8.474 / 8.506 | **8.344 / 8.369 / 8.411** | 8.226 / 8.279 / 8.317 |
| 342 plates, 3000 × 1500 | 2.084 / 2.100 / 2.113 | 2.122 / 2.123 / 2.125 | 2.082 / 2.083 / 2.085 | 2.082 / 2.083 / 2.085 | 2.051 / 2.069 / 2.084 |

First layouts come as soon as before (pass 0 has no window); until about 60 s the window runs are behind (each of
their passes takes up to 30 s more). On one pass of the 19 plates the window needs about 40 s to make the move that
matters (0.804 of the last sheet before it, 0.776 after 5 s, 0.772 after 15 s, 0.674 after 40 s). Next: the window
on the best layout so far rather than in every pass (passes stay quick, the window gets the time), and Nestbolt's
other moves (gap filling, exploring from a pool of near-misses).

### Window on the best layout, and a shorter window (2026-12-13, Thinkpad)

The engine can now start the window from a given layout (`start` in the request; `--window-on best` in run-mt):
one task at a time searches the best layout so far. It stalls: on the 19 plates, every seed and every round ends
at 0.771–0.773 of the last sheet (pass 1 seed 7 before it: 0.804), and so does the window inside a pass with 40 s
(seeds 7–9, this commit and eb61cb9 alike; the 0.674 noted above came from a run with more tries and didn't come
back). Swapping parts of about one size between sheets, or separating again with two big parts swapped, changed
nothing. What finds 1.66 is many passes, each sharing its parts out between the sheets in its own way: the window
stays in every pass (the default, `--window-on pass`).

A shorter window keeps the passes quick. One E-core each (main thread + 1 helper), 120 s, sheets of material at
10 / 30 / 60 / 120 s:

| job | setting | seed 1 | seed 2 | seed 3 |
|---|---|---|---|---|
| 19 Arm Plates | window 2, 30 s | 1.954 / 1.772 / 1.662 / 1.662 | 1.954 / 1.954 / 1.757 / 1.757 | 1.954 / 1.772 / 1.663 / 1.663 |
| 19 Arm Plates | window 2, 5 s | 1.777 / 1.672 / 1.672 / 1.671 | 1.771 / 1.767 / 1.767 / 1.661 | 1.773 / 1.683 / 1.683 / 1.674 |
| 160 plates | master | – / 8.612 / 8.612 / 8.524 | – / 8.920 / 8.628 / 8.539 | – / 8.953 / 8.681 / 8.586 |
| 160 plates | window 3, 5 s | – / 8.612 / 8.612 / 8.524 | – / 8.920 / 8.628 / 8.539 | – / 8.953 / 8.518 / 8.518 |
| 160 plates | window all, 5 s | – / 8.617 / 8.617 / 8.423 | – / 8.920 / 8.547 / 8.458 | – / 8.953 / 8.423 / 8.423 |

(Nine runs at once on the Thinkpad's E-cores: the first 160-plate layout took 12–27 s, against 7–10 s on the
workstation; master's 19 plates stay at 1.763 there.) With 5 s the 19 plates are at 1.67–1.68 by 30 s on two seeds
of three, where 30 s windows need 60 s. On the 160 plates the window over all sheets is the one that helps
(8.42–8.46 against master's 8.52–8.59).

### 8 cores (2026-12-13, workstation)

Each run on CPUs 0–7 (one per core, pinned), one run at a time, 120 s, seeds 1 and 2: nest-pack with 8 workers,
the window over all sheets with 5 s a pass, Nestbolt as its browser Portfolio (8 single-threaded processes, seeds
100–107 and 200–207). Another job held about 3 of the cores at higher priority during the 19-plate runs and the first
160-plate run. Sheets of material at 120 s, and the first layout:

| job | master | window | Nestbolt | first layout (master / window / Nestbolt) |
|---|---|---|---|---|
| 19 Arm Plates | 1.763 / 1.763 | 1.661 / 1.661 | 1.660 / 1.660 | 0.2 s / 0.2–0.3 s / 12.1 s |
| 160 plates | 8.407 / 8.307 | 8.319 / 8.337 | 8.171 / 8.198 | 4.5–5.0 s / 4.9–7.7 s / 13.8 s |
| 342 plates | 2.071 / 2.066 | 2.078 / 2.091 | 2.060 / 2.057 | 8.3–9.8 s / 8.3–9.4 s / 12.8 s |

The window reaches 1.661 on the 19 plates by 25–30 s (Nestbolt: by 90 s). On the bigger jobs with 8 cores it is no
better than master: master's many passes already find good splits, and each window pass costs 5 s of a worker.
Layouts, traces and the page generator: nest-pack-data bench/nestbolt/mc and render-compare3.mjs.

### Flow, 16 cores: the window given the time of its own pass (2026-12-13)

A fixed window costs passes on a big job. Two options were added: `window_share` (the window gets at most this share of
the time its pass took) and `window_margin` (only after a pass within this much material of the best so far). Flow
(Ryzen AI MAX+ 395, 16 cores, one thread per core, 40/60/93 W on 100 W USB-C), one run at a time, 120 s, seeds 1 and 2;
nest-pack with 16 workers, Nestbolt as its portfolio of 16 processes. Sheets of material at 120 s:

| setting | 160 plates | 342 plates | first layout |
|---|---|---|---|
| master | 8.359 / 8.361 | 2.050 / 2.061 | 5.4–7.1 s |
| window 12, 5 s | 8.359 / 8.345 | 2.050 / 2.061 | 6.2–8.1 s |
| window 12, 5 s, margin 0.05 | 8.359 / 8.345 | 2.050 / 2.061 | 6.7–6.8 s |
| window 12, 30 s, share 1 | 8.224 / 8.231 | 2.050 / 2.082 | 5.8–8.9 s |
| **window 12, 30 s, share 1, margin 0.1** | **8.231 / 8.215** | 2.050 / 2.082 | 5.6–7.2 s |
| Nestbolt | 8.220 / 8.238 | 2.072 / 2.070 | 14.1–14.5 s |

- **160 plates:** share+margin averages 8.223 against Nestbolt's 8.229 — level, with the first layout twice as early.
  The margin filter pays for itself: share alone falls to 53–69 passes, share+margin keeps 105–109 and ends as well.
- **342 plates:** nest-pack already beats Nestbolt here on 16 cores, window or not (2.050–2.061 against 2.070–2.072).
  The window still costs passes on this job (25–37 against master's 101–129) and loses 0.02 on seed 2: it wants
  `window_margin` tighter, or no window at all when a pass is this cheap.
- All runs with `--holes none`: no part is placed in another's hole, since Nestbolt has no such feature.

Layouts, traces and the page generator: nest-pack-data bench/nestbolt/flow60 and render-compare4.mjs.

### What filling holes is worth (2026-12-13, Flow, 16 cores)

Every comparison above ran with `--holes none`, since Nestbolt cannot place a part inside another part's hole. With
`--holes fill` nest-pack does. Same machine and budget as the runs above (16 workers, 120 s, seeds 1 and 2), sheets of
material at 120 s, and how many parts ended up in a hole:

| job | none | fill | fill + window | Nestbolt (no such feature) |
|---|---|---|---|---|
| 160 plates | 8.359 / 8.361 | 8.071 / 8.074 (5 in holes) | **7.836 / 7.867** | 8.220 / 8.238 |
| 342 plates | 2.050 / 2.100 | **1.941 / 1.980** (26 in holes) | 2.000 / 1.980 | 2.072 / 2.070 |
| 19 Arm Plates | 1.763 | 1.763 (none fit) | 1.667 / 1.679 | 1.660 |

- Filling holes is worth about **0.29 sheets on the 160 plates** and **0.11 on the 342**, more than the sheet window
  wins on either, and it puts the 342-plate job under two full sheets.
- The two add up on the 160 plates: 7.84–7.87 is 0.35–0.39 better than Nestbolt's best.
- It costs time to start: the first layout comes at 11.2 s instead of 5.2 (160 plates) and 20.5 instead of 15.4 (342),
  since the holes have to be read in and tried.
- On the 19 Arm Plates no part fits in any hole, so fill changes nothing there.

### The ESICUP strip-packing instances (2026-12-14, Flow, 4 threads each, 120 s)

sparrow's own benchmark set (github.com/JeroenGar/sparrow, `data/input/*.json`; the classics plus the ten `gardeyn`
instances, ESICUP's datasets are CC0). Converted to nest-pack exports by `bench/esicup/from-gardeyn.mjs` in nest-pack-data:
each strip becomes one sheet of the strip's height, long enough to hold everything, scaled so the strip is 10000 high
(nest-pack keeps a fixed 0.01 mm of slack between parts, which is a millionth of that), with no clearance and each
item's own allowed rotations. nest-pack's `efficiency` (covered / used) is then exactly the paper's density, so the two
are directly comparable. Four instances at a time, 4 workers each on Flow's 16 cores, seed 1, 120 s.

The paper's figures (arXiv:2509.13329v4, Table 2 and 3) are the mean and the best of 100 runs of **20 minutes** each on
3 threads of a Ryzen 9 7950X. So this is nest-pack on a tenth of the time, once, not a fair contest with sparrow — it
is a check that the wrapper round sparrow does not throw away what the engine can do.

| instance | parts | angles | nest-pack, 120 s | paper mean | paper best | vs mean |
|---|---|---|---|---|---|---|
| albano | 24 | 2 | 87.70% | 89.47 | 89.82 | −1.77 |
| dagli | 30 | 2 | 86.20% | 89.26 | 90.17 | −3.06 |
| fu | 12 | 4 | 90.10% | 92.24 | 92.41 | −2.14 |
| jakobs1 | 25 | 4 | 88.90% | 89.09 | 89.26 | **−0.19** |
| jakobs2 | 25 | 4 | 80.40% | 84.77 | 87.73 | −4.37 |
| mao | 20 | 4 | 83.30% | 86.14 | 86.87 | −2.84 |
| marques | 24 | 4 | 89.10% | 90.93 | 92.02 | −1.83 |
| shapes0 | 43 | 1 | 65.30% | 68.60 | 69.98 | −3.30 |
| shapes1 | 43 | 2 | 72.60% | 75.69 | 76.73 | −3.09 |
| shirts | 99 | 2 | 87.30% | 89.66 | 90.92 | −2.36 |
| swim | 48 | 2 | 75.10% | 78.26 | 79.83 | −3.16 |
| trousers | 64 | 2 | 89.80% | 91.73 | 92.62 | −1.93 |
| blaz1 | 28 | 2 | 81.20% | — | — | — |

**2.50 points off the published mean on average**, worst 4.37 (jakobs2), best 0.19 (jakobs1). Every layout came out
valid, with nothing missing and no overlap.

The ten `gardeyn` instances have no published figures (the paper shows only pictures of them): gardeyn0 88.30,
gardeyn1 86.70, gardeyn2 85.90, gardeyn3 85.00, gardeyn4 73.80, gardeyn5 63.80, gardeyn6 89.10, gardeyn7 82.30,
gardeyn8 85.90, gardeyn9 83.50.

An **earlier run of this table was wrong** and is not kept: the converter read the allowed rotations from
`allowed_orientations`, which sparrow's instances do not use (they carry `orientation.rotation.angles`), so every
instance silently got nest-pack's default 0/90/180/270. shapes0, which allows no rotation at all, came out 5.2 points
*above* the published mean, which is what gave it away. The converter now refuses an item that states no orientation
rather than letting the default stand.

### How much room the packer needs (2026-12-14)

Eight 50 mm squares that exactly tile a 200 x 100 sheet, two rows of four, 12 s a run. The sheet was then given a
little more room than the squares strictly need:

| sheet bigger by | sheets of material | |
|---|---|---|
| 0 (exact) | 2.500 | split over three sheets |
| 0.05% | 1.250 | split |
| 0.1% | 1.250 | split |
| **0.5%** | **0.995** | all eight on one |
| 1% | 0.991 | all eight on one |
| 5% | 0.953 | all eight on one |

There is a cliff between 0.1% and 0.5%. With half a percent to play with, the packer finds the two-by-four
arrangement and comes within 0.5% of the ideal; with a tenth of a percent it fails outright and wastes a quarter of
a sheet.

This is **not** the engine's 0.01 mm slack: at 0.1% the slack fits comfortably, and shrinking the squares instead of
growing the sheet (49.97 mm, which leaves room for every gap and both edges) fails in the same way. Scaling the whole
instance up changes nothing either, in either direction. The separator moves overlapping parts apart, and with no room
to slide past one another it cannot reach a tight arrangement at all.

Two things follow:

- **jakobs2** is a tight instance, and this is why it stops at 80.40%. Nine seeds at 120 s give 80.30 to 80.50, and a
  single run of 1200 s -- the paper's own budget -- is still at 80.40%, with its last improvement at 80 seconds out of
  2201 layouts tried. Neither more time nor a different start moves it; the wall is the clearance, not the search.
- **ESICUP's terashima2** (480 irregular bin-packing instances, 1000 x 1000 bins, each with a known optimum) is
  therefore not a useful benchmark here, however it is converted. Its optima are exact tilings with zero waste, which
  is the far side of the cliff. An eroded variant, each instance given 0.5% or 1% of clearance, would be a fair test of
  whether a known tiling can be reconstructed once there is room to move.

Real jobs are nothing like these: parts are cut with a kerf and a spacing between them, so a sheet always carries a few
percent of clearance. The cliff is a limit of the method, not of the tool in use.

#### Which of the two limits bites, and what changing them does

The section above says the cliff is "not the engine's 0.01 mm slack". That is half right, and worth stating exactly,
because there are two separate limits.

**The slack is a hard geometric floor, and it counts at the sheet edges too.** Two 50 mm squares, one above the other
on a 60 mm wide sheet, need a sheet `2 x 50 + 3 x SLACK = 100.03` tall: at 100.02 they go on separate sheets, at 100.05
they share one. So a row of n parts needs `n x size + (n + 1) x SLACK`, not `n x size + (n - 1) x SLACK`. Four columns
of 50 mm on a 200 mm sheet need 200.05, which is why an exactly tiling sheet can never hold its own tiling.

**Lowering the slack does not lift the cliff.** Rebuilt with `SLACK = 0.0001` (a hundredth), the eight squares:

| case | SLACK 0.01 | SLACK 0.0001 |
|---|---|---|
| exact 200 x 100 | 2.500 | 2.500 |
| squares shrunk to 49.99 | 2.500 | **1.250** |
| sheet 0.05% bigger | 1.250 | 1.250 |
| sheet 0.1% bigger | 1.250 | 1.250 |

Only the one case where the slack was what overflowed improves. With the slack a hundred times smaller and a tenth of
a percent of room to spare, the packer still cannot find the two-by-four arrangement, so the ~0.5% the search needs is
a property of the search, not of the clearance.

**And the slack cannot be lowered anyway.** It is `EXTRA x 2` (`src/packer.js`), where EXTRA is half the distance
parts are grown by so that positions can be rounded to 0.001 mm without parts touching. At `SLACK = 0.0001` two of the
99 tests fail: the checker finds parts overlapping once positions are rounded. Lowering it trades a correctness
guarantee for a gain that shows up only on contrived exact-fit instances.

**The press's step floor is not it either.** `press_left` halves its cut on each failure and stops below 0.002 of the
width, which looked like the 0.5% cliff. Rebuilt with the floor at 0.0002, every case above is unchanged: the press
shrinks the strip's *width*, while what fails here is that a second *row* never goes on.

So the next place to look is the fill step, which is what decides how many rows a sheet gets; nothing in the press can
add one. None of this was left in the code: the engine is as it was, and the suite passes 99 of 99.

#### What the gaps actually are, and when a part stops fitting

Four square boxes on a square sheet, the boxes shrinking, reading the arrangement rather than the count. A valid
borderline layout (four boxes of 0.9885 on a 2 x 2 sheet, checked: nothing missing, no overlap) gives the gaps
directly:

| | |
|---|---|
| between two parts | 0.0100 = SLACK |
| from a part to the sheet edge | about 0.0065 |

So a row of n parts needs `n * size + (n - 1) * 0.01 + 2 * 0.006 <= sheet`. The edges cost about half a slack each,
not a whole one, as the earlier note here said. That rule holds everywhere it was checked: two across on a 2.0 sheet
at size <= 0.989 (0.9885 fits, 0.990 does not), two up on a 1.2 sheet at <= 0.589 (0.588 fits, 0.591 does not), and
two 50 mm squares needing a sheet 100.022 tall (100.02 fails, 100.05 works).

On a **square** sheet both directions cross together, so four boxes go straight from one per sheet to all four:

| box on a 2 x 2 sheet | on one sheet |
|---|---|
| 0.991, 0.990 | 1 |
| 0.9885 and below | 4, as 2 x 2 |

On a **2 x 1.2** sheet the two directions separate, and each switch lands at its own geometric limit:

| box | on one sheet |
|---|---|
| 1.008, 0.995 | 1 |
| 0.96, 0.90 | 2 across |
| 0.60, 0.591 | 3 across |
| 0.588 and below | 4, as 2 x 2 |

Every transition is within a thousandth of where the geometry allows it: the packer fits as many as can possibly fit.

**This corrects the "it needs about 0.5% of room" above.** That figure came from the eight-square case, which wants a
four-by-two grid. A two-by-two grid is found with no room to spare at all. So the limit is not a blanket clearance:
small tight arrangements are found exactly, and large tight grids are what the search misses. That also softens the
verdict on terashima2, whose instances have 15 to 60 pieces: they will be hard for the second reason, not the first,
and an eroded variant would be testing the search rather than the clearance.

#### Where this does reach real parts: blanks sized to the stock

Spacing is applied by growing each part by half the distance (`grow(points, half + EXTRA)` in `src/packer.js`), and
the usable area is grown by `half` to match, so **spacing costs nothing at the sheet edge**. EXTRA (0.005 mm) was not
given the same treatment, and that is what shows up here. On a 1000 x 1000 sheet with spacing 0 (sparrow engine,
10 s a run):

| | result | should be |
|---|---|---|
| one part exactly 1000 tall | **no layout at all** | fits |
| one part 999.995 tall | **no layout at all** | fits |
| one part 999.99 tall | fits | fits |
| two 500 x 999.99 halves | **2 sheets**, 66.7% | 1 sheet |
| four 500 x 500 quarters | **4 sheets**, 28.6% | 1 sheet |
| four 499 x 499 | 1 sheet, 99.8% | correct |
| two halves, sheet widened to 1000.05 | 1 sheet, 100% | correct |

Parts sized to divide the stock exactly each end up on their own sheet: the job needs about 0.05 mm more than the
arithmetic leaves. Setting spacing to 0 does not avoid it, since the 0.01 between parts and the 0.005 at each edge are
added on top of whatever spacing is asked for; a part drawn 498.5 wide for a 1000 sheet with 3 mm spacing fails the
same way.

Irregular plates never divide a sheet exactly, so this does not reach the plate jobs benchmarked above. It reaches
rectangular blanks cut to the stock size, which is ordinary sheet work.

The natural fix is to absorb EXTRA into the sheet rather than the parts, as spacing already is: a sheet treated as
0.05 mm larger inside the packer is meaningless against real stock tolerances and would make every exact-fit case
work. Not done here: it is a change to how layouts come out, and wants deciding rather than slipping into a bench
branch.

Where the room actually goes, measured on the 1000.05 sheet that did hold both halves: left edge 0.0070, between the
parts 0.0130, right edge 0.0300 (unused: it never pressed right), bottom 0.0070, top 0.0030. So the pair needed
**0.027**, not the 0.05 the sweep suggested -- about 0.02 by design (EXTRA at each edge, SLACK between) and ~0.007 the
separator does not squeeze out.

That splits the fix in two, and only the first half is easy:

- **Taking EXTRA off the edges fixes the worst case.** A part exactly as large as the sheet needs only the two edge
  allowances, 0.01 in total, so "no layout at all" goes away. It also makes a margin of m mean m, rather than today's
  m + 0.005 (`inset = margin + SLACK/2 - separation` in the engine, `margin - half` in `packer.js`). The margin is
  nothing but a smaller rectangle in sheet coordinates: no coordinates are moved, so this is a one-line change in each.
- **It does not fix exact division.** Two parts filling a sheet still need the 0.01 between them and the separator's
  ~0.007 on top. Closing that means SLACK going to zero between parts, which is the one thing it cannot do: it is what
  keeps parts from overlapping once positions are rounded to 0.001 mm.

#### The search threshold is relative, not absolute

Four 500 x 500 quarters on a square sheet, the sheet growing:

| sheet | spare | |
|---|---|---|
| 1000.05 | 0.005% | 2 sheets |
| 1000.5 | 0.05% | 2 sheets |
| **1001** | **0.1%** | **all four on one** |
| 1005 | 0.5% | all four on one |

So the packer needs roughly **0.1% of the sheet** to find a two-by-two grid, not a fixed fraction of a millimetre, and
nearer 0.5% for the harder four-by-two of the eight-square case. This corrects "every transition is within a
thousandth of where the geometry allows it" above: on the 2 mm sheet used there, the geometric floor (0.023 mm) is
already 1.15% of the sheet, past the threshold, so geometry was always what bound. On a 1000 mm sheet the two are a
factor of twenty apart and the search threshold is what bites.

Two practical consequences:

- A negative margin would be the natural way to hand a test case the room, but `src/format.js` rejects `margin < 0`.
  Since the margin is only a smaller rectangle, stating the sheet larger is the identical operation and needs no
  change.
- For an ESICUP bin-packing conversion, bins want stating 0.1% larger (1001 x 1001 for a 1000 x 1000 bin), not a few
  hundredths. That cannot change the integer optimum -- 0.1% of extra area is nowhere near enough for N-1 bins to hold
  a perfect N-bin tiling -- so the published optimum stays the right target, with the enlargement documented.

#### How far the slack can actually shrink, and why

Shrinking the outlines instead of growing them -- the inverse of how spacing is applied -- would let parts meet
exactly, and the checker already allows that: `TOUCH = 0.0015` in `src/check.js` means parts at a distance of 0 may
touch, and only count as overlapping from twice that deep. So the checker is not what stops it.

Rebuilding the engine at several values of SLACK, `npm test` each time:

| SLACK | |
|---|---|
| 0.01 (as shipped) | 99 of 99 |
| 0.005 | 1 fails: `"L" copy 1 overlaps "L" copy 0` (parts in holes) |
| 0.002 | the same failure |
| 0.0001 | the same, plus "the last sheet got no longer" |

(The note further up says two tests fail when it is lowered; that holds at 0.0001, while at 0.002 and 0.005 it is the
one overlap.) Halving the slack already produces a real overlap, so **between parts the 0.01 is load-bearing**. The
reason is not the rounding to 0.001 mm: jagua's geometry is `f32`, so at metre scale the separator converges only to
within about 0.0001 to 0.001, and the slack absorbs that before anything is rounded. Shrinking the outlines does not
remove that error, it only stops compensating for it.

**At the sheet edge the argument does not apply.** The failure above is one part against another inside a hole, two
independently converged positions meeting. A part against the sheet boundary is one position against a fixed line,
with no NFP between two moving shapes, so its allowance can be far smaller than the inter-part one. The code does not
make that distinction today: EXTRA is used for both.

So the workable version is to leave the parts alone and shrink the allowance at the container edge only. That fixes a
part exactly the size of the sheet giving no layout, makes a margin of m mean m, and leaves the constant that holds
the part-in-hole case together where it is. It does not fix exact division of a sheet between several parts, which
needs the inter-part 0.01.

#### Why sparrow manages these and nest-pack does not

sparrow adds no clearance at all: its sources set no shape offset, parts touch exactly, and overlap is judged by
jagua's collision detection at `f32`. nest-pack uses the same jagua mechanism (`ShapeModifyMode::Deflate` with
`offset: separation / 2` in `fill.rs`), only with a value sparrow does not use. But the slack is not why the
exact-fit sheets fail: rebuilt at `SLACK = 0.002`, four 500 x 500 quarters still take four sheets.

The difference is architectural, and one pair of runs shows it. The same four quarters, the same tolerance in the
constrained direction:

| | |
|---|---|
| fixed bin, 1000.05 x 1000.05 | 4 sheets, 28.6% |
| strip, 3000 x 1000.05, width free | **the 2 x 2, 100%** |

With the width free the tight arrangement is found at 0.005% of room in the other direction -- the same 0.005% that
fails outright in a fixed bin.

**sparrow only ever constrains one dimension.** It shrinks the strip by 8%, halving on failure, so every tight
arrangement is reached by compressing one that already worked: the separator never has to *find* a tight
configuration, only to hold one while the walls close in. nest-pack's `fill_sheet` constrains both dimensions at
once, placing parts clear into the final sheet, so it must discover the tight arrangement from a random start. The
~0.1% it needs is the room to shuffle parts into place, not the room to hold them.

That is also why `press_left` changed nothing: it compresses the width of a sheet already filled, so the row
structure it inherits was fixed during the fill.

So the fix, if it is wanted, is to fill a sheet by *compressing into* it rather than placing into it: run the strip
search at the sheet's height and cut at the sheet's width. That is a real change to how layouts are made, not a
constant.

This does not explain jakobs2, which is already the free-width case and still trails sparrow by 4.4 points. Something
else is at work in the strip path.

#### jakobs2: it is the exploration phase

sparrow's own binary, built and run on the same machine as every nest-pack figure above, on the same instance, with
the same budget and thread count (`sparrow -i data/input/jakobs2.json -t 120 -s 1 --workers 4`, pinned to four cores):

| | density at 120 s |
|---|---|
| nest-pack | 80.40% |
| sparrow | **83.90%** |

So the 4.4 points against the paper's 20-minute mean are not a budget difference: 3.5 of them are there at an equal
120 seconds. (sparrow's 83.90 at 120 s against its published 84.77 mean at 20 minutes is itself consistent, so the
two measurements hang together.)

sparrow's log says where its result comes from. It spends **80% of the time exploring and 20% compressing**, and the
compression phase reports `compressed from 83.886% to 83.901% (+0.015%)`: effectively all of the result is made
during exploration, which shuffles parts within a fixed strip width, accepting worse layouts on the way. nest-pack
has no equivalent. Its `press_left` is the compression half alone, and its exploring is done by starting over: 215
independent layouts in those 120 seconds, each filled from scratch.

That fits everything else measured here. nest-pack's jakobs2 result is 80.40% at 120 s and still 80.40% at 1200 s,
and 80.30 to 80.50 over nine seeds: a search that saturates, as restarts do once the good orders have been tried.
sparrow's keeps climbing, as a continuous search does.

Two things were ruled out along the way, both rebuilt and run: the press's step floor at sparrow's own 0.002%
(sparrow's log refines that far, nest-pack stops at 0.2%) leaves jakobs2 at exactly 80.40%, and `SLACK` at a fifth
changes none of the fixed-bin cases either. The gap is the missing phase, not a constant.

#### Trying to borrow sparrow's exploration, and why it does not drop in

`sparrow::optimizer::explore::exploration_phase` is public and takes the same `Separator` type nest-pack already
builds in `press_left`, so it looked like a small change. nest-pack uses plenty of sparrow's parts already
(`LBFEvaluator`, `search_placement`, `SeparationEvaluator`, `CollisionTracker`) but none of
`sparrow::optimizer::{exploration_phase, compression_phase, optimize}`: the outer loop is its own, and it is the
compression half only.

Swapped in (compiles, both with nest-pack's light push config and with sparrow's own `separator_config`), jakobs2
came out at **65.2%** -- the fill's own figure, unpressed -- from a single layout, with the run going to 240 s against
a 120 s limit and ending on nest-pack's hard stop.

The reason is structural, and it is the same difference as everywhere else here. `exploration_phase` is built to own
the whole run: one continuous search over one layout, looping until its terminator kills it. nest-pack's shape is the
opposite -- many short passes, each filled from scratch, with `press_left` expected to hand back quickly so the next
pass can start (215 passes in those same 120 seconds). One cannot be dropped into the other.

Adopting it means changing nest-pack's pass loop, not calling a function: a sheet would be improved continuously for
its share of the budget instead of being re-filled and re-pressed. That is a real piece of design work, with a clear
prize -- sparrow reaches 83.90% where nest-pack reaches 80.40% on the same machine, budget and seed.

#### Does the seed matter more to a search that restarts?

It matters **less**, which is the opposite of what "random restarts" suggests. Eight seeds each on the 160-plate job,
120 s, one run per seed and no portfolio on either side (nest-pack master, 4 workers a run; Nestbolt one
single-threaded process a run, one core):

| | range | spread | sd | mean |
|---|---|---|---|---|
| nest-pack | 8.386 – 8.456 | **0.070** | 0.024 | 8.423 |
| Nestbolt | 8.200 – 8.343 | **0.143** | 0.053 | 8.293 |

nest-pack's spread is half Nestbolt's. Keeping the best of a couple of hundred restarts is itself an averaging step:
the seed only decides which orders get tried, and the best of that many lands in much the same place every time.
A search that keeps pushing one layout commits to a trajectory, so its start matters twice as much. The same shows on
jakobs2, where nine seeds give 80.30 to 80.50 while sparrow's published figures for that instance run from an 84.77
mean to an 87.73 best over 100 runs.

Two consequences:

- Nestbolt's mean is still the better one (8.293 against 8.423) on a quarter of the cores per run, as everywhere else
  here.
- **A portfolio pays off for Nestbolt and barely for nest-pack.** Nestbolt's best seed beats its own mean by 0.093,
  nest-pack's by 0.037 -- about 2.5 times less to gain. nest-pack already is a portfolio; there is little left to
  extract by running it several times and keeping the best.

So the trade is: nest-pack gives nearly the same answer every time, and Nestbolt a better answer on average and a much
better one sometimes.

### Against ITKAN Nest (2026-12-14)

ITKAN Nest (github.com/soulflowxd/itkan-nest, PolyForm Noncommercial 1.0.0) is an FTC/FRC sheet-nesting workspace, so
it is the tool an FRC team would actually reach for, rather than research code. Its nester
(`src/lib/reference/nesting.ts`) was called unmodified through its own `nestOntoStock`, on the same exports nest-pack
is benchmarked on, with the same outlines (nest-pack's `sampleLoops`), the same spacing and margin from each job, the
same four angles, and `allowInsideHoles: true` as its app passes. Its placements were then scored by nest-pack's own
measure. The harness is in nest-pack-data bench/itkan (none of its code is in this repo; its licence is not ours).

Sheets of material -- full sheets plus how far the last is used along the width:

| job | nest-pack | Nestbolt | ITKAN |
|---|---|---|---|
| 19 Arm Plates, 1000 × 600 | **1.661** | 1.660 | 1.969 |
| 160 plates, 1000 × 600 | **7.836** (fill + window), 8.071 (fill), 8.359 (neither) | 8.220 | 9.717 |
| 342 plates, 3000 × 1500 | **1.941** (fill), 2.050 (neither) | 2.070 | 2.874 |

Against ITKAN that is **16% less material on the 19 plates, 19% on the 160, and 32% on the 342** -- on the last, two
sheets rather than three. Every ITKAN layout was checked and is sound: all parts placed, nothing over a margin, no
overlap. The areas it reports placing match the jobs' own outline areas to the digit, which is what says the
millimetre-to-inch conversion either way is right.

How it works, which explains the figures, and none of which is a fault:

- **One pass, biggest part first, on a raster grid.** No improvement loop, so nothing moves once placed.
- **No randomness at all** (`Math.random` does not appear in the nester). It is deterministic: a seed means nothing
  and one run is the answer. The only engine here whose spread across seeds is zero by construction.
- **Cells are `max(gap / 3, longest edge / 900)`**, so a 10 mm spacing gives a 3.33 mm grid and every outline is
  rounded outward onto it. A sheet over about 3 m is held at `longest edge / 900` however fine the spacing.
- **Past 40 parts only its cheapest strategy runs**, which is where every job here sits.
- **No time budget.** One pass took 2.8 s, 57 s and 94 s on the three jobs (one Thinkpad core) against nest-pack's
  first layout at 0.2 s, 5.4 s and 8.3 s on Flow -- so nest-pack's *first* answer is already better than ITKAN's final
  one, and sooner.

So the gap to the tools a team has to hand is much wider than the gap to research code: about 2.5 points of density to
sparrow, against 16 to 32 percent of material to ITKAN.

### The window's size against the job's sheet count, and what Nestbolt already does (2026-12-14, the workstation)

Phase 4 of the merge suite compared `window 12, 30 s, share 1, margin 0.1` against `window 2, 5 s` and credited the
win to K. That comparison moved four things at once, and every job in it filled at most 9 sheets, so `window 12` was
"all sheets" throughout and K was never really varied. This run moves K alone -- seconds 5, share 1, margin 0.1 held
fixed -- over jobs filling 2, 9, 13 and 20 sheets, plus one arm at K = all with 30 s to separate size from time.

The bigger jobs come from shrinking the SHEET, not from adding copies: the same 171 plates filtered to those that fit,
so nothing is left over and the part count stays near-constant (19, 160, 167, 159) while the sheet count rises. Adding
copies instead confounds sheet count with part count, and at 684 copies no fill completes at all -- a 300 s probe
returned no layout from 25 passes. (That probe was run interactively and its record was not kept, so it is a note, not
evidence on disk.)

Sheets of material at 240 s, 4 workers, 3 seeds, against master at the same flags and seeds:

| job | sheets | master | K=2 | K=4 | K=8 | K=16 | K=all | K=all, 30 s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 19 Arm Plates | 2 | 1.7630 | -0.0873 | -0.0847 | -0.0873 | -0.0830 | -0.0873 | -0.0873 |
| 160 plates | 9 | 8.3871 | +0.0000 | -0.0287 | -0.0573 | -0.0533 | -0.0533 | **-0.1137** |
| 167 plates, 700 x 500 | 13 | 11.6657 | +0.0000 | -0.0467 | -0.0730 | -0.0667 | -0.0633 | **-0.2210** |
| 159 plates, 500 x 400 | 20 | 19.0373 | -0.0013 | -0.1673 | -0.2377 | -0.2207 | -0.2543 | **-0.4243** |

- **Time in the window appears to matter more than how many sheets are in it.** At K = all, 5 s to 30 s a pass is worth
  -0.060, -0.158 and -0.170 on the three big jobs, and K = all with 30 s is the best arm on every job. Said at the
  strength three seeds earn, though: paired per seed, only `small-700` clears 95 % (t = -5.24, df = 2, critical 4.303);
  the 160 and `small-500` do not. The reading rests on the point estimates agreeing in sign and size, not on
  significance.
- **Among K >= 8 the size differences are indistinguishable** (all |t| < 1). Below that they are not: K = 4 is worse
  than K = 8 on all three big jobs (+0.029, +0.026, +0.070), and on `small-500` K = 4 against K = all is +0.087 with
  t = +5.57, which clears 95 %. So the evidence for "time beats size" is no stronger than the evidence for that one
  size effect; what separates them is the magnitudes, not the statistics.
- **K = 2 does nothing** at the 240 s mark on any job of 9 sheets or more: +0.0000, +0.0000, -0.0013. Two sheets is too
  narrow to move anything that lasts. (That does not explain phase 4's short-window arm, which differs from master at
  most marks -- on the 160, +0.250 at 10 s and -0.021 at 20 s, only reaching 0.000 at 240 s -- and carried no `share` or
  `margin` either.)
- **What tracks the sheet count is the size of the prize, not the best K:** -0.11 at 9 sheets, -0.22 at 13, -0.42 at 20.
  The window is worth most exactly where nest-pack has the most sheets to get wrong.
- Phase 5 adds `share 1, margin 0.1` to every arm, including K = 2; phase 4's bare `window 2, 5 s` reached -0.102 on
  the 19 plates against -0.087 here, and paired on seeds 1-3 the difference is consistently signed (+0.022, +0.015,
  +0.008). So share and margin appear to cost the small job about 0.015. This is inferred by subtracting two phases run
  at different times with different seed counts -- no arm tested it directly, and the usual explanation (that they keep
  a big job's passes cheap) is asserted here, not measured.

**Nestbolt has had this since before the version benchmarked here.** Its `crates/core/src/sheets.rs` carries
`pub window: usize` -- "Number of trailing sheets laid end to end in one virtual strip" -- defaulting to a literal 12,
and that field is present at the v0.3.0 tag, the release every comparison in this file was run against. Its
`sheets/vstrip.rs` lays the trailing sheets end to end as one fixed-height strip separated by thin walls (container
holes) and runs Sparrow's exploration and compression over the window, with earlier sheets frozen; the virtual strip
first appears in a commit titled "Add virtual-strip Sparrow separator for fixed sheets". So the comparisons above and
earlier in this file put an unwindowed nest-pack against a windowed Nestbolt. Whether that accounts for part of the
remaining gap on the 160 is an inference, not a measurement: no run here had Nestbolt's own window turned off.

Three things it does that this branch's window does not:

- it attempts to **delete a sheet outright** every third portfolio pass (`remove-sheet` and `repair-sheet` in
  `crates/core/src/optimize.rs`), over the whole job and independent of the window;
- it **moves the least-filled sheet to the end** so that sheet falls inside the window;
- it **pulls the next frozen sheet in** once one has been eliminated.

Nestbolt is MIT (github.com/skulitom/Nestbolt); nothing of its code is used here, only its published behaviour.

## Common-line cutting against Nestbolt (2026-12-15, branch common-line)

Nestbolt's 13 common-line development jobs (from its `h6-material-development` archives: 5 synthetic, 6 box and 2
mechanical jobs, 0.2 mm kerf), converted to nest-layout 4 exports with `commonLine: true`. Both tools on one thread for
60 s, seeds 1 to 3, every layout checked (no overlaps, nothing missing) and scored by one script
(`nest-pack-data/bench/common-line/score.mjs`): cutting saved = outline length less the union of the shared lines, the
way Nestbolt reports it (it matches Nestbolt's own figure on c-rect-equal exactly, 2512.75 mm of 8400). nest-pack is
run as a host runs it: `pack()` with its search on every best, and only bests reached within the 60 s count. Nestbolt:
`nest --common-line --kerf 0.2 --common-line-bonus`.

Per-job medians of three seeds, parts in holes off for both:

| job | nest-pack saved | Nestbolt saved | material, nest-pack against Nestbolt |
|---|---:|---:|---:|
| c-bracket-l | 26.1 % | 26.7 % | +1.50 % |
| c-bracket-mixed | 22.9 % | 21.8 % | +1.98 % |
| c-bracket-u | 19.9 % | 20.9 % | 0.00 % |
| c-rect-equal | 31.2 % | 38.8 % | +0.01 % |
| c-rect-mixed | 30.6 % | 33.1 % | +0.01 % |
| m-box-batch-500 | 7.7 % | 13.1 % | +0.41 % |
| m-box-desktop | 4.7 % | 5.1 % | +0.18 % |
| m-box-long | 9.2 % | 13.0 % | +0.10 % |
| m-box-mini | 6.9 % | 7.9 % | +0.33 % |
| m-box-storage | 12.2 % | 13.0 % | +0.04 % |
| m-box-tool | 6.1 % | 6.1 % | +2.66 % |
| m-mechanical-large-plates | 14.5 % | 10.1 % | +0.23 % |
| m-mechanical-panel-hardware | 14.8 % | 5.4 % | +0.58 % |
| **median** | **14.5 %** | **13.0 %** | **+0.23 %** |

nest-pack saves more on 4 of the 13 jobs; the median lead is the two mechanical jobs. Behind on the box and rectangle
jobs: Nestbolt's own packing already lays box panels plain side to plain side (its bounding-rectangle start), so its
search starts from more lined-up edges. Where nest-pack uses more than 1 % more material (c-bracket-l,
c-bracket-mixed, m-box-tool) the search is not the cause (it allows at most 1 %): the packing itself is behind.

With parts in holes for both (`partsInHoles: true`; Nestbolt `--common-line-part-in-hole`): median 12.9 % against
13.1 %, nest-pack ahead on 2 of 13, material +0.35 % at the median. Read it with care: Nestbolt's results move
between runs with the same flags (c-rect-mixed, which has no holes, 32 to 41 % saved over six runs), so job by job
the two arms differ by about as much as runs do.

Raising the search's reach by packing 0.008 mm tighter (the engine's extra 0.01 mm clearance cut to 0.002 mm when
`commonLine` is on) was tried at 30 s on two seeds and dropped: no gain beyond seed spread, slightly more material on
three jobs.
