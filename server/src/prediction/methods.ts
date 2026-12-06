import { babyDayStart, localHour, median, msPerDay, msPerHour, weightedMedian } from './common';
import type { TFeed } from './common';
import { extractFeatures } from './features';
import type { TContext, TFeatures } from './features';

export type TMethod = { name: string; predict: (ctx: TContext) => number };

const sum = (values: number[]): number => values.reduce((s, v) => s + v, 0);
const roundTo10 = (v: number): number => Math.max(0, Math.round(v / 10) * 10);

// ---------------------------------------------------------------------------
// 1. Baseline: port of the production algorithm (drankMilkPrediction.ts) with an injectable `now`
// ---------------------------------------------------------------------------
const weightedAverage = (values: number[]): number | null => {
  const n = values.length;
  if (n === 0) return null;
  const weights = values.map((_, i) => (n === 1 ? 1 : 0.5 + i / (n - 1)));
  return sum(values.map((v, i) => v * weights[i])) / sum(weights);
};

const bucketTotals = (events: { at: number; amount: number }[], hours: number): number[] => {
  if (events.length === 0) return [];
  const start = events[0].at;
  const bucketMs = hours * msPerHour;
  return events.reduce<number[]>((buckets, e) => {
    const idx = Math.floor((e.at - start) / bucketMs);
    const filled = buckets.length > idx ? buckets : [...buckets, ...Array<number>(idx + 1 - buckets.length).fill(0)];
    return filled.map((v, i) => (i === idx ? v + e.amount : v));
  }, []);
};

const baselineForWindow = (ctx: TContext, hours: number): number => {
  const totals = bucketTotals(ctx.events, hours);
  const first = weightedAverage(totals);
  if (first === null) return 0;
  const kept = totals.filter((t) => t >= 0.5 * first);
  const avg = weightedAverage(kept) ?? first;
  const recent = sum(ctx.events.filter((e) => e.at >= ctx.now - hours * msPerHour).map((e) => e.amount));
  return Math.max(0, avg - recent);
};

const baselinePredict = (full: TContext): number => {
  const ctx = { ...full, events: full.events.filter((e) => e.at >= full.now - 36 * msPerDay) };
  const parts = [
    { value: baselineForWindow(ctx, 2), weight: 1.5 },
    { value: baselineForWindow(ctx, 4), weight: 1.2 },
    { value: baselineForWindow(ctx, 6), weight: 1.0 },
  ];
  const combined = sum(parts.map((p) => p.value * p.weight)) / sum(parts.map((p) => p.weight));
  const top5 = ctx.events.map((e) => e.amount).sort((a, b) => a - b).slice(-5);
  const max = top5.length ? sum(top5) / top5.length : 0;
  if (!combined || !max) return roundTo10(combined);
  const norm = Math.min(combined, max);
  const reduced = norm * (1 - (norm / max) * 0.33);
  return roundTo10(reduced);
};

export const baseline: TMethod = { name: '1 baseline (current)', predict: baselinePredict };

// ---------------------------------------------------------------------------
// 2. Gap-rate: intake rate (ml/h over last 3 days) x hours since last feed, capped by typical feed
// ---------------------------------------------------------------------------
export const gapRate = (safety = 0.9): TMethod => ({
  name: `2 gap-rate x${safety}`,
  predict: ({ now, feeds }) => {
    const last = feeds[feeds.length - 1];
    if (!last) return 0;
    const window = 3 * msPerDay;
    const recent = feeds.filter((f) => f.at >= now - window);
    if (recent.length < 3) return roundTo10(median(feeds.map((f) => f.amount)) * safety);
    const spanMs = now - recent[0].at;
    const rate = sum(recent.map((f) => f.amount)) / (spanMs / msPerHour); // ml per hour
    const gapH = (now - last.at) / msPerHour;
    const typical = median(recent.map((f) => f.amount));
    return roundTo10(Math.min(rate * gapH, 1.2 * typical) * safety);
  },
});

// ---------------------------------------------------------------------------
// 3. Time-of-day profile: recency-weighted median of feeds at a similar clock time
// ---------------------------------------------------------------------------
const circularHourDistance = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 24;
  return Math.min(d, 24 - d);
};

export const timeOfDay = (safety = 0.9, windowH = 2, days = 14): TMethod => ({
  name: `3 time-of-day x${safety}`,
  predict: ({ now, feeds }) => {
    const hour = localHour(now);
    const similar = feeds
      .filter((f) => f.at >= now - days * msPerDay && circularHourDistance(localHour(f.at), hour) <= windowH)
      .map((f) => ({ value: f.amount, weight: Math.exp(-(now - f.at) / (5 * msPerDay)) }));
    const pool = similar.length >= 3 ? similar : feeds.slice(-10).map((f) => ({ value: f.amount, weight: 1 }));
    return roundTo10(weightedMedian(pool) * safety);
  },
});

// ---------------------------------------------------------------------------
// 4. Daily budget: how much of the expected day is still to be fed, split over expected remaining feeds
// ---------------------------------------------------------------------------
type TDayStats = { total: number; count: number; cumAtClock: number; countAtClock: number };

const dayStatsAtClock = (feeds: TFeed[], dayStart: number, now: number): TDayStats => {
  const dayFeeds = feeds.filter((f) => f.at >= dayStart && f.at < dayStart + msPerDay);
  const elapsed = now - dayStart;
  const upTo = dayFeeds.filter((f) => f.at - dayStart <= elapsed);
  return {
    total: sum(dayFeeds.map((f) => f.amount)),
    count: dayFeeds.length,
    cumAtClock: sum(upTo.map((f) => f.amount)),
    countAtClock: upTo.length,
  };
};

