import drankFixture from './fixtures/drankMilk-all.json';
import sleepFixture from './fixtures/sleep-all.json';
import type { TEvent, TSleepSpan } from './common';

export * from './common';

type TRawDrink = { amount: number; source: string; createdAt: string };
type TRawSleep = { start: string; end: string | null };

export const loadEvents = (): TEvent[] =>
  (drankFixture.drankMilk as TRawDrink[])
    .map((d) => ({ at: new Date(d.createdAt).getTime(), amount: d.amount, source: d.source }))
    .sort((a, b) => a.at - b.at);

export const loadSleep = (): TSleepSpan[] =>
  (sleepFixture.sleep as TRawSleep[])
    .map((s) => ({ start: new Date(s.start).getTime(), end: s.end ? new Date(s.end).getTime() : null }))
    .sort((a, b) => a.start - b.start);
