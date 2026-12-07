# Milk Prediction — Algorithm Change Log

## 2026-12-07 — kNN performance fix (Raspberry Pi 3B, home page took ~4 s)
Same predictions, ~12x faster: `localHour` no longer calls `Intl.formatToParts` per call (Oslo offset cached per UTC hour), `mergeIntoFeeds` is O(n), kNN skips the day-history features when their weights are 0 and slices feeds to a 3-day window per candidate, and `predictNextFeedAmount` caches per baby (30 s TTL, invalidated by `getBabyVersion` in `ws/eventBus.ts` on any data change).

**Purpose.** This file is the running history of changes to the next-bottle prediction
(`server/src/services/drankMilkPrediction.ts`). Each entry records **what changed, when,
and the expected improvement**, so that when looking at historical prediction logs later
you can tell which algorithm version produced them. Add a new entry at the top every time
the algorithm changes.

**How changes are measured.** Backtest by replaying the logged feeds: for each feed the
prediction is recomputed using only data available *before* it, then compared to the actual
bottle amount. Metrics:
- **Waste** = sum of max(0, predicted - actual) — milk poured then thrown away (the real cost).
- **Shortfall** = sum of max(0, actual - predicted) — had to top up (cheap; we can always get more).
- **MAE** = mean absolute error. **Bias** = mean(actual - predicted); positive = under-pours.
- **Coverage** = sum of min(pred, actual) / sum of actual — share of need met without over-pouring.

---

## 2026-12-06 — kNN config c157 in production

`getSuggestedNextDrinkDetails` now returns the kNN prediction (`server/src/prediction/production.ts`, options `knnOptions`, algorithm in `knn.ts`) as `suggestion`, rounded to 5 ml. It finds the 29 most similar past feeds (last 44 days; similar by hour of day, gap since last feed, last feed size, feeds today, time awake since last sleep, big feed today, sleep in last 24 h), weights them by similarity and recency (half-life 14.6 days) and takes the 55th-percentile amount. Raw drink events ≤20 min apart are merged into one feed. If there is no drink history it falls back to the old 2/4/6 h method, which is still computed and logged (`raw`, `suggestBasedOn*Hour`) to `prediction_log`.

Backtest (walk-forward): tuning window (days 60→30 ago) coverage 82.7%, waste 14.0 ml; validation (last 30 days) coverage 89.2%, waste 13.2 ml, MAE 27.0 (±3 points, single window).

---

## 2026-12-06 — Backtest of 5 candidate methods

Harness: `server/src/prediction/` (`npx vitest run src/prediction --disable-console-intercept` from `server/`).
Walk-forward on fixtures (1544 feeds, first 7 days as warm-up; close events merged into one feed).
Methods use sleep data (awake time, last sleep length, asleep-now) and progress through the day.

| Method (all history) | MAE | Bias | Waste/feed | Coverage |
|---|---|---|---|---|
| 1 baseline (current) | 50.1 | +38.7 | 5.7 | 58 % |
| 2 gap-rate x0.9 | 49.1 | +37.1 | 6.0 | 60 % |
| 3 time-of-day x0.9 | 37.4 | +13.3 | 12.0 | 76 % |
| 4 daily-budget x0.9 | 38.7 | +9.8 | 14.5 | 77 % |
| 5 ridge sleep+time+day x0.95 | **33.1** | +6.3 | 13.4 | **82 %** |
| 5b ridge without sleep | 33.7 | +6.6 | 13.5 | 81 % |

Findings: ridge regression wins (MAE -34 % vs baseline); sleep features add a small gain (~0.6 ml MAE).
Safety factor trades waste for coverage (e.g. ridge x0.7: 3.9 ml/feed waste, 66 % coverage).

Follow-up (scored on the last 60 days, tuned on days 60→30 ago, validated on the last 30): a tuned
nearest-neighbour method (`knn.ts`) reaches ~78 % coverage / 9.7 ml waste per feed on the tuning
period and 87 % / 11.8 ml on the validation period. Adding day-progress features (`dayFeatures.ts`:
awake time and ml since first wake after 06:00 vs. earlier days, ml since last wake vs. the same
wake-up earlier days, typical 17–21:30 evening feed) gave ≤ ~1 pt coverage — within noise.
Feed sizes are quantised (100/135/165/230 ml, sd ~51 ml), so 90 % coverage with < 10 ml waste is
not reachable from a single-number prediction; 90 % coverage costs ~25 ml waste per feed.

---

## Baseline — original algorithm (before 2026-06-03)

Reference numbers on the first 25 logged feeds (2026-05-31 -> 2026-06-03). The original
algorithm **chronically under-poured**: it almost never wasted milk, but only because it
suggested far too little.

| Waste | Shortfall | MAE | Bias | Coverage |
|---|---|---|---|---|
| 30 ml | 1312 ml | 53.7 ml | +51.3 ml | 43 % |

Root cause identified: empty/low time-buckets (sleep gaps) counted as `0` and dragged the
historic per-window average far below a real feed size.

---

## 2026-06-03 — Two-pass bucket average

**What changed** (only this — everything else untouched: the recent-intake subtraction, the
2/4/6 h blend, `reduceSuggestionToAvoidWaste`, rounding):

In `getWeightedAverageForPeriod`, the per-window average is now computed in two passes:
1. Take the weighted average over all bucket totals (as before).
2. **Drop every bucket whose total is below half that average** (the empty / barely-fed slots).
3. Re-take the weighted average over the remaining buckets.

Implemented via a new `weightedAverageOfTotals` helper.

**Why:** empty buckets dragged the average below a real feed, causing the chronic under-pour.
Removing them lifts each window's estimate toward the baby's actual feeding size.

**Expected improvement** (backtest vs baseline, same 25 feeds):

| Metric | Before | After | Change |
|---|---|---|---|
| MAE | 53.7 ml | 39.8 ml | **-26 %** |
| Bias | +51.3 ml | +32.1 ml | -19 ml (still under-pours -> safe) |
| Coverage | 43 % | **61 %** | **+18 pts** |
| Waste | 30 ml | 96 ml | +66 ml (~2.6 ml/feed) |

Net: bottle is "right first time" far more often, for ~one teaspoon of extra waste per feed,
while still erring on the safe (under-pour) side.

---

## Ideas not yet applied (candidates for the next change)

Backtested options, kept here for the next iteration:

- **Remove / replace the recent-intake subtraction** (`wa - drankInLastHours`). Biggest single
  accuracy lever in isolation (MAE -> ~30 ml), but it predicts the typical next-bottle size and
  does **not** drop right after a feed, so it needs pairing with the subtraction or a cap to stay
  waste-safe.
- **Waste-first rule with a tunable ceiling:** `min(f * historicMax - recentlyGiven, medianFeed)`,
  floored to a small actionable pour, rounded down. `historicMax` = mean of the 5 biggest feeds.
  The scale `f` is the knob: `f~0.5` ~ near-zero waste, `f~0.7` is the close-but-rarely-over sweet
  spot (coverage ~64 %, ~5 ml/feed waste), `f=1.0` best accuracy (coverage ~78 %, ~9 ml/feed waste).
  A long overnight gap resets `recentlyGiven`, so the `medianFeed` cap is what prevents big
  gap-driven over-pours.
- **Shorten the 36-day history window** and/or steepen recency weighting to track the growing baby.

