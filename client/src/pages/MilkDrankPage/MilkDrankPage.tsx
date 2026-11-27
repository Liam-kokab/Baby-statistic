import { useState, useCallback } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { authFetch } from '../../utils/authFetch';
import type { TDrankMilk, TDrankMilkSource, TDrankMilkSummary, TDrankMilkTodayStats, TWishedResult } from 'baby-statistic-common';
import PageLayout from '../../components/PageLayout/PageLayout';
import DateRangeFilter from '../../components/DateRangeFilter/DateRangeFilter';
import type { TView } from '../../components/DateRangeFilter/DateRangeFilter';
import Button from '../../components/Button/Button';
import { groupByDay } from '../../utils/groupByDay';
import { groupByWeek } from '../../utils/groupByWeek';
import { formatTime, formatDateTime, formatDateWithWeekday } from '../../utils/format';
import useResource from '../../utils/useResource';
import useMilkColors from '../../utils/useMilkColors';
import { getMilkAge } from '../../utils/milkAge';
import type { TMilkAge } from '../../utils/milkAge';
import useLiveDataSync from '../../utils/useLiveDataSync';
import useTimeWindowScroll from '../../utils/useInfiniteScroll';
import { hasEnoughForView } from '../../utils/hasEnoughForView';
import { useTranslation } from '../../i18n/i18n';
import type { TResource } from '../../utils/resourceKeys';
import styles from './MilkDrankPage.module.css';

const RESOURCES: TResource[] = ['drankMilk'];
const TODAY_STATS_KEY = '/api/drank-milk/today-stats';
const fetchTodayStats = () => authFetch<TDrankMilkTodayStats>(TODAY_STATS_KEY);

const MILK_AGE_CLASS: Record<TMilkAge, string> = {
  green: 'cardGreen',
  yellow: 'cardYellow',
  default: '',
};

const sourceEmoji = (source: TDrankMilkSource): string => {
  if (source === 'FRIDGE') return '🧊';
  if (source === 'FREEZER') return '❄️';
  return '🤱';
};

const hasBoob = (items: TDrankMilk[]): boolean => items.some((i) => i.source === 'BOOB');

const getDefaultFrom = (): string => {
  const d = new Date();
  d.setMonth(d.getMonth() - 3);
  return d.toISOString().slice(0, 10);
};

const getDefaultTo = (): string => {
  const d = new Date();
  d.setDate(d.getDate() + 2);
  return d.toISOString().slice(0, 10);
};

const MilkDrankPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const milkColors = useMilkColors();

  const from = searchParams.get('from') ?? getDefaultFrom();
  const to   = searchParams.get('to')   ?? getDefaultTo();
  const view = (searchParams.get('view') ?? 'item') as TView;

  const setFrom = (v: string) => setSearchParams((p) => { p.set('from', v); return p; });
  const setTo   = (v: string) => setSearchParams((p) => { p.set('to',   v); return p; });
  const setView = (v: TView)  => setSearchParams((p) => { p.set('view', v); return p; });

  const [error, setError] = useState<string | null>(null);
  const [openDays,  setOpenDays]  = useState<Set<string>>(new Set());
  const [openWeeks, setOpenWeeks] = useState<Set<string>>(new Set());

  const summaryKey = `/api/drank-milk/summary?from=${from}&to=${to}`;
  const fetchSummary = useCallback(async () => {
    const params = new URLSearchParams({ from: `${from}T00:00:00`, to: `${to}T23:59:59` });
    return authFetch<TDrankMilkSummary>(`/api/drank-milk/summary?${params}`);
  }, [from, to]);
  const { data: summary, isError: summaryIsError, lastUpdatedAt, refresh: refreshSummary } = useResource(summaryKey, fetchSummary, RESOURCES);
  const { data: todayStats, refresh: refreshTodayStats } = useResource(TODAY_STATS_KEY, fetchTodayStats, RESOURCES);

  const fetchWindow = useCallback(async (winFrom: string, winTo: string): Promise<TWishedResult<TDrankMilk>> => {
    setError(null);
    const params = new URLSearchParams({ from: winFrom, to: winTo, wished: '50' });
    const result = await authFetch<TWishedResult<TDrankMilk>>(`/api/drank-milk?${params}`);
    if (result.ok) return result.data;
    setError(result.error);
    return { items: [], actualFrom: winFrom.slice(0, 10) };
  }, []);

  const hasEnough = useCallback(
    (items: TDrankMilk[]) => hasEnoughForView(items, view, (i) => i.createdAt),
    [view],
  );

  const { data, loading, hasMore, sentinelRef, refresh } = useTimeWindowScroll(from, to, fetchWindow, hasEnough);

  const { visibilityRef, dataFreshness, onBlackScreenOpenChange } = useLiveDataSync(
    RESOURCES,
    () => { void refreshSummary(); void refreshTodayStats(); refresh(); },
    { lastUpdatedAt, isError: summaryIsError }
  );

  const toggleDay = (date: string): void =>
    setOpenDays((prev) => { const n = new Set(prev); if (n.has(date)) n.delete(date); else n.add(date); return n; });

  const toggleWeek = (weekKey: string): void =>
    setOpenWeeks((prev) => { const n = new Set(prev); if (n.has(weekKey)) n.delete(weekKey); else n.add(weekKey); return n; });

  const renderItemView = () => {
    const sentinelIdx = Math.max(0, data.length - 10);
    return (
      <div className={styles.list}>
        {data.length === 0 && !loading ? (
          <p className={styles.empty}>{t('MILK_DRANK_NO_RECORDS')}</p>
        ) : (
          data.map((item, idx) => {
            const ageClass = idx < 5 ? MILK_AGE_CLASS[getMilkAge(item.createdAt, milkColors)] : '';
            return (
              <div
                key={item.id}
                ref={idx === sentinelIdx ? sentinelRef : undefined}
                className={`${styles.card}${ageClass ? ` ${styles[ageClass]}` : ''}`}
              >
                <span className={styles.sourceEmoji}>{sourceEmoji(item.source)}</span>
                <span className={styles.amount}>{item.amount} ml</span>
                <span className={styles.date}>{formatDateTime(item.createdAt)}</span>
                <Button emoji="✏️" variant="ghost" className={styles.editBtn} onClick={() => navigate(`/drank-milk/${item.id}`)} />
              </div>
            );
          })
        )}
        {loading ? <p className={styles.loadingMsg}>{t('COMMON_LOADING')}</p> : null}
        {!hasMore && data.length > 0 && !loading ? <p className={styles.endMsg}>{t('LIST_ALL_RECORDS_LOADED', { count: data.length })}</p> : null}
      </div>
    );
  };

  const renderDayView = () => {
    const groups = groupByDay(data);
    return (
      <div className={styles.list}>
        {groups.length === 0 && !loading ? (
          <p className={styles.empty}>{t('MILK_DRANK_NO_RECORDS')}</p>
        ) : (
          groups.map(({ date, items }, idx) => {
            const dayTotal = items.reduce((sum, i) => sum + i.amount, 0);
            const dayHasBoob = hasBoob(items);
            const isOpen = openDays.has(date);
            const isSentinel = idx === Math.max(0, groups.length - 10);
            return (
              <div key={date} ref={isSentinel && hasMore ? sentinelRef : undefined} className={styles.dayGroup}>
                <div className={styles.dayHeader} onClick={() => toggleDay(date)}>
                  <span><span className={`${styles.chevron} ${isOpen ? styles.chevronOpen : ''}`}>{'>'}</span>{' '}📅 {formatDateWithWeekday(date)}</span>
                  <span className={styles.dayTotal}>{dayTotal}{dayHasBoob ? '*' : ''} ml</span>
                </div>
                {isOpen ? (
                  items.map((item) => (
                    <div key={item.id} className={styles.dayItem}>
                      <span className={styles.dayItemSource}>{sourceEmoji(item.source)}</span>
                      <span className={styles.dayItemAmount}>{item.amount} ml</span>
                      <span className={styles.time}>{formatTime(item.createdAt)}</span>
                    </div>
                  ))
                ) : null}
              </div>
            );
          })
        )}
        {loading ? <p className={styles.loadingMsg}>{t('COMMON_LOADING')}</p> : null}
        {!hasMore && groups.length > 0 && !loading ? <p className={styles.endMsg}>{t('LIST_SCROLL_UP_EARLIER_WEEKS')}</p> : null}
      </div>
    );
  };

  const renderWeekView = () => {
    const weeks = groupByWeek(data);
    return (
      <div className={styles.list}>
        {weeks.length === 0 && !loading ? (
          <p className={styles.empty}>{t('MILK_DRANK_NO_RECORDS')}</p>
        ) : (
          weeks.map(({ weekKey, weekLabel, days }, idx) => {
            const weekTotal  = days.reduce((sum, { items }) => sum + items.reduce((s, i) => s + i.amount, 0), 0);
            const weekAvg    = Math.round(weekTotal / 7);
            const weekHasBoob = days.some(({ items }) => hasBoob(items));
            const isWeekOpen = openWeeks.has(weekKey);
            const isLast = idx === weeks.length - 1;
            return (
              <div key={weekKey} ref={isLast && hasMore ? sentinelRef : undefined} className={styles.weekGroup}>
                <div className={styles.weekHeader} onClick={() => toggleWeek(weekKey)}>
                  <span><span className={`${styles.chevron} ${isWeekOpen ? styles.chevronOpen : ''}`}>{'>'}</span>{' '}📆 {weekLabel}</span>
                  <div className={styles.weekStats}>
                    <span className={styles.weekTotal}>{weekTotal}{weekHasBoob ? '*' : ''} ml</span>
                    <span className={styles.weekAvg}>~{weekAvg}{weekHasBoob ? '*' : ''} {t('LIST_ML_PER_DAY')}</span>
                  </div>
                </div>
                {isWeekOpen ? (
                  days.map(({ date, items }) => {
                    const dayTotal = items.reduce((sum, i) => sum + i.amount, 0);
                    const dayHasBoob = hasBoob(items);
                    const isDayOpen = openDays.has(date);
                    return (
                      <div key={date} className={styles.dayGroup}>
                        <div className={styles.dayHeader} onClick={() => toggleDay(date)}>
                          <span><span className={`${styles.chevron} ${isDayOpen ? styles.chevronOpen : ''}`}>{'>'}</span>{' '}📅 {formatDateWithWeekday(date, false)}</span>
                          <span className={styles.dayTotal}>{dayTotal}{dayHasBoob ? '*' : ''} ml</span>
                        </div>
                        {isDayOpen ? (
                          items.map((item) => (
                            <div key={item.id} className={styles.dayItem}>
                              <span className={styles.dayItemSource}>{sourceEmoji(item.source)}</span>
                              <span className={styles.dayItemAmount}>{item.amount} ml</span>
                              <span className={styles.time}>{formatTime(item.createdAt)}</span>
                            </div>
                          ))
                        ) : null}
                      </div>
                    );
                  })
                ) : null}
              </div>
            );
          })
        )}
        {loading ? <p className={styles.loadingMsg}>{t('COMMON_LOADING')}</p> : null}
        {!hasMore && weeks.length > 0 && !loading ? <p className={styles.endMsg}>{t('LIST_ALL_WEEKS_LOADED')}</p> : null}
      </div>
    );
  };

  return (
    <div ref={visibilityRef}>
    <PageLayout title={t('MILK_DRANK_TITLE')} emoji="🍼" gradient="green" dataFreshness={dataFreshness} onBlackScreenOpenChange={onBlackScreenOpenChange}>
      <DateRangeFilter from={from} to={to} view={view} onFromChange={setFrom} onToChange={setTo} onViewChange={setView} />
      <div className={styles.statsBar}>
        <div className={styles.statChip}>{t('MILK_DRANK_TOTAL')} <strong>{summary ? `${summary.totalMl}${summary.hasBoob ? '*' : ''} ml` : t('COMMON_DASH')}</strong></div>
        {view === 'item' ? (
          <div className={styles.statChip}>{t('MILK_DRANK_TODAY_VS_AVG')} <strong>{todayStats ? `${todayStats.todayMl}/${todayStats.avgPerDayLast10}${todayStats.hasBoob ? '*' : ''} ml` : t('COMMON_DASH')}</strong></div>
        ) : (
          <div className={styles.statChip}>{t('MILK_DRANK_AVG_PER_DAY')} <strong>{summary ? `~${summary.avgPerDay}${summary.hasBoob ? '*' : ''} ml` : t('COMMON_DASH')}</strong></div>
        )}
      </div>
      {error ? (
        <p className={styles.errorMsg}>⚠️ {error}</p>
      ) : (
        <>
          {view === 'item' ? renderItemView() : view === 'day' ? renderDayView() : renderWeekView()}
        </>
      )}
    </PageLayout>
    </div>
  );
};

export default MilkDrankPage;
