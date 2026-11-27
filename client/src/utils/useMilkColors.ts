import type { THomeSummary, TMilkColorSettings } from 'baby-statistic-common';
import { authFetch } from './authFetch';
import useResource from './useResource';
import type { TResource } from './resourceKeys';
import { DEFAULT_MILK_COLORS } from './milkAge';

const HOME_SUMMARY_KEY = '/api/home/summary';
const RESOURCES: TResource[] = ['sleep', 'drankMilk', 'pumping', 'nappy', 'medicine'];
const fetchHomeSummary = () => authFetch<THomeSummary>(HOME_SUMMARY_KEY);

/** The baby's milk age thresholds — same cached resource as the Home page. */
const useMilkColors = (): TMilkColorSettings => {
  const { data } = useResource(HOME_SUMMARY_KEY, fetchHomeSummary, RESOURCES);
  return data?.milkColors ?? DEFAULT_MILK_COLORS;
};

export default useMilkColors;
