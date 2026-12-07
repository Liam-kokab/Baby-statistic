import type { TDrankMilk } from 'baby-statistic-common';
import { drankMilkRepository } from '../repositories/drankMilkRepository';
import { sleepRepository } from '../repositories/sleepRepository';
import { toOsloLocal } from '../utils/time';
import { mergeIntoFeeds, msPerDay } from './common';
import type { TSleepSpan } from './common';
import { knn } from './knn';
import type { TKnnOptions } from './knn';
import { getBabyVersion } from '../ws/eventBus';

// Config "c157" from the backtest (doc/prediction-analysis.md): last 30 days ~89% coverage, ~13 ml waste.
export const knnOptions: TKnnOptions = {
  name: 'knn-c157',
  k: 29,
  quantile: 0.55,
  trainDays: 44,
  step: 5,
  scale: 1,
  hourW: 1.5,
  gapW: 1.06,
  lastW: 0.73,
  idxW: 0.36,
  awakeW: 0.98,
  bigW: 0.52,
  sleepW: 0.13,
  halfLifeDays: 14.63,
  dayDefW: 0,
  wakeDefW: 0,
  eveW: 0,
  sinceWakeW: 0,
  noCache: true,
};

// Training window plus lead-in for the sleep/day features
const lookbackDays = 52;
const method = knn(knnOptions);

// The prediction is recomputed at most once per TTL unless this baby's data changed (eventBus version).
const cacheTtlMs = 30 * 1000;
const predictionCache = new Map<number, { version: number; at: number; value: number | null }>();

const compute = (babyId: number, nowMs: number): number | null => {
  const from = toOsloLocal(new Date(nowMs - lookbackDays * msPerDay).toISOString());
  const to = toOsloLocal(new Date(nowMs).toISOString());

  const drinks: TDrankMilk[] = drankMilkRepository.findAll({ from, to }, babyId);
  if (drinks.length === 0) return null;

  const events = drinks
    .map((d) => ({ at: new Date(d.createdAt).getTime(), amount: d.amount, source: d.source }))
    .filter((e) => Number.isFinite(e.at) && e.at < nowMs)
    .sort((a, b) => a.at - b.at);

  const sleeps: TSleepSpan[] = sleepRepository
    .findOrderedForRange({ from, to }, babyId)
    .map((s) => ({ start: new Date(s.start).getTime(), end: s.end ? new Date(s.end).getTime() : null }))
    .filter((s) => Number.isFinite(s.start));

  return method.predict({ now: nowMs, feeds: mergeIntoFeeds(events), events, sleeps });
};

export const predictNextFeedAmount = (babyId: number, nowMs: number = Date.now()): number | null => {
  const version = getBabyVersion(babyId);
  const hit = predictionCache.get(babyId);
  if (hit && hit.version === version && nowMs - hit.at >= 0 && nowMs - hit.at < cacheTtlMs) return hit.value;
  const value = compute(babyId, nowMs);
  predictionCache.set(babyId, { version, at: nowMs, value });
  return value;
};
