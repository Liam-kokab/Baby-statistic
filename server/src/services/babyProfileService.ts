import type { TBabyProfile, TBabySex } from 'baby-statistic-common';
import { babyRepository } from '../repositories/babyRepository';
import { nowOslo } from '../utils/time';

export class BabyProfileError extends Error {}

const MS_PER_DAY = 86_400_000;
const TERM_DAYS = 40 * 7;
const PREMATURE_BELOW_WEEKS = 37;

const SEXES: TBabySex[] = ['girl', 'boy'];

const toDay = (iso: string): number => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

const isRealDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

const optionalInt = (value: unknown, name: string, min: number, max: number): number | null => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new BabyProfileError(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
};

const describeDuration = (days: number): string => {
  const weeks = Math.floor(days / 7);
  const months = Math.floor(days / 30.44);
  return days < 14
    ? `${days} days`
    : `${weeks} weeks and ${days % 7} days${months >= 2 ? ` (about ${months} months)` : ''}`;
};

export const babyProfileService = {
  get: (babyId: number): TBabyProfile | null => babyRepository.findProfile(babyId),

  update: (babyId: number, body: Record<string, unknown>): TBabyProfile | null => {
    const { dateOfBirth, sex } = body;
    if (dateOfBirth !== null && dateOfBirth !== undefined && dateOfBirth !== '') {
      if (typeof dateOfBirth !== 'string' || !isRealDate(dateOfBirth)) throw new BabyProfileError('dateOfBirth must be a date (YYYY-MM-DD)');
      if (toDay(dateOfBirth) > toDay(nowOslo())) throw new BabyProfileError('dateOfBirth cannot be in the future');
    }
    if (sex !== null && sex !== undefined && sex !== '' && !SEXES.includes(sex as TBabySex)) {
      throw new BabyProfileError(`sex must be one of: ${SEXES.join(', ')}`);
    }
    const gestationalWeeks = optionalInt(body.gestationalWeeks, 'gestationalWeeks', 20, 45);
    return babyRepository.updateProfile(babyId, {
      dateOfBirth: typeof dateOfBirth === 'string' && dateOfBirth !== '' ? dateOfBirth : null,
      sex: SEXES.includes(sex as TBabySex) ? (sex as TBabySex) : null,
      birthWeightGrams: optionalInt(body.birthWeightGrams, 'birthWeightGrams', 300, 8000),
      gestationalWeeks,
      gestationalDays: gestationalWeeks === null ? null : (optionalInt(body.gestationalDays, 'gestationalDays', 0, 6) ?? 0),
    });
  },

  // One short sentence for the chat system prompt; null when nothing is known.
  toPrompt: (babyId: number): string | null => {
    const profile = babyRepository.findProfile(babyId);
    if (!profile) return null;
    const { dateOfBirth, sex, birthWeightGrams, gestationalWeeks, gestationalDays } = profile;
    const today = nowOslo().slice(0, 10);
    const facts = [
      sex ? `sex: ${sex}` : '',
      dateOfBirth ? `born ${dateOfBirth}, so ${describeDuration(Math.max(0, Math.round((toDay(today) - toDay(dateOfBirth)) / MS_PER_DAY)))} old today` : '',
      birthWeightGrams ? `birth weight ${birthWeightGrams} g` : '',
      gestationalWeeks === null ? '' : `born at ${gestationalWeeks}+${gestationalDays ?? 0} weeks of pregnancy`,
    ];
    const premature = dateOfBirth && gestationalWeeks !== null && gestationalWeeks < PREMATURE_BELOW_WEEKS;
    const correctedDays = premature
      ? Math.round((toDay(today) - toDay(dateOfBirth)) / MS_PER_DAY) - (TERM_DAYS - (gestationalWeeks * 7 + (gestationalDays ?? 0)))
      : 0;
    const known = [...facts, premature ? `premature, corrected age ${describeDuration(Math.max(0, correctedDays))}` : ''].filter(Boolean);
    return known.length > 0 ? `Facts about this baby (today is ${today}): ${known.join('; ')}. Use them when judging whether amounts or development fit the baby's age.` : null;
  },
};
