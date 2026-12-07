import { useEffect, useState } from 'react';
import type { TChatSettings, TChatSettingsResponse } from 'baby-statistic-common';
import { authFetch } from '../../utils/authFetch';
import { authStore } from '../../utils/authStore';
import { useTranslation } from '../../i18n/i18n';
import Toggle from '../Toggle/Toggle';
import styles from './ChatSettingsEditor.module.css';

const ChatSettingsEditor = () => {
  const { t } = useTranslation();
  const babyId = authStore.getUser()?.babyId;
  const [settings, setSettings] = useState<TChatSettingsResponse | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const load = async (): Promise<void> => {
      const result = await authFetch<TChatSettingsResponse>(`/api/chat/${babyId}/settings`);
      if (result.ok) setSettings(result.data);
      else setError(t('CHAT_SETTINGS_LOAD_ERROR'));
    };
    if (babyId) void load();
  }, [babyId, t]);

  const save = async (patch: Partial<TChatSettings>): Promise<void> => {
    setError('');
    const result = await authFetch<TChatSettingsResponse>(`/api/chat/${babyId}/settings`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
    if (result.ok) setSettings(result.data);
    else setError(t('CHAT_SETTINGS_SAVE_ERROR'));
  };

  if (!settings) return error ? <p className={styles.error}>{error}</p> : <p className={styles.hint}>{t('CHAT_LOADING')}</p>;

  return (
    <div className={styles.wrapper}>
      <div className={styles.field}>
        <label className={styles.label} htmlFor="chat-model">{t('CHAT_SETTINGS_MODEL')}</label>
        <select
          id="chat-model"
          className={styles.select}
          value={settings.model}
          onChange={(e) => void save({ model: e.target.value })}
        >
          {settings.availableModels.map((model) => (
            <option key={model} value={model}>{model}</option>
          ))}
        </select>
        <p className={styles.hint}>{t('CHAT_SETTINGS_MODEL_HINT')}</p>
      </div>

      <div className={styles.field}>
        <span className={styles.label}>{t('CHAT_SETTINGS_MAX_TOKENS')}</span>
        <Toggle
          options={settings.availableMaxTokens.map(String)}
          value={settings.availableMaxTokens.indexOf(settings.maxTokens)}
          onChange={(index) => void save({ maxTokens: settings.availableMaxTokens[index] })}
        />
        <p className={styles.hint}>{t('CHAT_SETTINGS_MAX_TOKENS_HINT')}</p>
      </div>

      <div className={styles.field}>
        <span className={styles.label}>{t('CHAT_SETTINGS_REASONING')}</span>
        <Toggle
          options={[t('CHAT_SETTINGS_REASONING_OFF'), t('CHAT_SETTINGS_REASONING_ON')]}
          value={settings.reasoning ? 1 : 0}
          onChange={(index) => void save({ reasoning: index === 1 })}
        />
        <p className={styles.hint}>{t('CHAT_SETTINGS_REASONING_HINT')}</p>
      </div>

      <div className={styles.field}>
        <span className={styles.label}>{t('CHAT_SETTINGS_BABY_DATA')}</span>
        <Toggle
          options={[t('CHAT_SETTINGS_BABY_DATA_OFF'), t('CHAT_SETTINGS_BABY_DATA_ON')]}
          value={settings.babyData ? 1 : 0}
          onChange={(index) => void save({ babyData: index === 1 })}
        />
        <p className={styles.hint}>{t('CHAT_SETTINGS_BABY_DATA_HINT')}</p>
        {settings.babyData ? (
          <div className={styles.sources}>
            <div className={styles.sourceHeader}>
              <span>{t('CHAT_SETTINGS_SOURCE_READ')}</span>
              <span>{t('CHAT_SETTINGS_SOURCE_WRITE')}</span>
            </div>
            {settings.availableDataSources.map((source) => {
              const canRead = settings.dataSources.includes(source);
              return (
                <div key={source} className={styles.source}>
                  <span className={styles.sourceName}>{t(`CHAT_DATA_SOURCE_${source.toUpperCase()}`)}</span>
                  <input
                    type="checkbox"
                    aria-label={`${t(`CHAT_DATA_SOURCE_${source.toUpperCase()}`)} ${t('CHAT_SETTINGS_SOURCE_READ')}`}
                    checked={canRead}
                    onChange={(e) => void save({
                      dataSources: e.target.checked
                        ? [...settings.dataSources, source]
                        : settings.dataSources.filter((s) => s !== source),
                      writeSources: e.target.checked ? settings.writeSources : settings.writeSources.filter((s) => s !== source),
                    })}
                  />
                  <input
                    type="checkbox"
                    aria-label={`${t(`CHAT_DATA_SOURCE_${source.toUpperCase()}`)} ${t('CHAT_SETTINGS_SOURCE_WRITE')}`}
                    checked={settings.writeSources.includes(source)}
                    disabled={!canRead}
                    onChange={(e) => void save({
                      writeSources: e.target.checked
                        ? [...settings.writeSources, source]
                        : settings.writeSources.filter((s) => s !== source),
                    })}
                  />
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className={styles.field}>
        <span className={styles.label}>{t('CHAT_SETTINGS_WEB_SEARCH')}</span>
        <Toggle
          options={[t('CHAT_SETTINGS_WEB_SEARCH_OFF'), t('CHAT_SETTINGS_WEB_SEARCH_ON')]}
          value={settings.webSearch ? 1 : 0}
          onChange={(index) => void save({ webSearch: index === 1 })}
        />
        <p className={styles.hint}>{t('CHAT_SETTINGS_WEB_SEARCH_HINT')}</p>
      </div>

      {error ? <p className={styles.error}>{error}</p> : null}
    </div>
  );
};

export default ChatSettingsEditor;