export const dailyBudget = (safety = 0.9, historyDays = 5): TMethod => ({
  name: `4 daily-budget x${safety}`,
  predict: ({ now, feeds }) => {
    const todayStart = babyDayStart(now);
    const past = Array.from({ length: historyDays }, (_, i) => todayStart - (i + 1) * msPerDay)
      // "same moment" on each previous day
      .map((start) => dayStatsAtClock(feeds, start, start + (now - todayStart)))
      .filter((d) => d.count >= 3);
    if (past.length === 0) return roundTo10(median(feeds.slice(-10).map((f) => f.amount)) * safety);

    const dailyTotal = sum(past.map((d) => d.total)) / past.length;
    const dailyCount = sum(past.map((d) => d.count)) / past.length;
    const expectedSoFar = sum(past.map((d) => d.cumAtClock)) / past.length;

    const today = dayStatsAtClock(feeds, todayStart, now);
    const remainingMl = Math.max(0, dailyTotal - today.cumAtClock);
    const remainingFeeds = Math.max(1, dailyCount - Math.max(today.countAtClock, 0));
    const perFeed = remainingMl / remainingFeeds;

    // if we are behind the usual curve, nudge up a little (and the opposite when ahead), bounded
    const behind = (expectedSoFar - today.cumAtClock) / Math.max(dailyTotal, 1);
    const adjust = 1 + Math.max(-0.2, Math.min(0.2, behind));
    const typical = dailyTotal / Math.max(dailyCount, 1);
    return roundTo10(Math.min(perFeed * adjust, 1.3 * typical) * safety);
  },
});

// ---------------------------------------------------------------------------
// 5. Ridge regression on gap / sleep / time-of-day / progress-in-day features (walk-forward trained)
// ---------------------------------------------------------------------------
const featureCache = new Map<string, TFeatures>();

const featuresForFeed = (ctx: TContext, index: number): TFeatures => {
  const at = ctx.feeds[index].at;
  const key = `${at}`;
  const cached = featureCache.get(key);
  if (cached) return cached;
  const f = extractFeatures({
    now: at,
    feeds: ctx.feeds.slice(0, index),
    events: [],
    sleeps: ctx.sleeps.filter((s) => s.start < at),
  });
  featureCache.set(key, f);
  return f;
};

const solve = (matrix: number[][], vector: number[]): number[] => {
  const n = vector.length;
  const aug = matrix.map((row, i) => [...row, vector[i]]);
  const reduced = Array.from({ length: n }, (_, col) => col).reduce((m, col) => {
    const pivot = m.reduce((best, _, r) => (r >= col && Math.abs(m[r][col]) > Math.abs(m[best][col]) ? r : best), col);
    const swapped = m.map((row, r) => (r === col ? m[pivot] : r === pivot ? m[col] : row));
    const p = swapped[col][col] || 1e-12;
    return swapped.map((row, r) => {
      if (r === col) return row.map((v) => v / p);
      const factor = row[col] / p;
      return row.map((v, c) => v - factor * swapped[col][c]);
    });
  }, aug);
  return reduced.map((row) => row[n]);
};

export type TFeatureKey = keyof TFeatures;
const sleepKeys: TFeatureKey[] = ['awakeH', 'asleepNow', 'lastSleepH', 'sleepLast24H'];
const allKeys: TFeatureKey[] = [
  'gapH', 'awakeH', 'asleepNow', 'lastSleepH', 'sleepLast24H', 'sinHour', 'cosHour',
  'mlToday', 'feedsToday', 'last24hMl', 'lastFeedMl', 'meanLast5',
];

export const ridge = (name: string, keys: TFeatureKey[], safety = 0.95, lambda = 5, trainDays = 21): TMethod => ({
  name,
  predict: (ctx) => {
    const { feeds, now } = ctx;
    const rows = feeds
      .map((f, i) => ({ f, i }))
      .filter(({ f, i }) => f.at >= now - trainDays * msPerDay && i > 5)
      .map(({ f, i }) => ({ x: keys.map((k) => featuresForFeed(ctx, i)[k]), y: f.amount }));
    const fallback = roundTo10(median(feeds.slice(-10).map((f) => f.amount)) * safety);
    if (rows.length < 25) return fallback;

    const mean = keys.map((_, c) => sum(rows.map((r) => r.x[c])) / rows.length);
    const std = keys.map((_, c) => Math.sqrt(sum(rows.map((r) => (r.x[c] - mean[c]) ** 2)) / rows.length) || 1);
    const norm = (x: number[]): number[] => [1, ...x.map((v, c) => (v - mean[c]) / std[c])];
    const X = rows.map((r) => norm(r.x));
    const dim = keys.length + 1;
    const xtx = Array.from({ length: dim }, (_, a) =>
      Array.from({ length: dim }, (_, b) => sum(X.map((row) => row[a] * row[b])) + (a === b && a > 0 ? lambda : 0)),
    );
    const xty = Array.from({ length: dim }, (_, a) => sum(X.map((row, i) => row[a] * rows[i].y)));
    const w = solve(xtx, xty);

    const current = extractFeatures(ctx);
    const pred = sum(norm(keys.map((k) => current[k])).map((v, i) => v * w[i]));
    const bounded = Math.max(40, Math.min(pred, 1.5 * Math.max(...rows.map((r) => r.y))));
    return roundTo10(bounded * safety);
  },
});

export const ridgeSleepAware: TMethod = ridge('5 ridge (sleep+time+day)', allKeys);
export const ridgeNoSleep: TMethod = ridge(
  '5b ridge (no sleep, ablation)',
  allKeys.filter((k) => !sleepKeys.includes(k)),
);

export const allMethods = (): TMethod[] => [baseline, gapRate(), timeOfDay(), dailyBudget(), ridgeSleepAware, ridgeNoSleep];
