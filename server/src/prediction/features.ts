import { babyDayStart, localHour, msPerDay, msPerHour } from './common';
import type { TEvent, TFeed, TSleepSpan } from './common';
import { extractDayFeatures } from './dayFeatures';
import type { TDayFeatures } from './dayFeatures';

export type TContext = {
  now: number;
  feeds: TFeed[]; // merged feedings strictly before `now`
  events: TEvent[]; // raw drank-milk events strictly before `now`
  sleeps: TSleepSpan[]; // sleep spans that started before `now` (end may be in the future => still asleep)
};

export type TFeatures = TDayFeatures & {
  gapH: number;
  awakeH: number;
  asleepNow: number;
  lastSleepH: number;
  sleepLast24H: number;
  sinHour: number;
  cosHour: number;
  mlToday: number;
  feedsToday: number;
  last24hMl: number;
  lastFeedMl: number;
  meanLast5: number;
  maxToday: number;
};

const cap = (v: number, max: number): number => Math.min(v, max);

export const lastSleepInfo = (
  sleeps: TSleepSpan[],
  now: number,
): { asleepNow: boolean; awakeMs: number; lastSleepMs: number; sleepLast24Ms: number } => {
  const last = sleeps[sleeps.length - 1];
  const asleepNow = !!last && (last.end === null || last.end > now);
  const lastDone = [...sleeps].reverse().find((s) => s.end !== null && s.end <= now);
  const awakeMs = asleepNow ? 0 : lastDone?.end ? now - lastDone.end : 6 * msPerHour;
  const lastSleepMs = lastDone?.end ? lastDone.end - lastDone.start : 0;
  const sleepLast24Ms = sleeps.reduce((s, sp) => {
    const start = Math.max(sp.start, now - msPerDay);
    const end = Math.min(sp.end ?? now, now);
    return end > start ? s + (end - start) : s;
  }, 0);
  return { asleepNow, awakeMs, lastSleepMs, sleepLast24Ms };
};

const emptyDayFeatures: TDayFeatures = {
  dayAwakeH: 0,
  mlSinceDayWake: 0,
  dayDeficit: 0,
  mlSinceWake: 0,
  feedsSinceWake: 0,
  wakeDeficit: 0,
  eveningTypical: 0,
  eveningNeed: 0,
  eveningDelta: 0,
};

// withDayFeatures=false skips the expensive per-day history features (zero-filled instead)
export const extractFeatures = (ctx: TContext, withDayFeatures = true): TFeatures => {
  const { now, feeds, sleeps } = ctx;
  const last = feeds[feeds.length - 1];
  const hour = localHour(now);
  const dayStart = babyDayStart(now);
  const today = feeds.filter((f) => f.at >= dayStart);
  const sleep = lastSleepInfo(sleeps, now);
  const last5 = feeds.slice(-5);

  return {
    ...(withDayFeatures ? extractDayFeatures(now, feeds, sleeps, dayStart, sleep.asleepNow) : emptyDayFeatures),
    gapH: cap(last ? (now - last.at) / msPerHour : 6, 10),
    awakeH: cap(sleep.awakeMs / msPerHour, 8),
    asleepNow: sleep.asleepNow ? 1 : 0,
    lastSleepH: cap(sleep.lastSleepMs / msPerHour, 12),
    sleepLast24H: sleep.sleepLast24Ms / msPerHour,
    sinHour: Math.sin((2 * Math.PI * hour) / 24),
    cosHour: Math.cos((2 * Math.PI * hour) / 24),
    mlToday: today.reduce((s, f) => s + f.amount, 0),
    feedsToday: today.length,
    last24hMl: feeds.filter((f) => f.at >= now - msPerDay).reduce((s, f) => s + f.amount, 0),
    lastFeedMl: last?.amount ?? 0,
    maxToday: Math.max(0, ...today.map((f) => f.amount)),
    meanLast5: last5.length ? last5.reduce((s, f) => s + f.amount, 0) / last5.length : 0,
  };
};


