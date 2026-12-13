//! The last sheets of a pass searched together (proof of concept). Sheets are otherwise filled one by one and never
//! looked at again, so which parts share a sheet is fixed by the first fill. Here the last `window` sheets are laid end
//! to end as one strip, with a wall that never moves between each two (a no-go zone, as `zones` does them), and the last
//! sheet is pressed as `press_left` does: each step moves the parts at its right end left and lets sparrow's separator
//! move every part of the window apart again, so a part can land on any of the sheets. When pressing stalls, a part
//! of the last sheet is put down on an earlier one, or swapped with one about its size there, and separated in; a last
//! sheet that empties goes, with its wall.
//! (The idea is Nestbolt's, Copyright (c) skulitom, MIT: its `sheets/vstrip.rs` searches the last sheets as one walled
//! strip. No code is taken from it.)

use crate::zones::{self, KeepOut};
use crate::{Part, Placed, SLACK};
use anyhow::Result;
use jagua_rs::Instant;
use jagua_rs::entities::PItemKey;
use jagua_rs::geometry::DTransformation;
use jagua_rs::probs::spp::entities::{SPInstance, SPPlacement, SPProblem, SPSolution};
// (SPSolution: the listener's type)
use rand::Rng;
use rand::rngs::Xoshiro256PlusPlus;
use serde::Serialize;
use sparrow::sample::uniform_sampler::UniformBBoxSampler;
use sparrow::util::listener::{ReportType, SolutionListener};

/// What the window did, for the bench.
#[derive(Serialize, Clone, Debug)]
pub struct WindowReport {
    pub sheets: usize,
    /// How far the last sheet reached before and after (its own strip coordinates, mm), and the sheets it ended with.
    pub before: f64,
    pub after: f64,
    pub left: usize,
    pub steps: usize,
    pub relocated: usize,
    pub swapped: usize,
    pub seconds: f64,
}

struct Quiet;
impl SolutionListener for Quiet {
    fn report(&mut self, _report: ReportType, _solution: &SPSolution) {}
}

/// Separation rounds a press step gets, with a disruption between each two.
const ROUNDS: usize = 4;

/// Two of the bigger parts in the window (the bigger half) swap places, as sparrow's disruption does. False when there
/// aren't two.
fn disrupt(strip: &Strip, prob: &mut SPProblem, ct: &mut sparrow::quantify::tracker::CollisionTracker, rng: &mut Xoshiro256PlusPlus) -> bool {
    let mut parts: Vec<(PItemKey, f32)> = strip.parts(prob).into_iter().map(|pk| (pk, prob.layout().placed_items()[pk].item().shape_cd().area())).collect();
    parts.sort_by(|a, b| b.1.total_cmp(&a.1));
    parts.truncate((parts.len() / 2).max(2).min(parts.len()));
    if parts.len() < 2 {
        return false;
    }
    let i = (rng.next_u64() % parts.len() as u64) as usize;
    let j = (i + 1 + (rng.next_u64() % (parts.len() as u64 - 1)) as usize) % parts.len();
    let (pa, pb) = (parts[i].0, parts[j].0);
    let (a, b) = (&prob.layout().placed_items()[pa], &prob.layout().placed_items()[pb]);
    let (ca, cb, da, db) = (a.shape().centroid(), b.shape().centroid(), a.d_transf(), b.d_transf());
    let ia = prob.remove_item(pa).item_idx;
    let ka = prob.place_item(SPPlacement { item_idx: ia, d_transf: shift2(da, cb.0 - ca.0, cb.1 - ca.1) });
    ct.register_item_move(prob.layout(), pa, ka);
    let ib = prob.remove_item(pb).item_idx;
    let kb = prob.place_item(SPPlacement { item_idx: ib, d_transf: shift2(db, ca.0 - cb.0, ca.1 - cb.1) });
    ct.register_item_move(prob.layout(), pb, kb);
    true
}

fn shift(dt: DTransformation, dx: f32) -> DTransformation {
    shift2(dt, dx, 0.0)
}

