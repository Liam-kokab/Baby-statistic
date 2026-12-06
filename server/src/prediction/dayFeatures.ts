import { localHour, median, msPerDay, msPerHour } from './common';
import type { TFeed, TSleepSpan } from './common';

export type TDayFeatures = {
  dayAwakeH: number; // hours since the first wake-up after 06:00
  mlSinceDayWake: number;
  dayDeficit: number; // typical ml consumed by the same point since day-wake on earlier days minus today's
  mlSinceWake: number; // ml drunk since the current awake period started
  feedsSinceWake: number;
  wakeDeficit: number; // same, but vs. the same-numbered wake-up on earlier days
  eveningTypical: number; // typical size of the 17-21:30 feed on earlier days
  eveningNeed: number; // eveningTypical while that feed is still expected today, else 0
  eveningDelta: number; // hours until the usual time of the evening feed (0 when not due)
};

const historyDays = 7;
const dayStartHour = 5;
const slackMs = 15 * 60 * 1000;

const sum = (values: number[]): number => values.reduce((s, v) => s + v, 0);
const mean = (values: number[]): number => (values.length ? sum(values) / values.length : 0);

const mlBetween = (feeds: TFeed[], from: number, to: number): number =>
  sum(feeds.filter((f) => f.at >= from - slackMs && f.at <= to).map((f) => f.amount));

const wakesInDay = (sleeps: TSleepSpan[], dayStart: number, now: number): number[] =>
  sleeps
    .map((s) => s.end)
    .filter((e): e is number => e !== null && e <= now && e >= dayStart + msPerHour && e < dayStart + msPerDay)
    .sort((a, b) => a - b);

export const extractDayFeatures = (
  now: number,
  feeds: TFeed[],
  sleeps: TSleepSpan[],
  dayStart: number,
  asleepNow: boolean,
): TDayFeatures => {
  const hour = localHour(now);
  const wakesToday = wakesInDay(sleeps, dayStart, now);
  const dayWake = wakesToday[0] ?? dayStart + msPerHour;
  const elapsed = Math.max(0, now - dayWake);

  const pastDays = Array.from({ length: historyDays }, (_, i) => dayStart - (i + 1) * msPerDay)
    .map((start) => ({ start, feeds: feeds.filter((f) => f.at >= start && f.at < start + msPerDay), wakes: wakesInDay(sleeps, start, start + msPerDay) }))
    .filter((d) => d.feeds.length >= 3);

  // --- how far into the day vs. earlier days, measured from the first wake-up after 06:00
  const dayExpected = mean(pastDays.map((d) => mlBetween(feeds, d.wakes[0] ?? d.start + msPerHour, (d.wakes[0] ?? d.start + msPerHour) + elapsed)));
  const mlSinceDayWake = mlBetween(feeds, dayWake, now);

  // --- current awake period vs. the same-numbered wake-up on earlier days
  const lastWake = [...sleeps].map((s) => s.end).filter((e): e is number => e !== null && e <= now).pop();
  const wakeIdx = lastWake === undefined ? -1 : wakesToday.indexOf(lastWake);
  const wakeElapsed = lastWake === undefined ? 0 : now - lastWake;
  const comparable = asleepNow || wakeIdx < 0 ? [] : pastDays.filter((d) => d.wakes[wakeIdx] !== undefined);
  const wakeExpected = mean(comparable.map((d) => mlBetween(feeds, d.wakes[wakeIdx], d.wakes[wakeIdx] + wakeElapsed)));
  const mlSinceWake = asleepNow || lastWake === undefined ? 0 : mlBetween(feeds, lastWake, now);
  const feedsSinceWake = asleepNow || lastWake === undefined ? 0 : feeds.filter((f) => f.at >= lastWake - slackMs && f.at <= now).length;

  // --- the big evening feed (around 18-20)
  const eveningOf = (list: TFeed[]): TFeed | undefined =>
    list.filter((f) => localHour(f.at) >= 17 && localHour(f.at) < 21.5).sort((a, b) => b.amount - a.amount)[0];
  const evenings = pastDays.map((d) => eveningOf(d.feeds)).filter((f): f is TFeed => !!f);
  const eveningTypical = evenings.length ? median(evenings.map((f) => f.amount)) : 0;
  const eveningHour = evenings.length ? median(evenings.map((f) => localHour(f.at))) : 19;
  const todayEvening = eveningOf(feeds.filter((f) => f.at >= dayStart));
  const done = !!todayEvening && todayEvening.amount >= 0.8 * eveningTypical;
  const due = hour >= 15.5 && hour < 22 && !done;

  return {
    dayAwakeH: Math.min(elapsed / msPerHour, 18),
    mlSinceDayWake,
    dayDeficit: dayExpected - mlSinceDayWake,
    mlSinceWake,
    feedsSinceWake,
    wakeDeficit: comparable.length ? wakeExpected - mlSinceWake : 0,
    eveningTypical,
    eveningNeed: due ? eveningTypical : 0,
    eveningDelta: due ? Math.max(-3, Math.min(6, eveningHour - hour)) : 0,
  };
};
