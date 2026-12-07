import { localHour, msPerDay } from './common';
import { extractFeatures } from './features';
import type { TContext } from './features';
import type { TMethod } from './methods';

const sum = (values: number[]): number => values.reduce((s, v) => s + v, 0);
const roundTo = (v: number, step: number): number => Math.max(0, Math.round(v / step) * step);

export type TKnnOptions = {
  name: string;
  k: number;
  quantile: number; // 0.5 = weighted median of neighbours; lower = safer
  trainDays: number;
  step: number;
  scale: number;
  hourW: number;
  gapW: number;
  lastW: number;
  idxW: number;
  bigW: number;
  sleepW: number;
  dayDefW: number;
  wakeDefW: number;
  eveW: number;
  sinceWakeW: number;
  awakeW: number;
  halfLifeDays: number;
  noCache?: boolean; // production: data changes between calls, so never reuse cached points
};

const circ = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 24;
  return Math.min(d, 24 - d);
};

type TPoint = { hour: number; gap: number; last: number; idx: number; awake: number; big: number; sleep: number; dayDef: number; wakeDef: number; eve: number; sinceWake: number };

const pointFrom = (ctx: TContext, withDay: boolean): TPoint => {
  const f = extractFeatures(ctx, withDay);
  return { hour: localHour(ctx.now), gap: f.gapH, last: f.lastFeedMl, idx: f.feedsToday, awake: f.awakeH, big: f.maxToday >= 190 ? 1 : 0, sleep: f.sleepLast24H, dayDef: f.dayDeficit, wakeDef: f.wakeDeficit, eve: f.eveningNeed, sinceWake: f.mlSinceWake };
};

const lowerBound = (n: number, pred: (i: number) => boolean): number => {
  const search = (lo: number, hi: number): number => {
    if (lo >= hi) return lo;
    const mid = (lo + hi) >> 1;
    return pred(mid) ? search(lo, mid) : search(mid + 1, hi);
  };
  return search(0, n);
};

// Without day features only the last day of feeds matters, so slice that (time-sorted) list to a short window
const windowMs = 3 * msPerDay;

const cache = new Map<number, TPoint>();
const pointAt = (ctx: TContext, i: number, withDay: boolean, noCache?: boolean): TPoint => {
  const at = ctx.feeds[i].at;
  const hit = noCache ? undefined : cache.get(at);
  if (hit) return hit;
  const feedsFrom = withDay ? 0 : lowerBound(i, (j) => ctx.feeds[j].at >= at - windowMs);
  const sleepsEnd = lowerBound(ctx.sleeps.length, (j) => ctx.sleeps[j].start >= at);
  const p = pointFrom({ now: at, feeds: ctx.feeds.slice(feedsFrom, i), events: [], sleeps: ctx.sleeps.slice(0, sleepsEnd) }, withDay);
  if (!noCache) cache.set(at, p);
  return p;
};

export const knn = (o: TKnnOptions): TMethod => ({
  name: o.name,
  predict: (ctx) => {
    const { feeds, now } = ctx;
    const withDay = o.dayDefW !== 0 || o.wakeDefW !== 0 || o.eveW !== 0 || o.sinceWakeW !== 0;
    const cur = pointFrom(ctx, withDay);
    const cands = feeds
      .map((f, i) => ({ f, i }))
      .filter(({ f, i }) => f.at >= now - o.trainDays * msPerDay && i > 5)
      .map(({ f, i }) => {
        const p = pointAt(ctx, i, withDay, o.noCache);
        const dist =
          (o.hourW * circ(p.hour, cur.hour)) ** 2 +
          (o.gapW * (p.gap - cur.gap)) ** 2 +
          (o.lastW * (p.last - cur.last) / 50) ** 2 +
          (o.idxW * (p.idx - cur.idx)) ** 2 +
          (o.awakeW * (p.awake - cur.awake)) ** 2 +
          (o.bigW * (p.big - cur.big)) ** 2 +
          (o.sleepW * (p.sleep - cur.sleep)) ** 2 +
          ((o.dayDefW * (p.dayDef - cur.dayDef)) / 50) ** 2 +
          ((o.wakeDefW * (p.wakeDef - cur.wakeDef)) / 50) ** 2 +
          ((o.eveW * (p.eve - cur.eve)) / 50) ** 2 +
          ((o.sinceWakeW * (p.sinceWake - cur.sinceWake)) / 50) ** 2;
        return { y: f.amount, dist, recency: Math.pow(0.5, (now - f.at) / (o.halfLifeDays * msPerDay)) };
      })
      .sort((a, b) => a.dist - b.dist)
      .slice(0, o.k);
    if (cands.length < 5) return 80;
    const items = cands.map((c) => ({ y: c.y, w: c.recency / (1 + c.dist) })).sort((a, b) => a.y - b.y);
    const total = sum(items.map((i) => i.w));
    const target = o.quantile * total;
    const pick = items.reduce<{ acc: number; y: number | null }>(
      (s, it) => (s.y !== null ? s : s.acc + it.w >= target ? { acc: s.acc, y: it.y } : { acc: s.acc + it.w, y: null }),
      { acc: 0, y: null },
    );
    return roundTo((pick.y ?? items[items.length - 1].y) * o.scale, o.step);
  },
});


