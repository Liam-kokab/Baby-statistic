import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { TChatConversation } from 'baby-statistic-common';
import PageLayout from '../../components/PageLayout/PageLayout';
import Button from '../../components/Button/Button';
import { authFetch } from '../../utils/authFetch';
import { authStore } from '../../utils/authStore';
import { useTranslation } from '../../i18n/i18n';
import styles from './ChatPage.module.css';

const ChatPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const babyId = authStore.getUser()?.babyId;
  const [conversations, setConversations] = useState<TChatConversation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (): Promise<void> => {
    const result = await authFetch<TChatConversation[]>(`/api/chat/${babyId}/conversations`);
    if (result.ok) {
      setConversations(result.data);
      setError('');
    } else {
      setError(t('CHAT_LOAD_ERROR'));
    }
    setIsLoading(false);
  }, [babyId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const onToggleFlag = async (conversation: TChatConversation): Promise<void> => {
    const result = await authFetch<TChatConversation>(`/api/chat/${babyId}/conversations/${conversation.id}/flag`, {
      method: 'PUT',
      body: JSON.stringify({ isFlagged: !conversation.isFlagged }),
    });
    if (result.ok) {
      await load();
    } else {
      setError(result.responseCode === 409 ? t('CHAT_FLAG_LIMIT') : t('CHAT_ACTION_ERROR'));
    }
  };

  const onDelete = async (conversation: TChatConversation): Promise<void> => {
    if (!window.confirm(t('CHAT_DELETE_CONFIRM'))) return;
    const result = await authFetch<unknown>(`/api/chat/${babyId}/conversations/${conversation.id}`, { method: 'DELETE' });
    if (result.ok) {
      await load();
    } else {
      setError(t('CHAT_ACTION_ERROR'));
    }
  };

  return (
    <PageLayout title={t('CHAT_PAGE_TITLE')} emoji="💬" gradient="indigo" bannerSlug="chat">
      <div className={styles.container}>
        <Button emoji="➕" text={t('CHAT_NEW')} onClick={() => navigate('/chat/new')} />

        {error ? <p className={styles.error}>{error}</p> : null}

        {isLoading ? (
          <p className={styles.message}>{t('CHAT_LOADING')}</p>
        ) : conversations.length === 0 ? (
          <p className={styles.message}>{t('CHAT_EMPTY')}</p>
        ) : (
          <ul className={styles.list}>
            {conversations.map((conversation) => (
              <li key={conversation.id} className={styles.item}>
                <button type="button" className={styles.open} onClick={() => navigate(`/chat/${conversation.id}`)}>
                  <span className={styles.preview}>{conversation.preview || t('CHAT_UNTITLED')}</span>
                  <span className={styles.meta}>
                    {new Date(conversation.createdAt.replace(' ', 'T') + 'Z').toLocaleString()} · {t('CHAT_MESSAGE_COUNT', { count: conversation.messageCount })}
                  </span>
                </button>
                <Button
                  variant="ghost"
                  className={styles.iconBtn}
                  emoji={conversation.isFlagged ? '⭐' : '☆'}
                  title={conversation.isFlagged ? t('CHAT_UNFLAG') : t('CHAT_FLAG')}
                  onClick={() => void onToggleFlag(conversation)}
                />
                <Button
                  variant="ghost"
                  className={styles.iconBtn}
                  emoji="🗑️"
                  title={t('CHAT_DELETE')}
                  onClick={() => void onDelete(conversation)}
                />
              </li>
            ))}
          </ul>
        )}

        <p className={styles.hint}>{t('CHAT_MANAGER_HINT')}</p>
      </div>
    </PageLayout>
  );
};

export default ChatPage;
