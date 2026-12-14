# Merging `sheet-window` into master: the evidence

The workstation (16 cores), 2026-12-14, over about six hours: **364 timed runs and 452 pass-bounded runs** comparing
this branch against master, plus the 271 runs already on record from the earlier benches. Both trees were exported with
`git archive` and built separately; `npm test` passes on both (exit 0): 98 of 98 on master, 100 of 100 on the branch,
which adds a test for the window and one for the slant angle.

The three questions asked of it were: is the branch as good as master or better, is it ever worse at any point, and
does it behave differently from master at all.

## What the branch actually changes, and what that means for testing

Two things, and **neither is on by default**:

- **The sheet window** (`engine-sparrow/src/window.rs`, new) is opt-in: `src/sparrow.js` reads `options.window || 0`
  and the window only runs at 2 or more. Nothing reaches it unless a caller asks.
- **The slant solver** (`slant()` in `src/sparrow.js`) only runs for a part whose box fits no quarter turn of the
  sheet. None of the 22 benchmark jobs contains one -- they are all "the parts that fit" sets.

So phases 1-3 below, however many runs they hold, test the **default path**: the engine as every existing caller uses
it. That is the right thing to test for a merge, and it is what says merging is safe. It is not evidence that either
feature works; phase 4 was added for that, with the window switched on and with a job built to reach the slant.

Worth stating because the identity in phase 2 is otherwise suspiciously total: the branch's engine really did run.
`window.rs` is present only in the branch tree and its built WASM differs from master's (1,510,011 bytes against
1,462,671, different hashes). The features were inert, not absent.

## 3. Behaviour: does it do anything differently? (phase 2)

Bounded by **passes**, not by seconds, so the answer cannot depend on how busy the machine was -- the same seed and the
same number of passes must give the same layout if the two trees behave alike. A time-bounded run would prove nothing
here, because a timed run completes a different number of passes depending on load.

**220 of 220 pairs byte-identical**, over 22 jobs and 10 seeds each, no failures, no lost parts. That includes both
zone jobs and the 6-sheet limit, which matter most because `zones.rs` is one of the changed files and no pre-existing
job exercised zones at all.

## 1 and 2. Material: better, and never worse (phases 1-3, the default path)

789 paired runs over 206 job x mark cells: 6 plate jobs x 8 seeds at 240 s, all 23 ESICUP instances x 2 seeds, 1/4/16
workers, zones, filled holes, and 900 s long runs.

- **768 of 789 comparisons exactly level.** 13 the branch ahead, 8 behind.
- Mean over every cell: **-0.0000 sheets**. No cell behind by more than its own seed noise.
- At **480, 720 and 900 s**: every cell level to four decimals.
- Across 1, 4 and 16 workers: **126 of 129 marks level**, the three differences mixed in sign.

Every comparison that exceeds twice its cell's noise sits at an early mark and none survives to the end of a run:

| job | mark | seed | master | branch | difference | that cell's noise |
| --- | --- | --- | --- | --- | --- | --- |
| 160 plates | 10 s | 1 | 8.5520 | 8.9190 | +0.3670 | 0.1211 |
| swim | 10 s | 1 | 0.8320 | 0.8540 | +0.0220 | 0.0085 |
| gardeyn3 | 30 s | 2 | 0.7420 | 0.7490 | +0.0070 | 0.0025 |
| trousers | 60 s | 2 | 0.6920 | 0.6980 | +0.0060 | 0.0020 |

Nothing at all at 120 s or beyond, in any phase. The first of those has a symmetric partner -- seed 5 at the same mark
went *for* the branch by 0.216 -- which is what reading the clock mid-flight looks like, not worse packing. Time to the
first layout is level too: over 106 paired runs the branch is slower on 51 and faster on 42, median difference 0.

## 4. The window actually switched on (phase 4F)

The branch only, against the master baseline phase 1 had already collected for the same jobs, seeds, worker count and
240 s, so the comparison is against real master rather than against the branch with the window off. Sheets of material,
negative meaning the window used less:

| setting | 19 plates | 160 plates | 342 plates | at 240 s |
| --- | --- | --- | --- | --- |
| `window 12, 30 s, share 1, margin 0.1` | **-0.087** | **-0.103** | +0.000 | better on 9 of 12 |
| `window 2, 5 s` | -0.102 | +0.000 | +0.002 | better on 4 of 12 |

The tuned window is worth about **0.09 to 0.10 sheets** by the end of a run on the 19 and the 160, and the gain grows
with time (on the 160: +0.250 at 10 s, -0.076 at 30 s, -0.103 at 240 s). The cost is the one the earlier bench
described: each pass spends up to 30 s inside the window before the next starts. On the 19 and the 160 that costs
roughly **the first 15 seconds**. On the 342 the cost runs much longer -- +0.078 at 20 s, +0.050 at 30 s, +0.021 at
60 s, +0.009 at 120 s -- and only reaches level at 240 s: master's many cheap passes already find good splits there, so
the window has nothing to add and a worker's time to lose on each pass.

