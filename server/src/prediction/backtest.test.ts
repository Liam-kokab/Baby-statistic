import { describe, expect, it } from 'vitest';
import { formatMetrics, runBacktest } from './backtest';
import { loadEvents, mergeIntoFeeds } from './data';
import { allMethods, dailyBudget, gapRate, ridge, timeOfDay } from './methods';

describe('prediction backtest', () => {
  it('merges close events into feeds', () => {
    const feeds = mergeIntoFeeds(loadEvents());
    expect(feeds.length).toBeGreaterThan(100);
  }, 120000);

  it('compares all methods (all history and last 30 days)', () => {
    const all = runBacktest(allMethods());
    const recent = runBacktest(allMethods(), 30);
    console.log(`\nALL HISTORY\n${formatMetrics(all)}\n\nLAST 30 DAYS\n${formatMetrics(recent)}`);
    all.forEach((m) => expect(Number.isFinite(m.mae)).toBe(true));
  }, 120000);

  it('sweeps safety factors', () => {
    const factors = [0.7, 0.8, 0.9, 1.0];
    const methods = factors.flatMap((f) => [gapRate(f), timeOfDay(f), dailyBudget(f), ridge(`5 ridge x${f}`, ['gapH', 'awakeH', 'asleepNow', 'lastSleepH', 'sleepLast24H', 'sinHour', 'cosHour', 'mlToday', 'feedsToday', 'last24hMl', 'lastFeedMl', 'meanLast5'], f)]);
    console.log(`\nSWEEP (all history)\n${formatMetrics(runBacktest(methods))}`);
  }, 120000);
});