fn shift2(dt: DTransformation, dx: f32, dy: f32) -> DTransformation {
    let (x, y) = dt.translation();
    DTransformation::new(dt.rotation(), (x + dx, y + dy)).with_reflection(dt.reflected)
}

/// The sheets' strips one after the other, `pitch` apart (a sheet's strip and a wall).
struct Strip {
    pitch: f32,
    /// Items from here on are the walls.
    first: usize,
    /// The separation the importer grows parts by (half each side).
    sep: f32,
}

impl Strip {
    fn start(&self, sheet: usize) -> f32 {
        sheet as f32 * self.pitch
    }
    fn sheet_of(&self, prob: &SPProblem, pk: PItemKey) -> usize {
        let b = prob.layout().placed_items()[pk].shape().bbox();
        (((b.x_min + b.x_max) / 2.0) / self.pitch).floor().max(0.0) as usize
    }
    fn parts(&self, prob: &SPProblem) -> Vec<PItemKey> {
        prob.layout().placed_items().iter().filter(|(_, pi)| pi.item().idx() < self.first).map(|(pk, _)| pk).collect()
    }
    fn in_sheet(&self, prob: &SPProblem, sheet: usize) -> Vec<PItemKey> {
        self.parts(prob).into_iter().filter(|&pk| self.sheet_of(prob, pk) == sheet).collect()
    }
    /// How far right the parts reach (their grown shapes).
    fn right(&self, prob: &SPProblem) -> f32 {
        prob.layout().placed_items().values().filter(|pi| pi.item().idx() < self.first).map(|pi| pi.shape().bbox().x_max).fold(0.0, f32::max)
    }
    /// Ends the strip at `width`, taking away the walls wholly past it.
    fn shorten(&self, prob: &mut SPProblem, width: f32) -> Result<()> {
        prob.change_strip_width(width)?;
        let past: Vec<PItemKey> = prob.layout().placed_items().iter().filter(|(_, pi)| pi.item().idx() >= self.first && pi.shape().bbox().x_min >= width - self.sep).map(|(pk, _)| pk).collect();
        past.into_iter().for_each(|pk| {
            prob.remove_item(pk);
        });
        Ok(())
    }
}

