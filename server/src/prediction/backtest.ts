import { loadEvents, loadSleep, mergeIntoFeeds, msPerDay } from './data';
import type { TMethod } from './methods';

export type TMetrics = {
  name: string;
  n: number;
  waste: number;
  shortfall: number;
  mae: number;
  bias: number;
  coverage: number;
  wastePerFeed: number;
};

const warmupDays = 7;

export const computeMetrics = (name: string, pairs: { pred: number; actual: number }[]): TMetrics => {
  const n = pairs.length;
  const sum = (f: (p: { pred: number; actual: number }) => number): number => pairs.reduce((s, p) => s + f(p), 0);
  const waste = sum((p) => Math.max(0, p.pred - p.actual));
  const actualTotal = sum((p) => p.actual);
  return {
    name,
    n,
    waste,
    shortfall: sum((p) => Math.max(0, p.actual - p.pred)),
    mae: sum((p) => Math.abs(p.pred - p.actual)) / n,
    bias: sum((p) => p.actual - p.pred) / n,
    coverage: sum((p) => Math.min(p.pred, p.actual)) / actualTotal,
    wastePerFeed: waste / n,
  };
};

/** Walk-forward: each feed is predicted from data strictly before it. `sinceDays` limits the scored range. */
export const runBacktest = (methods: TMethod[], sinceDays?: number, excludeLastDays = 0): TMetrics[] => {
  const events = loadEvents();
  const feeds = mergeIntoFeeds(events);
  const sleeps = loadSleep();
  const firstAt = feeds[0].at;
  const lastAt = feeds[feeds.length - 1].at;

  const scored = feeds
    .map((feed, i) => ({ feed, i }))
    .filter(({ feed }) => feed.at >= firstAt + warmupDays * msPerDay)
    .filter(({ feed }) => sinceDays === undefined || feed.at >= lastAt - sinceDays * msPerDay)
    .filter(({ feed }) => feed.at <= lastAt - excludeLastDays * msPerDay);

  return methods.map((m) =>
    computeMetrics(
      m.name,
      scored.map(({ feed, i }) => ({
        pred: m.predict({
          now: feed.at,
          feeds: feeds.slice(0, i),
          events: events.filter((e) => e.at < feed.at),
          sleeps: sleeps.filter((s) => s.start < feed.at),
        }),
        actual: feed.amount,
      })),
    ),
  );
};

export const formatMetrics = (rows: TMetrics[]): string =>
  [
    'method'.padEnd(34) + 'n'.padStart(5) + 'MAE'.padStart(8) + 'bias'.padStart(8) + 'waste/f'.padStart(9) + 'short'.padStart(8) + 'cover%'.padStart(8),
    ...rows.map((r) =>
      r.name.padEnd(34) +
      String(r.n).padStart(5) +
      r.mae.toFixed(1).padStart(8) +
      r.bias.toFixed(1).padStart(8) +
      r.wastePerFeed.toFixed(1).padStart(9) +
      r.shortfall.toFixed(0).padStart(8) +
      (r.coverage * 100).toFixed(0).padStart(8),
    ),
  ].join('\n');
