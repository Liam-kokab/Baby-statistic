import { median, msPerDay } from './common';
import type { TFeed } from './common';
import { extractFeatures } from './features';
import type { TContext } from './features';
import { dailyBudget, timeOfDay } from './methods';
import type { TMethod } from './methods';

const sum = (values: number[]): number => values.reduce((s, v) => s + v, 0);
const roundTo = (v: number, step: number): number => Math.max(0, Math.round(v / step) * step);

const todRaw = timeOfDay(1, 2, 14);
const budgetRaw = dailyBudget(1, 5);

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

const vectorCache = new Map<number, number[]>();

const vectorAt = (ctx: TContext, index: number): number[] => {
  const at = ctx.feeds[index].at;
  const cached = vectorCache.get(at);
  if (cached) return cached;
  const sub: TContext = {
    now: at,
    feeds: ctx.feeds.slice(0, index),
    events: [],
    sleeps: ctx.sleeps.filter((s) => s.start < at),
  };
  const v = vectorFrom(sub);
  vectorCache.set(at, v);
  return v;
};

const vectorFrom = (ctx: TContext): number[] => {
  const f = extractFeatures(ctx);
  return [
    f.gapH, f.gapH ** 2, f.awakeH, f.asleepNow, f.lastSleepH, f.sleepLast24H, f.sinHour, f.cosHour,
    f.mlToday, f.feedsToday, f.last24hMl, f.lastFeedMl, f.meanLast5,
    f.dayAwakeH, f.dayDeficit, f.mlSinceWake, f.feedsSinceWake, f.wakeDeficit, f.eveningNeed, f.eveningDelta, f.maxToday,
    todRaw.predict(ctx), budgetRaw.predict(ctx),
  ];
};

type TStackOptions = { name: string; tau: number; lambda: number; trainDays: number; step: number; scale: number };

/** Ridge with pinball loss (IRLS): tau > 0.5 penalises under-pouring more than over-pouring. */
export const stackedQuantile = ({ name, tau, lambda, trainDays, step, scale }: TStackOptions): TMethod => ({
  name,
  predict: (ctx) => {
    const { feeds, now } = ctx;
    const rows = feeds
      .map((f: TFeed, i: number) => ({ f, i }))
      .filter(({ f, i }) => f.at >= now - trainDays * msPerDay && i > 5)
      .map(({ f, i }) => ({ x: vectorAt(ctx, i), y: f.amount }));
    if (rows.length < 30) return roundTo(median(feeds.slice(-10).map((f) => f.amount)) * 0.8, step);

    const dim = rows[0].x.length;
    const mean = Array.from({ length: dim }, (_, c) => sum(rows.map((r) => r.x[c])) / rows.length);
    const std = Array.from({ length: dim }, (_, c) => Math.sqrt(sum(rows.map((r) => (r.x[c] - mean[c]) ** 2)) / rows.length) || 1);
    const norm = (x: number[]): number[] => [1, ...x.map((v, c) => (v - mean[c]) / std[c])];
    const X = rows.map((r) => norm(r.x));
    const d = dim + 1;

    const fit = (weights: number[]): number[] => {
      const xtx = Array.from({ length: d }, (_, a) =>
        Array.from({ length: d }, (_, b) => sum(X.map((row, i) => weights[i] * row[a] * row[b])) + (a === b && a > 0 ? lambda : 0)),
      );
      const xty = Array.from({ length: d }, (_, a) => sum(X.map((row, i) => weights[i] * row[a] * rows[i].y)));
      return solve(xtx, xty);
    };

    const w = Array.from({ length: 6 }).reduce<number[]>(
      (current) => {
        const weights = X.map((row, i) => {
          const resid = rows[i].y - sum(row.map((v, c) => v * current[c]));
          const base = resid > 0 ? tau : 1 - tau;
          return base / Math.max(Math.abs(resid), 5);
        });
        return fit(weights);
      },
      fit(rows.map(() => 1)),
    );

    const xNow = norm(vectorFrom(ctx));
    const pred = sum(xNow.map((v, i) => v * w[i]));
    const maxY = Math.max(...rows.map((r) => r.y));
    return roundTo(Math.max(40, Math.min(pred, 1.5 * maxY)) * scale, step);
  },
});

export const blend = (name: string, parts: { method: TMethod; weight: number }[], step: number): TMethod => ({
  name,
  predict: (ctx) => roundTo(sum(parts.map((p) => p.method.predict(ctx) * p.weight)) / sum(parts.map((p) => p.weight)), step),
});

