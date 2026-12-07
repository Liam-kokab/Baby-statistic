import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { TChatConversationWithMessages, TChatMessage, TChatReply } from 'baby-statistic-common';
import PageLayout from '../../components/PageLayout/PageLayout';
import Button from '../../components/Button/Button';
import Input from '../../components/Input/Input';
import Textarea from '../../components/Textarea/Textarea';
import ChatMessageText from '../../components/ChatMessageText/ChatMessageText';
import { authFetch } from '../../utils/authFetch';
import { authStore } from '../../utils/authStore';
import { useTranslation } from '../../i18n/i18n';
import styles from './ChatConversationPage.module.css';

const ChatConversationPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id } = useParams();
  const babyId = authStore.getUser()?.babyId;
  const isNew = id === 'new';
  const base = `/api/chat/${babyId}/conversations`;

  const [messages, setMessages] = useState<TChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [pendingUserText, setPendingUserText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [busyMessageId, setBusyMessageId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState('');
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (): Promise<void> => {
    if (isNew) {
      setMessages([]);
      return;
    }
    const result = await authFetch<TChatConversationWithMessages>(`${base}/${id}`);
    if (result.ok) setMessages(result.data.messages);
    else setError(t('CHAT_LOAD_ERROR'));
  }, [base, id, isNew, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, pendingUserText]);

  const errorFor = (status?: number): string => {
    if (status === 409) return t('CHAT_FULL');
    if (status === 429) return t('CHAT_RATE_LIMITED');
    if (status === 502) return t('CHAT_PROVIDER_ERROR');
    return t('CHAT_ACTION_ERROR');
  };

  const onSend = async (): Promise<void> => {
    const text = draft.trim();
    if (!text || isSending) return;
    setError('');
    inputRef.current?.focus();
    setIsSending(true);
    setPendingUserText(text);
    setDraft('');
    const result = await authFetch<TChatReply>(isNew ? base : `${base}/${id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ message: text }),
    });
    setPendingUserText('');
    setIsSending(false);
    if (!result.ok) {
      setDraft(text);
      setError(errorFor(result.responseCode));
      return;
    }
    if (isNew) navigate(`/chat/${result.data.conversationId}`, { replace: true });
    else await load();
  };

  const onSaveEdit = async (messageId: number): Promise<void> => {
    const content = editText.trim();
    if (!content) return;
    setBusyMessageId(messageId);
    const result = await authFetch<TChatMessage>(`${base}/${id}/messages/${messageId}`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    });
    setBusyMessageId(null);
    if (result.ok) {
      setEditingId(null);
      await load();
    } else {
      setError(t('CHAT_ACTION_ERROR'));
    }
  };

  const onDeleteMessage = async (messageId: number): Promise<void> => {
    if (!window.confirm(t('CHAT_DELETE_MESSAGE_CONFIRM'))) return;
    setBusyMessageId(messageId);
    const result = await authFetch<unknown>(`${base}/${id}/messages/${messageId}`, { method: 'DELETE' });
    setBusyMessageId(null);
    if (result.ok) await load();
    else setError(t('CHAT_ACTION_ERROR'));
  };

  const onRegenerate = async (messageId: number): Promise<void> => {
    setBusyMessageId(messageId);
    const result = await authFetch<unknown>(`${base}/${id}/messages/${messageId}/regenerate`, { method: 'POST' });
    setBusyMessageId(null);
    if (result.ok) await load();
    else setError(t('CHAT_ACTION_ERROR'));
  };

  const onStartEdit = (message: TChatMessage): void => {
    setEditingId(message.id);
    setEditText(message.content);
  };

  return (
    <PageLayout title={t('CHAT_PAGE_TITLE')} emoji="💬" gradient="indigo" bannerSlug="chat" contentClassName={styles.content}>
      <div className={styles.container}>
        <div className={styles.topBar}>
          <Button emoji="⬅️" text={t('CHAT_BACK')} variant="secondary" onClick={() => navigate('/chat')} />
        </div>

        {messages.length === 0 && !pendingUserText ? <p className={styles.message}>{t('CHAT_START_HINT')}</p> : null}

        <ul className={styles.list}>
          {messages.map((message) => (
            <li key={message.id} className={message.role === 'user' ? styles.userRow : styles.assistantRow}>
              <div className={message.role === 'user' ? styles.userBubble : styles.assistantBubble}>
                {editingId === message.id ? (
                  <div className={styles.editBox}>
                    <Textarea value={editText} onChange={setEditText} rows={4} />
                    <div className={styles.actions}>
                      <Button text={t('CHAT_SAVE')} loading={busyMessageId === message.id} onClick={() => void onSaveEdit(message.id)} />
                      <Button text={t('CHAT_CANCEL')} variant="secondary" onClick={() => setEditingId(null)} />
                    </div>
                  </div>
                ) : (
                  <>
                    {message.reasoning ? (
                      <details className={styles.thinking}>
                        <summary className={styles.thinkingSummary}>{t('CHAT_SHOW_THINKING')}</summary>
                        <p className={styles.thinkingText}>{message.reasoning}</p>
                      </details>
                    ) : null}
                    <ChatMessageText className={styles.text} text={message.content} markdown={message.role === 'assistant'} />
                    <div className={styles.actions}>
                      <Button variant="ghost" className={styles.iconBtn} emoji="✏️" title={t('CHAT_EDIT')} disabled={busyMessageId !== null} onClick={() => onStartEdit(message)} />
                      {message.role === 'assistant' ? (
                        <Button variant="ghost" className={styles.iconBtn} emoji="🔄" title={t('CHAT_REGENERATE')} loading={busyMessageId === message.id} disabled={busyMessageId !== null} onClick={() => void onRegenerate(message.id)} />
                      ) : null}
                      <Button variant="ghost" className={styles.iconBtn} emoji="🗑️" title={t('CHAT_DELETE')} disabled={busyMessageId !== null} onClick={() => void onDeleteMessage(message.id)} />
                    </div>
                  </>
                )}
              </div>
            </li>
          ))}
          {pendingUserText ? (
            <li className={styles.userRow}>
              <div className={styles.userBubble}><p className={styles.text}>{pendingUserText}</p></div>
            </li>
          ) : null}
          {isSending ? (
            <li className={styles.assistantRow}>
              <div className={styles.assistantBubble}><p className={styles.text}>{t('CHAT_THINKING')}</p></div>
            </li>
          ) : null}
        </ul>

        {error ? <p className={styles.error}>{error}</p> : null}
        <div ref={bottomRef} className={styles.bottomAnchor} />
      </div>

      <div className={styles.sendBar}>
        <div className={styles.inputWrap}>
          <Input value={draft} onChange={setDraft} placeholder={t('CHAT_INPUT_PLACEHOLDER')} inputRef={inputRef} onEnter={() => void onSend()} />
        </div>
        <Button emoji="📤" text={t('CHAT_SEND')} loading={isSending} disabled={!draft.trim()} onClick={() => void onSend()} />
      </div>
    </PageLayout>
  );
};

export default ChatConversationPage;
