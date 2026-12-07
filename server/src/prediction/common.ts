export type TEvent = { at: number; amount: number; source: string };
export type TFeed = { at: number; amount: number };
export type TSleepSpan = { start: number; end: number | null };

export const msPerHour = 60 * 60 * 1000;
export const msPerDay = 24 * msPerHour;

// Events closer than this are one feeding (e.g. a boob top-up right before a bottle)
const mergeGapMs = 20 * 60 * 1000;

export const mergeIntoFeeds = (events: TEvent[]): TFeed[] => {
  const feeds: TFeed[] = [];
  events.forEach((e) => {
    const last = feeds[feeds.length - 1];
    if (last && e.at - last.at <= mergeGapMs) {
      feeds[feeds.length - 1] = { at: last.at, amount: last.amount + e.amount };
    } else {
      feeds.push({ at: e.at, amount: e.amount });
    }
  });
  return feeds;
};

const osloFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Oslo',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

// Oslo UTC offset (whole hours) per UTC hour bucket; Intl is very slow on a Pi, so it is only hit once per bucket.
const offsetCache = new Map<number, number>();

const osloOffsetHours = (ms: number): number => {
  const bucket = Math.floor(ms / msPerHour);
  const hit = offsetCache.get(bucket);
  if (hit !== undefined) return hit;
  const parts = Object.fromEntries(osloFormat.formatToParts(new Date(bucket * msPerHour)).map((p) => [p.type, p.value]));
  const utcHour = (((bucket * msPerHour) % msPerDay) + msPerDay) % msPerDay / msPerHour;
  const offset = (Number(parts.hour) - utcHour + 24) % 24;
  offsetCache.set(bucket, offset);
  return offset;
};

/** Hour of day in Oslo, fractional (e.g. 13.5 = 13:30). */
export const localHour = (ms: number): number => {
  const minuteOfDay = Math.floor((((ms % msPerDay) + msPerDay) % msPerDay) / 60000);
  return (minuteOfDay / 60 + osloOffsetHours(ms)) % 24;
};

/** Start (ms) of the "baby day" containing `ms`; the day rolls over at `dayStartHour` Oslo time. */
export const babyDayStart = (ms: number, dayStartHour = 5): number => {
  const hoursSinceStart = (localHour(ms) - dayStartHour + 24) % 24;
  return ms - hoursSinceStart * msPerHour;
};

export const median = (values: number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
};

export const weightedMedian = (items: { value: number; weight: number }[]): number => {
  if (items.length === 0) return 0;
  const sorted = [...items].sort((a, b) => a.value - b.value);
  const half = sorted.reduce((s, i) => s + i.weight, 0) / 2;
  const { value } = sorted.reduce<{ acc: number; value: number | null }>(
    (state, item) => {
      if (state.value !== null) return state;
      const acc = state.acc + item.weight;
      return acc >= half ? { acc, value: item.value } : { acc, value: null };
    },
    { acc: 0, value: null },
  );
  return value ?? sorted[sorted.length - 1].value;
};