/// The window: `sheets` (each sheet's parts: their item in `all` and where they lie on that sheet's own strip), searched
/// together until `tries` steps in a row fail or `deadline`. Gives each part's place and its sheet in the window (0 is
/// the first), or None when the parts given overlap and can't be moved apart.
#[allow(clippy::too_many_arguments)]
pub(crate) fn search(all: &SPInstance, parts: &[Part], sheets: &[Vec<(usize, DTransformation)>], length: f32, separation: f64, tries: usize, iters: usize, rng: &mut Xoshiro256PlusPlus, deadline: Instant) -> Result<Option<(Vec<(usize, Placed)>, WindowReport)>> {
    let t0 = Instant::now();
    let k = sheets.len();
    let height = all.base_strip.fixed_height;
    // A thick wall: overlap is measured by poles, and a thin one would hardly count.
    let gap = (0.1 * length.max(height)).max(50.0);
    let sep = (separation + SLACK) as f32;
    let first = all.items.len();
    let strip = Strip { pitch: length + gap, first, sep };
    // A wall keeps a grown part where the sheet's own end would: half the separation inside each sheet's strip.
    let pieces: Vec<Vec<[f64; 2]>> = (0..k - 1)
        .map(|i| {
            let (a, b) = ((strip.start(i) + length - sep / 2.0) as f64, (strip.start(i + 1) + sep / 2.0) as f64);
            vec![[a, 0.0], [b, 0.0], [b, height as f64], [a, height as f64]]
        })
        .collect();
    let n_parts = parts.len();
    let walls = zones::items(&KeepOut { sheet: None, pieces, area: 0.0 }, first, n_parts + 1_000_000, 0.0)?;
    let mut counts = vec![0usize; first];
    for &(idx, _) in sheets.iter().flatten() {
        counts[idx] += 1;
    }
    let mut items: Vec<_> = all.items.iter().map(|(item, _)| (item.clone(), counts[item.idx()])).collect();
    items.extend(walls.into_iter().map(|w| (w, 1)));
    let instance = SPInstance::new(items, all.base_strip);
    let mut prob = SPProblem::new(instance)?;
    prob.change_strip_width(strip.start(k - 1) + length)?;
    zones::place(&mut prob, first);
    for (j, s) in sheets.iter().enumerate() {
        for &(item_idx, dt) in s {
            prob.place_item(SPPlacement { item_idx, d_transf: shift(dt, strip.start(j)) });
        }
    }
    // (a layout given from outside may overlap by a rounding: moved apart first, or left as it is)
    if !zones::separate(&mut prob, first, iters, rng, &crate::until(deadline), &mut Quiet) {
        return Ok(None);
    }
    let offset = prob.strip().shape_modify_config.offset.unwrap_or(0.0);
    let fit = |strip: &Strip, prob: &mut SPProblem| -> Result<()> {
        let end = (strip.right(prob) * 1.00001 + offset).min(prob.strip_width());
        strip.shorten(prob, end)
    };
    fit(&strip, &mut prob)?;
    let before = (prob.strip_width() - strip.start(k - 1)) as f64;
    let mut n = k;
    // `cur` is where the search is (it may wander among layouts as long as the best), `best` the shortest seen.
    let mut cur = (prob.save(), n);
    let mut best = cur.clone();
    let mut best_len = (n, prob.strip_width());
    let (mut step, mut fails, mut stalled, mut steps, mut relocated, mut swapped) = (0.08f32, 0, 0, 0, 0, 0);
    while fails < tries && Instant::now() < deadline {
        prob.restore(&cur.0);
        n = cur.1;
        let last = strip.start(n - 1);
        let end = prob.strip_width();
        if stalled >= 2 && n > 1 {
            // Pressing stalls: a part of the last sheet put down on an earlier one, or swapped with a part about its
            // size there, and every part moved apart again.
            stalled = 0;
            let these = strip.in_sheet(&prob, n - 1);
            let pk = these[(rng.next_u64() % these.len() as u64) as usize];
            let swap = rng.next_u64() % 2 == 0;
            let moved = if swap {
                let area = |pk: PItemKey| prob.layout().placed_items()[pk].item().shape_cd().area();
                let a = area(pk);
                let others: Vec<PItemKey> = strip.parts(&prob).into_iter().filter(|&q| strip.sheet_of(&prob, q) < n - 1 && area(q) > 0.5 * a && area(q) < 2.0 * a).collect();
                if others.is_empty() {
                    false
                } else {
                    let q = others[(rng.next_u64() % others.len() as u64) as usize];
                    let (pa, pb) = (&prob.layout().placed_items()[pk], &prob.layout().placed_items()[q]);
                    let (ca, cb, da, db) = (pa.shape().centroid(), pb.shape().centroid(), pa.d_transf(), pb.d_transf());
                    let (ia, ib) = (prob.remove_item(pk).item_idx, prob.remove_item(q).item_idx);
                    prob.place_item(SPPlacement { item_idx: ia, d_transf: shift2(da, cb.0 - ca.0, cb.1 - ca.1) });
                    prob.place_item(SPPlacement { item_idx: ib, d_transf: shift2(db, ca.0 - cb.0, ca.1 - cb.1) });
                    true
                }
            } else {
                let item_idx = prob.layout().placed_items()[pk].item().idx();
                let item = prob.instance().item(item_idx).clone();
                let earlier = jagua_rs::geometry::primitives::Rect::try_new(0.0, 0.0, strip.start(n - 2) + length, height)?;
                match UniformBBoxSampler::new(earlier, &item, earlier) {
                    Some(sampler) => {
                        prob.remove_item(pk);
                        prob.place_item(SPPlacement { item_idx, d_transf: sampler.sample(rng) });
                        true
                    }
                    None => false,
                }
            };
            if moved && zones::separate(&mut prob, first, iters, rng, &crate::until(deadline), &mut Quiet) {
                if swap { swapped += 1 } else { relocated += 1 }
                if strip.in_sheet(&prob, n - 1).is_empty() {
                    strip.shorten(&mut prob, last - gap)?;
                    n -= 1;
                }
                fit(&strip, &mut prob)?;
                cur = (prob.save(), n);
                fails = 0;
            } else {
                fails += 1;
                continue;
            }
        } else {
            // A step of the sheet's length; past the last sheet's start, the last sheet goes (its parts moved onto the
            // one before, to be separated in).
            let mut new = end - step * length;
            let gone = n > 1 && new <= last + 2.0 * sep;
            if gone {
                new = last - gap;
            } else if new <= last + 2.0 * sep {
                break; // one sheet left, and it's pressed as far as it goes
            }
            let cut = end - new;
            let middle = last + (end - last) / 2.0;
            let shift_these: Vec<(PItemKey, DTransformation)> = strip
                .parts(&prob)
                .into_iter()
                .filter(|&pk| strip.sheet_of(&prob, pk) == n - 1 && (gone || prob.layout().placed_items()[pk].shape().centroid().0 > middle))
                .map(|pk| (pk, prob.layout().placed_items()[pk].d_transf()))
                .collect();
            strip.shorten(&mut prob, new)?;
            for (pk, dt) in shift_these {
                let item_idx = prob.remove_item(pk).item_idx;
                prob.place_item(SPPlacement { item_idx, d_transf: shift(dt, -cut) });
            }
            steps += 1;
            // As sparrow explores: a step that won't separate is not given up at once. Two big parts swap places and
            // the separation goes on, with what the tracker learned of which overlaps keep coming back.
            let mut ct = zones::tracker(&prob, first);
            let mut clear = false;
            for round in 0..ROUNDS {
                if zones::separate_with(&mut prob, first, iters, 3, &mut ct, rng, &crate::until(deadline), &mut Quiet) {
                    clear = true;
                    break;
                }
                if round + 1 == ROUNDS || Instant::now() >= deadline || !disrupt(&strip, &mut prob, &mut ct, rng) {
                    break;
                }
            }
            if clear {
                if gone {
                    n -= 1;
                }
                fit(&strip, &mut prob)?;
                cur = (prob.save(), n);
                stalled = 0;
            } else {
                fails += 1;
                stalled += 1;
                if !gone {
                    step = (step / 2.0).max(0.002);
                }
                continue;
            }
        }
        let len = (n, prob.strip_width());
        if len.0 < best_len.0 || (len.0 == best_len.0 && len.1 < best_len.1 - 1e-3) {
            best = cur.clone();
            best_len = len;
        }
    }
    prob.restore(&best.0);
    n = best.1;
    let after = (prob.strip_width() - strip.start(n - 1)) as f64;
    let out = jagua_rs::probs::spp::io::export(&prob.save(), *sparrow::EPOCH);
    let placed: Vec<Placed> = out
        .layout
        .placed_items
        .iter()
        .filter(|pi| (pi.item_id as usize) < n_parts)
        .map(|pi| Placed {
            part: pi.item_id as usize,
            reflected: pi.transformation.reflected,
            rotation: pi.transformation.rotation as f64,
            tx: pi.transformation.translation.0 as f64,
            ty: pi.transformation.translation.1 as f64,
        })
        .collect();
    let report = WindowReport { sheets: k, before, after, left: n, steps, relocated, swapped, seconds: t0.elapsed().as_secs_f64() };
    Ok(Some((assign(placed, parts, strip.pitch as f64), report)))
}

/// Each copy's sheet in the window, by the middle of its outline (its translation can lie outside it), and its place
/// moved back onto that sheet's own strip.
fn assign(placed: Vec<Placed>, parts: &[Part], pitch: f64) -> Vec<(usize, Placed)> {
    placed
        .into_iter()
        .map(|mut p| {
            let xs = parts[p.part].outline.iter().map(|q| crate::transform(&p, q[0], q[1]).0);
            let (lo, hi) = xs.fold((f64::MAX, f64::MIN), |(lo, hi), x| (lo.min(x), hi.max(x)));
            let sheet = (((lo + hi) / 2.0) / pitch).floor().max(0.0) as usize;
            p.tx -= sheet as f64 * pitch;
            (sheet, p)
        })
        .collect()
}
