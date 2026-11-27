import type { TSleep } from 'baby-statistic-common';

export type TDaySegment = {
  id: number;
  kind: 'sleep' | 'awake';
  /** Segment start; also the key `groupByDay`/`groupByWeek` expect. */
  createdAt: string;
  end: string | null;
  /** Oslo calendar day (`YYYY-MM-DD`) this segment belongs to. */
  date: string;
  startMs: number;
  ms: number;
  fromPrevDay: boolean;
  toNextDay: boolean;
};

type TPiece = { date: string; startMs: number; endMs: number; fromPrevDay: boolean; toNextDay: boolean };

const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit' });

const osloDate = (ms: number): string => dateFmt.format(ms);

const nextDate = (date: string): string => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** The instant Oslo's calendar day `date` begins (DST-safe: tries both Oslo offsets). */
const midnightMs = (date: string): number => {
  const candidates = ['+01:00', '+02:00'].map((offset) => new Date(`${date}T00:00:00${offset}`).getTime());
  return candidates.find((c) => osloDate(c) === date && osloDate(c - 1) !== date) ?? candidates[0];
};

/** Splits [startMs, endMs] at every Oslo midnight. */
const splitAtMidnight = (startMs: number, endMs: number): TPiece[] => {
  const date = osloDate(startMs);
  const cut = midnightMs(nextDate(date));
  if (endMs <= cut) return [{ date, startMs, endMs, fromPrevDay: false, toNextDay: false }];
  return [
    { date, startMs, endMs: cut, fromPrevDay: false, toNextDay: true },
    ...splitAtMidnight(cut, endMs).map((piece) => ({ ...piece, fromPrevDay: true })),
  ];
};

const toSegments = (id: number, kind: TDaySegment['kind'], startMs: number, endMs: number): TDaySegment[] =>
  splitAtMidnight(startMs, endMs).map((p) => ({
    id,
    kind,
    createdAt: new Date(p.startMs).toISOString(),
    end: new Date(p.endMs).toISOString(),
    date: p.date,
    startMs: p.startMs,
    ms: p.endMs - p.startMs,
    fromPrevDay: p.fromPrevDay,
    toNextDay: p.toNextDay,
  }));

/**
 * Display-only: turns sleep records into per-day sleep and awake segments, split at Oslo 00:00,
 * newest first. Awake segments are the gaps between completed sleeps. Stored data is untouched.
 */
export const buildDaySegments = (items: TSleep[]): TDaySegment[] => {
  const sorted = [...items].sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  const segments = sorted.flatMap((item, i): TDaySegment[] => {
    const startMs = new Date(item.start).getTime();
    const sleep: TDaySegment[] = item.end
      ? toSegments(item.id, 'sleep', startMs, new Date(item.end).getTime())
      : [{ id: item.id, kind: 'sleep', createdAt: item.start, end: null, date: osloDate(startMs), startMs, ms: 0, fromPrevDay: false, toNextDay: false }];
    const prev = sorted[i - 1];
    const prevEnd = prev?.end ? new Date(prev.end).getTime() : null;
    const awake = prevEnd !== null && startMs > prevEnd ? toSegments(item.id, 'awake', prevEnd, startMs) : [];
    return [...sleep, ...awake];
  });
  return segments.sort((a, b) => b.startMs - a.startMs);
};

export const sumMs = (segments: TDaySegment[], kind: TDaySegment['kind']): number =>
  segments.filter((s) => s.kind === kind).reduce((sum, s) => sum + s.ms, 0);

export const countSleep = (segments: TDaySegment[]): number => segments.filter((s) => s.kind === 'sleep').length;
