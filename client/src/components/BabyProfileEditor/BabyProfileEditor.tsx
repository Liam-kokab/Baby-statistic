import { useEffect, useState } from 'react';
import type { TBabyProfile, TBabySex } from 'baby-statistic-common';
import { authFetch } from '../../utils/authFetch';
import { useTranslation } from '../../i18n/i18n';
import Button from '../Button/Button';
import styles from './BabyProfileEditor.module.css';

type TForm = { dateOfBirth: string; sex: string; birthWeightGrams: string; gestationalWeeks: string; gestationalDays: string };

const toForm = (p: TBabyProfile): TForm => ({
  dateOfBirth: p.dateOfBirth ?? '',
  sex: p.sex ?? '',
  birthWeightGrams: p.birthWeightGrams?.toString() ?? '',
  gestationalWeeks: p.gestationalWeeks?.toString() ?? '',
  gestationalDays: p.gestationalDays?.toString() ?? '',
});

const toNumber = (value: string): number | null => (value.trim() === '' ? null : Number(value));

const SEXES: TBabySex[] = ['girl', 'boy'];

const BabyProfileEditor = () => {
  const { t } = useTranslation();
  const [form, setForm] = useState<TForm | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');

  useEffect(() => {
    const load = async (): Promise<void> => {
      const result = await authFetch<TBabyProfile>('/api/baby/profile');
      if (result.ok) setForm(toForm(result.data));
      else setError(t('BABY_PROFILE_LOAD_ERROR'));
    };
    void load();
  }, [t]);

  const set = (patch: Partial<TForm>): void => {
    setStatus('idle');
    setForm((current) => (current ? { ...current, ...patch } : current));
  };

  const save = async (): Promise<void> => {
    if (!form) return;
    setError('');
    setStatus('loading');
    const result = await authFetch<TBabyProfile>('/api/baby/profile', {
      method: 'PUT',
      body: JSON.stringify({
        dateOfBirth: form.dateOfBirth || null,
        sex: form.sex || null,
        birthWeightGrams: toNumber(form.birthWeightGrams),
        gestationalWeeks: toNumber(form.gestationalWeeks),
        gestationalDays: toNumber(form.gestationalDays),
      }),
    });
    if (result.ok) {
      setForm(toForm(result.data));
      setStatus('success');
    } else {
      setError(result.error || t('BABY_PROFILE_SAVE_ERROR'));
      setStatus('error');
    }
  };

  if (!form) return error ? <p className={styles.error}>{error}</p> : <p className={styles.hint}>{t('CHAT_LOADING')}</p>;

  return (
    <div className={styles.wrapper}>
      <p className={styles.hint}>{t('BABY_PROFILE_HINT')}</p>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="profile-dob">{t('BABY_PROFILE_DATE_OF_BIRTH')}</label>
        <input id="profile-dob" className={styles.input} type="date" value={form.dateOfBirth} onChange={(e) => set({ dateOfBirth: e.target.value })} />
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="profile-sex">{t('BABY_PROFILE_SEX')}</label>
        <select id="profile-sex" className={styles.input} value={form.sex} onChange={(e) => set({ sex: e.target.value })}>
          <option value="">{t('BABY_PROFILE_SEX_UNKNOWN')}</option>
          {SEXES.map((sex) => (
            <option key={sex} value={sex}>{t(sex === 'girl' ? 'BABY_PROFILE_SEX_GIRL' : 'BABY_PROFILE_SEX_BOY')}</option>
          ))}
        </select>
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="profile-weight">{t('BABY_PROFILE_BIRTH_WEIGHT')}</label>
        <input id="profile-weight" className={styles.input} type="number" inputMode="numeric" min={300} max={8000} value={form.birthWeightGrams} onChange={(e) => set({ birthWeightGrams: e.target.value })} />
      </div>

      <div className={styles.field}>
        <span className={styles.label}>{t('BABY_PROFILE_GESTATIONAL_AGE')}</span>
        <div className={styles.row}>
          <input aria-label={t('BABY_PROFILE_WEEKS')} placeholder={t('BABY_PROFILE_WEEKS')} className={styles.input} type="number" inputMode="numeric" min={20} max={45} value={form.gestationalWeeks} onChange={(e) => set({ gestationalWeeks: e.target.value })} />
          <input aria-label={t('BABY_PROFILE_DAYS')} placeholder={t('BABY_PROFILE_DAYS')} className={styles.input} type="number" inputMode="numeric" min={0} max={6} value={form.gestationalDays} onChange={(e) => set({ gestationalDays: e.target.value })} />
        </div>
        <p className={styles.hint}>{t('BABY_PROFILE_GESTATIONAL_AGE_HINT')}</p>
      </div>

      {error ? <p className={styles.error}>{error}</p> : null}
      <Button text={t('BABY_PROFILE_SAVE')} emoji="💾" status={status} onClick={() => void save()} />
    </div>
  );
};

export default BabyProfileEditor;