This confirms the earlier two-seed result at four seeds, and it is why the default is off. It does not quite match the
earlier 16-core run, where the window on the 342 **lost 0.02 on seed 2** rather than ending level; this run used 4
workers, where passes are scarcer and the window's share of them is smaller. Taken together: on the 342 the window is
somewhere between level and slightly negative, never a gain.

One caveat on the comparison: the window runs were made in the late morning against a master baseline collected that
same morning but some hours earlier, on the same otherwise-idle machine. The 768-of-789 identity between the trees in
phases 1-3 is what makes that acceptable, but it is not a same-minute pairing the way the rest of the suite is.

## 5. The slant solver actually reached (phase 4G)

`slant-bars`, built for this: twelve bars of 1105-1117 x 20 mm on a 980 x 580 sheet, every one of which fits no quarter
turn, so every one goes through `slant()`.

The trees **do** differ here -- 6 of 6 pass-bounded pairs have different hashes -- which is the point of the change and
the proof the path is reached. Both use 9 sheets, place the same 9 of 12, leave the same three copies of `bar 1117`
unplaced, and produce valid layouts throughout.

**On this job the branch is worse by 0.0010 sheets, on every one of the 20 paired marks, with no variance at all.**
That is deterministic, not noise, and it is the one place in the whole suite where the branch is reliably behind. It is
also the design working exactly as asked, which is why it is small and why it is here:

| | angle | box | room = min(W-w, H-h) |
| --- | --- | --- | --- |
| master, nearest grid point | 30.000 deg | 966.958 x 569.821 | min(13.042, 10.179) = **10.179 mm** |
| branch, solved | 29.889 deg | 967.993 x 567.985 | min(12.007, 12.015) = **12.007 mm** |

The solved angle balances the two slacks, which is what "the most room" means, and it keeps 1.83 mm more of it. But its
box is 1.035 mm **wider**, and width is what the last sheet is measured by: 1.035 / 980 = 0.00106 of a sheet, against
the 0.0010 observed. On `slant-bars` one slanted bar sits on each sheet, so a single part sets the last sheet's width
and the whole difference shows up in the measure.

So the solved angle changes *where* a slanted part lands, not *what fits*: the packer's own need for clearance binds
before the angle search does. It is a correctness change, not a performance one, and should not be sold as the latter.
Its value is that the angle is now exact and cheap to find rather than within 0.25 degrees of a 0.5 degree sweep.

If the millimetre matters more than the clearance, a tie-break toward the narrower box among angles of near-equal room
would remove it. That is a decision about what the measure should reward, not a bug, and it is Jupiter's to make.

`slant-171-small` (all 171 plates on 980 x 580, no slanted part) is level at every mark on both trees.

## The merged tree itself

Master and this branch have each cherry-picked the other's site commits, so the branch passing is not the same as the
merge passing. The merge was built and tested without touching either branch (`git merge-tree`, then a detached
worktree on the resulting tree):

- **No conflicts.** Master holds 6 commits this branch does not; the branch holds 32 master does not.
- The merged tree carries the branch's engine intact -- `window.rs` present, `src/sparrow/wasm.js` identical to the
  branch's build.
- **100 of 100 unit tests pass**, and **31 of 31 site checks**, the 171-plate, 342-plate, zone and watch demos
  included -- that is, master's site work and the branch's engine work together.

## The recommendation

**Merge it.** On the default path the branch is master: 220 of 220 identical layouts, 768 of 789 material comparisons
exactly level, nothing worse beyond its own seed noise, nothing worse at all past 120 s, across 1 to 16 workers, zones,
filled holes, 23 synthetic instances and runs out to 900 s. Merging changes nothing for anyone who does not ask for the
window.

The one reliable regression is off that path and is 0.0010 sheets: on a job where every part is slanted, the solved
angle keeps more clearance and a slightly wider box (section 5). It is deterministic, about a millimetre, and a
consequence of preferring room over a small box -- but it is a real "worse", so it is stated rather than averaged away.

Two things to be clear about in the release note rather than quiet about:

1. The window earns its keep **only when asked for and only on jobs where passes are expensive** -- about 0.1 sheets on
   the 19 and the 160, nothing on the 342 -- and it trades away the first 15 seconds to get there. It stays a proof of
   concept, off by default.
2. The slant solver buys exactness, not parts.

Known gap: nothing here exercises the window together with zones, or the window on a job with a slanted part. Both are
reachable combinations and neither is covered by a test.
