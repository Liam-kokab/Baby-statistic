const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit' });

const osloDate = (ms: number): string => dateFmt.format(ms);

const dayDiff = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Oslo calendar days (`YYYY-MM-DD`) a sleep touches — a sleep crossing 00:00 counts for every day it spans. */
const sleepDays = (start: string, end: string | null): string[] => {
  const startMs = Date.parse(start);
  const first = osloDate(startMs);
  const endMs = end ? Date.parse(end) : startMs;
  // An end at exactly 00:00 belongs to the previous day.
  const last = osloDate(endMs > startMs ? endMs - 1 : startMs);
  return Array.from({ length: Math.max(0, dayDiff(first, last)) + 1 }, (_, i) => addDays(first, i));
};

/** Number of distinct Oslo days with any sleep, counting a midnight-crossing sleep on both days. */
export const countActiveSleepDays = (sleeps: { start: string; end: string | null }[]): number =>
  new Set(sleeps.flatMap((s) => sleepDays(s.start, s.end))).size;
