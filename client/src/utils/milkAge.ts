import type { TMilkColorSettings } from 'baby-statistic-common';

export type TMilkAge = 'green' | 'yellow' | 'default';

export const DEFAULT_MILK_COLORS: TMilkColorSettings = { greenMinutes: 90, yellowMinutes: 120 };

export const getMilkAge = (createdAt: string, colors: TMilkColorSettings): TMilkAge => {
  const ageMin = (Date.now() - new Date(createdAt).getTime()) / 60_000;
  if (ageMin < colors.greenMinutes) return 'green';
  if (ageMin < colors.yellowMinutes) return 'yellow';
  return 'default';
};
