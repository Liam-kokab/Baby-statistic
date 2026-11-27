import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { authFetch } from '../../utils/authFetch';
import type { TDrankMilk, TDrankMilkSource } from 'baby-statistic-common';
import PageLayout from '../../components/PageLayout/PageLayout';
import DateTimeInput from '../../components/DateTimeInput/DateTimeInput';
import Button from '../../components/Button/Button';
import { useTranslation } from '../../i18n/i18n';
import styles from './EditDrankMilkPage.module.css';

const toInputValue = (isoStr: string): string => isoStr.slice(0, 16);

const EditDrankMilkPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const [amount, setAmount] = useState('');
  const [subtract, setSubtract] = useState('');
  const [source, setSource] = useState<TDrankMilkSource>('FRIDGE');
  const [createdAt, setCreatedAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const goBack = (): void => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/milk-drank');
    }
  };

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      const result = await authFetch<TDrankMilk>(`/api/drank-milk/${id}`);
      if (result.ok) {
        setAmount(String(result.data.amount));
        setSource(result.data.source);
        setCreatedAt(toInputValue(result.data.createdAt));
      } else {
        setError(result.error);
      }
      setLoading(false);
    };
    load();
  }, [id]);

  const handleSubtract = (): void => {
    const parsedSubtract = Number(subtract);
    if (!subtract || isNaN(parsedSubtract) || parsedSubtract <= 0) {
      setError(t('EDIT_SUBTRACT_INVALID'));
      return;
    }
    const current = Number(amount) || 0;
    if (parsedSubtract > current) {
      setError(t('EDIT_SUBTRACT_TOO_LARGE'));
      return;
    }
    setError(null);
    setAmount(String(current - parsedSubtract));
    setSubtract('');
  };

  const handleSubmit = async () => {
    const parsedAmount = Number(amount);
    if (!amount || isNaN(parsedAmount) || parsedAmount <= 0) {
      setError(t('EDIT_AMOUNT_POSITIVE'));
      return;
    }
    setSaving(true);
    setError(null);
    const result = await authFetch<TDrankMilk>(`/api/drank-milk/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: parsedAmount, source, createdAt }),
    });
    if (result.ok) {
      goBack();
    } else {
      setError(result.error);
      setSaving(false);
    }
  };

  return (
    <PageLayout title={t('EDIT_DRANK_MILK_TITLE')} emoji="🍼" gradient="green">
      <div className={styles.page}>
        {loading ? (
          <p className={styles.loadingMsg}>{t('COMMON_LOADING')}</p>
        ) : (
          <div className={styles.form}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="amount">{t('EDIT_AMOUNT_ML')}</label>
              <input
                id="amount"
                className={styles.input}
                type="number"
                min="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="subtract">{t('EDIT_SUBTRACT_LABEL')}</label>
              <div className={styles.subtractRow}>
                <input
                  id="subtract"
                  className={`${styles.input} ${styles.subtractInput}`}
                  type="number"
                  min="1"
                  value={subtract}
                  onChange={(e) => setSubtract(e.target.value)}
                />
                <Button
                  className={styles.subtractBtn}
                  text={t('EDIT_SUBTRACT_BUTTON')}
                  emoji="➖"
                  variant="secondary"
                  onClick={handleSubtract}
                />
              </div>
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="source">{t('EDIT_SOURCE')}</label>
              <select
                id="source"
                className={styles.select}
                value={source}
                onChange={(e) => setSource(e.target.value as TDrankMilkSource)}
              >
                <option value="FRIDGE">{t('EDIT_SOURCE_FRIDGE')}</option>
                <option value="FREEZER">{t('EDIT_SOURCE_FREEZER')}</option>
                <option value="BOOB">{t('EDIT_SOURCE_BOOB')}</option>
              </select>
            </div>
            <DateTimeInput
              label={t('COMMON_TIME')}
              name="createdAt"
              value={createdAt}
              onChange={setCreatedAt}
            />
            {error ? <p className={styles.errorMsg}>⚠️ {error}</p> : null}
            <div className={styles.actions}>
              <Button
                className={styles.saveBtn}
                text={t('COMMON_SAVE')}
                emoji="💾"
                onClick={handleSubmit}
                loading={saving}
              />

              <div className={styles.secondaryRow}>
                <Button
                  className={styles.secondaryBtn}
                  text={t('COMMON_CANCEL')}
                  emoji="↩️"
                  variant="secondary"
                  onClick={goBack}
                />

                <Button
                  className={styles.secondaryBtn}
                  text={t('COMMON_DELETE')}
                  emoji="🗑️"
                  variant="ghost"
                  loading={deleting}
                  onClick={async () => {
                    setDeleting(true);
                    setError(null);
                    const res = await authFetch<null>(`/api/drank-milk/${id}`, { method: 'DELETE' });
                    if (res.ok) {
                      goBack();
                    } else {
                      setError(res.error);
                      setDeleting(false);
                    }
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </PageLayout>
  );
};

export default EditDrankMilkPage;

